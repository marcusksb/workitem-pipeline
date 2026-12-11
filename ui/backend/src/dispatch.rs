//! The dispatcher loop: reaps finished sessions, then lets the column watchers (`watch.rs`) run.
//! A pass itself costs no tokens.
use std::{path::Path, sync::Arc, time::Duration};

use crate::{
    actions::set_status,
    config::Workspace,
    launch, permissions,
    pipeline::Stage,
    plans,
    tmux, watch,
    workitem::{self, Workitem},
    AppState,
};

const TICK: Duration = Duration::from_secs(5);

/// What a stage runs as a session. Builtin handlers are not sessions: `review.rs` owns the PR
/// stage and starts a fixer per item instead.
enum Source<'a> {
    Skill(&'a str),
    Prompt(&'a str),
}

fn source_of(stage: &Stage) -> Option<Source<'_>> {
    match (stage.handler.as_deref(), stage.prompt.as_deref()) {
        (Some(handler), _) if !handler.starts_with("builtin:") => Some(Source::Skill(handler)),
        (None, Some(prompt)) => Some(Source::Prompt(prompt)),
        _ => None,
    }
}

pub async fn run(state: Arc<AppState>) {
    loop {
        {
            let _busy = state.busy.lock().await;
            pass(&state).await;
        }
        tokio::select! {
            _ = state.wake.notified() => {}
            _ = tokio::time::sleep(TICK) => {}
        }
    }
}

pub async fn pass(state: &AppState) {
    let sessions = tmux::sessions(state.tmux_socket.as_deref()).await;
    let dead = tmux::dead_sessions(state.tmux_socket.as_deref()).await;
    for workspace in state.store.workspaces() {
        for item in workitem::list(&workspace) {
            let session = tmux::session_for(&sessions, &workspace, &item.dir).map(|s| s.name.as_str());
            reap(state, &workspace, &item, session, &dead).await;
        }
        plans::reap(state, &workspace, &sessions, &dead).await;
    }
    watch::pass(state).await;
}

/// Session housekeeping. `ok` means the handler is done, so its session goes; a dead pane that
/// never said so crashed, so the item is idle again; a `working` or `waiting: <what>` item with no
/// session is idle too. A permission block without its request (the backend restarted while it
/// waited) counts as `working`. A dead chat session waiting for input between turns can never get
/// it, so it goes as well. Starting handlers and reacting to PRs is the column watchers' job.
async fn reap(state: &AppState, workspace: &Workspace, item: &Workitem, session: Option<&str>, dead: &std::collections::HashSet<String>) {
    let Some(path) = workitem::path(workspace, &item.dir) else {
        return;
    };
    let mut status = item.agent_status.as_str();
    if status.starts_with(permissions::BLOCKED) && !permissions::pending(state, &workspace.name, &item.dir) {
        status = "working";
        if session.is_some() {
            permissions::lift_stale(state, &workspace.name, &item.dir, &path);
        }
    }
    match session {
        Some(name) if status == "ok" || (dead.contains(name) && (!status.starts_with("blocked") || status == crate::chat::WAITING_FOR_INPUT)) => {
            tmux::kill(state.tmux_socket.as_deref(), name).await;
            if status != "ok" {
                let _ = set_status(&path, "ok");
            }
        }
        None if status == "working" || status.starts_with("waiting") => {
            let _ = set_status(&path, "ok");
        }
        _ => {}
    }
}

fn instructions_of(state: &AppState, workspace: &Workspace, item: &Workitem, source: &Source) -> Result<String, String> {
    match source {
        Source::Skill(name) => launch::instructions(state, workspace, &item.board, name),
        Source::Prompt(text) => Ok(text.to_string()),
    }
}

/// Starts the handler of the item's stage as `wi-<dir>` and marks the item `working`; a failed
/// start blocks it with the cause, so it is not retried blindly. Shared by the dispatcher and `workitem-run-item`. The caller holds
/// `AppState::busy` and has checked that the item is idle.
pub async fn launch_handler(state: &AppState, workspace: &Workspace, item: &Workitem, path: &Path, stage: &Stage, instructions: &str, model: Option<&str>) -> Result<(), String> {
    let name = format!("wi-{}", item.dir);
    let block = |error: &str| {
        let _ = set_status(path, &format!("blocked: {}", error.split_whitespace().collect::<Vec<_>>().join(" ")));
    };
    let repo = state.repo_of(workspace, &item.board).map_err(|e| {
        let error = format!("cannot start {name}: {e}");
        block(&error);
        error
    })?;
    let place = launch::Place { dir: &item.dir, workspace: &workspace.dir, repo: repo.as_deref(), board: &item.board };
    let _ = set_status(path, "working");
    let prompt = launch::handler_prompt(state, &place, stage, instructions);
    launch::spawn(state, &name, workspace, launch::Scope::Item(&place), &prompt, None, model).await.map_err(|e| {
        let error = format!("cannot start {name}: {e}");
        block(&error);
        error
    })
}

/// What `workitem-run-item` does: starts the stage handler of an idle item, with the same
/// instructions the dispatcher would use, or the named `handler` instead for this one run.
/// Policy (when, how often, attempt caps) is the caller's. `model` overrides the stage's for this session.
pub async fn run_handler(state: &AppState, workspace: &Workspace, item: &Workitem, path: &Path, stage: &Stage, handler: Option<&str>, model: Option<&str>) -> Result<(), RunError> {
    let source = match handler {
        Some(name) => Source::Skill(name),
        None => source_of(stage).ok_or_else(|| RunError::Refused(format!("stage {} has no handler to run", stage.name)))?,
    };
    if item.agent_status != "ok" {
        return Err(RunError::Refused(format!("{} is {}, not ok", item.dir, item.agent_status)));
    }
    let instructions = instructions_of(state, workspace, item, &source).map_err(RunError::Handler)?;
    launch_handler(state, workspace, item, path, stage, &instructions, model).await.map_err(RunError::Refused)
}

/// Why `run_handler` did not start anything: the stage's handler cannot be used (not found, bad
/// name), which blocks the item, or the item is not in a state to start.
pub enum RunError {
    Handler(String),
    Refused(String),
}
