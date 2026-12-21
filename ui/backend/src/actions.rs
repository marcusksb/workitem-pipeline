//! Buttons of the detail panel. Stage changes go through `workitem-move`; the rest is
//! either a frontmatter edit or a `wi-*` tmux session that runs the matching skill.
use std::path::Path;

use axum::{
    body::Bytes,
    extract::{Path as UrlPath, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use rand::Rng;
use serde::{Deserialize, Serialize};

use crate::{
    api::ApiError,
    attachments,
    config::Workspace,
    dispatch::RunError,
    git, launch,
    launch::{Place, Scope},
    pipeline::Stage,
    tmux,
    workitem::{self, Workitem},
    AppState, Shared,
};

type Result<T> = std::result::Result<T, ApiError>;

fn conflict(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::CONFLICT, message.into())
}

fn internal(message: impl ToString) -> ApiError {
    ApiError(StatusCode::INTERNAL_SERVER_ERROR, message.to_string())
}

fn find(state: &AppState, workspace: &str, dir: &str) -> Result<(Workspace, std::path::PathBuf, Workitem)> {
    let workspace = state.store.workspace(workspace).ok_or(ApiError::not_found("workspace"))?;
    let path = workitem::path(&workspace, dir).ok_or(ApiError::not_found("workitem"))?;
    let (item, _) = workitem::read(&workspace, dir).ok_or(ApiError::not_found("workitem"))?;
    Ok((workspace, path, item))
}

/// The repo of the item's board; `None` for a board without one.
fn repo_of(state: &AppState, workspace: &Workspace, item: &Workitem) -> Result<Option<std::path::PathBuf>> {
    state.repo_of(workspace, &item.board).map_err(conflict)
}

/// The repo of the item's board, for what only works in one (PRs).
fn pr_repo_of(state: &AppState, workspace: &Workspace, item: &Workitem) -> Result<std::path::PathBuf> {
    repo_of(state, workspace, item)?.ok_or_else(|| conflict(format!("board {} has no repo, so no PRs", item.board)))
}

/// The board's config for the stage the item is in. Roles come from there, never from stage names.
fn stage_of(state: &AppState, workspace: &Workspace, item: &Workitem) -> Result<Stage> {
    let board = state.pipeline(workspace, &item.board).pipeline.ok_or(conflict(format!("board {} has no valid file", item.board)))?;
    board.stage(&item.stage).cloned().ok_or_else(|| conflict(format!("stage {} is not on the board", item.stage)))
}

async fn has_session(state: &AppState, workspace: &Workspace, dir: &str) -> bool {
    let sessions = tmux::sessions(state.tmux_socket.as_deref()).await;
    tmux::session_for(&sessions, workspace, dir).is_some()
}

/// Runs `workitem-move` on the full path, so it never depends on the backend's cwd. It may wait
/// on the issue tracker (a stage's `issue_state`), so it runs without blocking a worker thread.
pub async fn move_stage(state: &AppState, path: &Path, stage: &str) -> std::result::Result<(), String> {
    let script = state.skills_dir.join("workitem-pipeline/bin/workitem-move");
    let output = tokio::process::Command::new("python3")
        .arg(script)
        .arg(path)
        .arg(stage)
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|e| format!("cannot run workitem-move: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

pub fn set_status(path: &Path, status: &str) -> std::io::Result<()> {
    workitem::set_fields(path, &[("agent_status", status)])
}

fn today() -> Result<String> {
    let output = std::process::Command::new("date").arg("+%F").output().map_err(internal)?;
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// Approves at a gate: sets `approved` first, because the next stage may require it, then moves
/// the item on. A refused move undoes the flag.
pub async fn approve(State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>) -> Result<StatusCode> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let gate = stage_of(&state, &workspace, &item)?.gate.ok_or(conflict(format!("stage {} has no gate", item.stage)))?;
    workitem::set_fields(&path, &[("approved", "true"), ("approved_at", &today()?)]).map_err(internal)?;
    if let Err(e) = move_stage(&state, &path, &gate.approve_to).await {
        let _ = workitem::set_fields(&path, &[("approved", "false")]);
        return Err(conflict(e));
    }
    state.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Rejection {
    comment: String,
}

pub async fn reject(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    Json(body): Json<Rejection>,
) -> Result<StatusCode> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let gate = stage_of(&state, &workspace, &item)?.gate.ok_or(conflict(format!("stage {} has no gate", item.stage)))?;
    if body.comment.trim().is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "a rejection needs a comment".into()));
    }
    workitem::set_rejection(&path, &body.comment).map_err(internal)?;
    move_stage(&state, &path, &gate.reject_to).await.map_err(conflict)?;
    state.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct BriefEdit {
    /// The body the editor started from.
    base: String,
    body: String,
}

/// Saves the brief (the markdown after the frontmatter); the frontmatter, `stage:` included, is
/// never sent or written.
pub async fn edit_brief(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    Json(body): Json<BriefEdit>,
) -> Result<StatusCode> {
    let (_, path, _) = find(&state, &workspace, &dir)?;
    if !workitem::set_body(&path, &body.base, &body.body).map_err(internal)? {
        return Err(conflict("the brief changed since you opened the editor; copy your text and reload"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct FrontmatterEdit {
    /// Only the fields that changed, by key.
    fields: std::collections::HashMap<String, String>,
}

/// Fields that only `workitem-move` may change.
const MOVE_ONLY: [&str; 2] = ["stage", "board"];

/// Sets values of existing frontmatter fields, and `depends_on` whether or not it exists yet.
/// `stage` and `board` are refused (`workitem-move` enforces the pipeline rules for them), and so
/// are unknown keys and multi-line values. Every `depends_on` entry must be another item of the
/// workspace.
pub async fn edit_frontmatter(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    Json(body): Json<FrontmatterEdit>,
) -> Result<StatusCode> {
    let (workspace, path, _) = find(&state, &workspace, &dir)?;
    let text = std::fs::read_to_string(&path).map_err(internal)?;
    let current = workitem::frontmatter(&text);
    if let Some(list) = body.fields.get("depends_on") {
        for other in list.split(',').map(str::trim).filter(|d| !d.is_empty()) {
            if other == dir || workitem::path(&workspace, other).is_none() {
                return Err(ApiError(StatusCode::BAD_REQUEST, format!("depends_on: {other} is not another workitem of this workspace")));
            }
        }
    }
    for (key, value) in &body.fields {
        let bad = |message: String| ApiError(StatusCode::BAD_REQUEST, message);
        if MOVE_ONLY.contains(&key.as_str()) {
            return Err(bad(format!("{key} changes through a stage move, not an edit")));
        }
        if !current.contains_key(key) && key != "depends_on" {
            return Err(bad(format!("{key} is not a field of this workitem")));
        }
        if value.contains(['\n', '\r']) {
            return Err(bad(format!("{key} must be a single line")));
        }
    }
    let fields: Vec<(&str, &str)> = body.fields.iter().map(|(k, v)| (k.as_str(), v.trim())).collect();
    workitem::set_fields(&path, &fields).map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

/// With a live session the agent still waits for its answer, so it goes back to `working`
/// (an `ok` would make the dispatcher kill the session).
pub async fn clear_blocked(State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>) -> Result<StatusCode> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    if !item.agent_status.starts_with("blocked") {
        return Err(conflict("workitem is not blocked"));
    }
    let status = if has_session(&state, &workspace, &dir).await { "working" } else { "ok" };
    set_status(&path, status).map_err(internal)?;
    state.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

/// Ends the agent session and lets the dispatcher retry (or stop at the attempt cap).
pub async fn kill_session(State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>) -> Result<StatusCode> {
    let (workspace, path, _) = find(&state, &workspace, &dir)?;
    let _busy = state.busy.lock().await;
    if !has_session(&state, &workspace, &dir).await {
        return Err(conflict("no session is running"));
    }
    tmux::kill(state.tmux_socket.as_deref(), &format!("wi-{dir}")).await;
    set_status(&path, "ok").map_err(internal)?;
    state.wake.notify_one();
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
pub struct Launched {
    session: String,
}

pub async fn start(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
) -> Result<(StatusCode, Json<Launched>)> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let stage = stage_of(&state, &workspace, &item)?;
    if !item.approved || !stage.develops() {
        return Err(conflict("only an approved workitem in a development stage can start"));
    }
    let instructions = launch::instructions(&state, &workspace, &item.board, stage.handler.as_deref().unwrap_or_default()).map_err(conflict)?;
    let repo = repo_of(&state, &workspace, &item)?;
    let place = Place { dir: &item.dir, workspace: &workspace.dir, repo: repo.as_deref(), board: &item.board };
    let prompt = launch::handler_prompt(&state, &place, &stage, &instructions);
    launch_item_session(&state, &workspace, &path, &place, &prompt, None, Admit::NotBlocked).await
}

#[derive(Deserialize)]
pub struct Run {
    handler: Option<String>,
}

/// Starts the handler of the item's stage, as the dispatcher would, or the skill named in the
/// body's `handler`. For `workitem-run-item`, which column watcher scripts use to decide for
/// themselves when an item gets a handler.
pub async fn run_handler(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    body: Option<Json<Run>>,
) -> Result<(StatusCode, Json<Launched>)> {
    let handler = body.and_then(|Json(run)| run.handler);
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let stage = stage_of(&state, &workspace, &item)?;
    start_handler(&state, &workspace, &path, &item, &stage, handler.as_deref(), None).await
}

/// `dispatch::run_handler` under `busy`, refused while the item has a session.
async fn start_handler(state: &AppState, workspace: &Workspace, path: &Path, item: &Workitem, stage: &Stage, handler: Option<&str>, model: Option<&str>) -> Result<(StatusCode, Json<Launched>)> {
    let dir = &item.dir;
    let _busy = state.busy.lock().await;
    if has_session(state, workspace, dir).await {
        return Err(conflict(format!("{dir} already has a session")));
    }
    crate::dispatch::run_handler(state, workspace, item, path, stage, handler, model).await.map_err(|e| match e {
        // The handler itself is unusable: not a state that retrying fixes.
        RunError::Handler(message) => ApiError(StatusCode::UNPROCESSABLE_ENTITY, message),
        RunError::Refused(message) => conflict(message),
    })?;
    Ok((StatusCode::ACCEPTED, Json(Launched { session: format!("wi-{dir}") })))
}

#[derive(Deserialize)]
pub struct Fix {
    kind: String,
}

/// Starts the fixer session for an item's PR (`ci`, `conflict` or `comments`). For the
/// `pr-review` watcher, which decides when; this only launches, like `run_handler`.
pub async fn fix(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    Json(Fix { kind }): Json<Fix>,
) -> Result<(StatusCode, Json<Launched>)> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    if !item.pr.starts_with("http") {
        return Err(conflict("the workitem has no PR link"));
    }
    let repo = pr_repo_of(&state, &workspace, &item)?;
    let place = Place { dir: &item.dir, workspace: &workspace.dir, repo: Some(&repo), board: &item.board };
    let fixer = launch::Fixer::parse(&kind).ok_or_else(|| ApiError(StatusCode::BAD_REQUEST, format!("'{kind}' is not a fixer")))?;
    // A missing or unreadable skill is not a state that retrying fixes, like a handler's.
    let instructions = launch::instructions(&state, &workspace, &item.board, fixer.skill()).map_err(|e| ApiError(StatusCode::UNPROCESSABLE_ENTITY, e))?;
    let prompt = launch::fix_prompt(&state, &place, &repo, &item.pr, fixer, &instructions);
    launch_item_session(&state, &workspace, &path, &place, &prompt, None, Admit::Ok).await
}

/// The optional body of `start_session`: the human's first message.
#[derive(Deserialize)]
struct StartSession {
    message: Option<String>,
}

/// A free-form agent session on the workitem, in any stage: the human drives it from the
/// terminal tab. Same `wi-<dir>` session as the handlers, so it is the item's lock too.
/// A body `{"message": "..."}` is the human's first message (see `launch::spawn`). Any other body (none included) starts a plain
/// session, so the older callers keep working.
pub async fn start_session(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    body: Bytes,
) -> Result<(StatusCode, Json<Launched>)> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let message = serde_json::from_slice::<StartSession>(&body).ok().and_then(|b| b.message).filter(|m| !m.trim().is_empty());
    let repo = repo_of(&state, &workspace, &item)?;
    let place = Place { dir: &item.dir, workspace: &workspace.dir, repo: repo.as_deref(), board: &item.board };
    let prompt = launch::session_prompt(&state, &place);
    let launched = launch_item_session(&state, &workspace, &path, &place, &prompt, message.as_deref(), Admit::Human).await?;
    // The images the first message names are listed in the item, as a chat message's are (decision 120).
    if let Some(message) = &message {
        let _ = attachments::record(&path, &workspace.dir, message);
    }
    Ok(launched)
}

/// Continues the conversation of the item's last recorded run (decision 100) in the item's
/// session, for the terminal tab. Only a run of the stage the item is in resumes, since an
/// earlier stage's conversation carries that stage's instructions.
/// The run the panel offered to resume.
#[derive(Deserialize)]
pub struct Resume {
    session_id: String,
}

pub async fn resume_session(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    Json(Resume { session_id }): Json<Resume>,
) -> Result<(StatusCode, Json<Launched>)> {
    let (workspace, path, _) = find(&state, &workspace, &dir)?;
    let _busy = state.busy.lock().await;
    if has_session(&state, &workspace, &dir).await {
        return Err(conflict(format!("{dir} already has a session")));
    }
    // Read under the lock: the file may have changed since the panel showed the button.
    let (item, _) = workitem::read(&workspace, &dir).ok_or(ApiError::not_found("workitem"))?;
    let record = crate::runs::last(&workspace.dir.join(&dir)).ok_or_else(|| conflict("no recorded Claude session to resume"))?;
    // A session may have run since the panel read the runs: resume only the one it named.
    if record.session_id != session_id {
        return Err(conflict("another session ran since; resume again to continue the newest one"));
    }
    if record.stage != item.stage {
        return Err(conflict(format!("the last session ran in stage {}, the item is in {}", record.stage, item.stage)));
    }
    if !Path::new(&record.cwd).is_dir() {
        return Err(conflict(format!("{} no longer exists", record.cwd)));
    }
    if !state.claude_projects.as_deref().is_some_and(|projects| crate::runs::transcript_exists(projects, &record.session_id)) {
        return Err(conflict("Claude no longer keeps the transcript of the last session"));
    }
    let repo = repo_of(&state, &workspace, &item)?;
    let place = Place { dir: &item.dir, workspace: &workspace.dir, repo: repo.as_deref(), board: &item.board };
    let session = format!("wi-{dir}");
    // `working` first: an `ok` item with a live session is reaped by the dispatcher. A chat resume
    // runs no turn until the human writes, so no `Stop` hook would end a `working` (decision 106).
    let status = if launch::headless(&workspace, crate::config::AgentKind::Claude) { crate::chat::WAITING_FOR_INPUT } else { "working" };
    set_status(&path, status).map_err(internal)?;
    if let Err(e) = launch::resume_item(&state, &session, &workspace, &place, &record).await {
        let _ = set_status(&path, &item.agent_status);
        return Err(conflict(e));
    }
    Ok((StatusCode::ACCEPTED, Json(Launched { session })))
}

/// Which mode the item's session is moved to.
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Terminal,
    Chat,
}

#[derive(Deserialize)]
pub struct Switch {
    to: Mode,
}

/// Moves the item's live session between the chat and the terminal (decision 109): the same
/// conversation continues in the other mode. The old session is gone once the new one starts, so
/// a failed start blocks the item with the cause instead of letting the dispatcher start a fresh
/// handler over the conversation.
pub async fn switch_session(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
    Json(Switch { to }): Json<Switch>,
) -> Result<(StatusCode, Json<Launched>)> {
    let (workspace, path, _) = find(&state, &workspace, &dir)?;
    let _busy = state.busy.lock().await;
    // The file may have changed (its board too) while the lock was held elsewhere.
    let (item, _) = workitem::read(&workspace, &dir).ok_or(ApiError::not_found("workitem"))?;
    let socket = state.tmux_socket.as_deref();
    let (sessions, dead) = tokio::join!(tmux::sessions(socket), tmux::dead_sessions(socket));
    let session = format!("wi-{dir}");
    let live = tmux::named(&sessions, &workspace, &session).filter(|s| !dead.contains(&s.name)).ok_or_else(|| conflict("no session is running"))?;
    let to_chat = to == Mode::Chat;
    if to_chat != live.chat.is_empty() {
        return Err(conflict(format!("the session already runs as a {}", if to_chat { "chat" } else { "terminal" })));
    }
    // Only a Claude run carries a conversation that the other mode can continue.
    let record = crate::runs::last(&workspace.dir.join(&dir)).filter(|r| r.session_id == live.run).ok_or_else(|| conflict("the session is not the item's last Claude run"))?;
    if to_chat && !launch::headless(&workspace, crate::config::AgentKind::Claude) {
        return Err(conflict("this workspace does not run chat sessions"));
    }
    if !Path::new(&record.cwd).is_dir() {
        return Err(conflict(format!("{} no longer exists", record.cwd)));
    }
    if !state.claude_projects.as_deref().is_some_and(|projects| crate::runs::transcript_exists(projects, &record.session_id)) {
        return Err(conflict("Claude does not keep a transcript of this session yet"));
    }
    let repo = repo_of(&state, &workspace, &item)?;
    let place = Place { dir: &item.dir, workspace: &workspace.dir, repo: repo.as_deref(), board: &item.board };
    // A chat resume runs no turn until the human writes, so no `Stop` hook would end a `working`
    // (decision 106); this also drops a permission block of the headless session being killed.
    // An open `ask_parent` question stays visible to the parent's watcher.
    let status = if to_chat { crate::chat::WAITING_FOR_INPUT } else { "working" };
    workitem::set_field_if(&path, "agent_status", status, |s| !s.starts_with(crate::questions::ASKING)).map_err(internal)?;
    if let Err(e) = launch::switch_item(&state, &session, &workspace, &place, &record, to_chat).await {
        let message = format!("cannot switch {dir}: {e}");
        let _ = set_status(&path, &format!("blocked: {}", message.lines().next().unwrap_or_default()));
        return Err(conflict(message));
    }
    Ok((StatusCode::ACCEPTED, Json(Launched { session })))
}

/// Like `start_session`, but the agent opens on the brief and plan so the human can discuss
/// and adjust them.
pub async fn discuss_brief(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
) -> Result<(StatusCode, Json<Launched>)> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let repo = repo_of(&state, &workspace, &item)?;
    let place = Place { dir: &item.dir, workspace: &workspace.dir, repo: repo.as_deref(), board: &item.board };
    let prompt = launch::brief_prompt(&state, &place);
    launch_item_session(&state, &workspace, &path, &place, &prompt, None, Admit::Human).await
}

/// Which `agent_status` an item session may start from.
#[derive(Clone, Copy, PartialEq)]
enum Admit {
    /// Only `ok`: fixers start on an idle item only.
    Ok,
    /// Anything but blocked: Start development runs the handler, and a block means "not yet".
    NotBlocked,
    /// Anything: a human-driven session, which may be started to resolve the block.
    Human,
}

/// Starts `wi-<dir>` with `prompt` and the human's first `message`, if any. The status is `working` while it runs: an `ok` item with
/// a live session is reaped by the dispatcher. Session and status are checked under `busy`, on
/// the file as it is now: a copy read before the lock can be stale (a watcher may have started
/// a handler meanwhile), and restoring it would make the dispatcher kill that handler.
/// `admit` says which statuses the launch accepts.
async fn launch_item_session(
    state: &AppState,
    workspace: &Workspace,
    path: &Path,
    place: &Place<'_>,
    prompt: &str,
    message: Option<&str>,
    admit: Admit,
) -> Result<(StatusCode, Json<Launched>)> {
    let dir = place.dir;
    let _busy = state.busy.lock().await;
    if has_session(state, workspace, dir).await {
        return Err(conflict(format!("{dir} already has a session")));
    }
    let (item, _) = workitem::read(workspace, dir).ok_or(ApiError::not_found("workitem"))?;
    let blocked = item.agent_status.starts_with("blocked");
    if blocked && admit != Admit::Human {
        return Err(conflict("clear the blocked status first"));
    }
    if admit == Admit::Ok && item.agent_status != "ok" {
        return Err(conflict(format!("{dir} is {}, not ok", item.agent_status)));
    }
    // `working` replaces the block, so the agent learns the reason from its prompt.
    let prompt = if blocked {
        format!("{prompt}\nThe workitem was `{}` when the human started this session, most likely to resolve that.\n", item.agent_status)
    } else {
        prompt.to_string()
    };
    let session = format!("wi-{dir}");
    set_status(path, "working").map_err(internal)?;
    if let Err(e) = launch::spawn(state, &session, workspace, Scope::Item(place), &prompt, message, None).await {
        let _ = set_status(path, &item.agent_status);
        return Err(conflict(e));
    }
    Ok((StatusCode::ACCEPTED, Json(Launched { session })))
}

/// Runs a stage action (decision 87) of the item, if its stage still offers it: the item may
/// have moved, or its frontmatter changed, since the panel showed the button. A `skill` starts as
/// the item's session like `run_handler`; a `script` runs once and then the workspace's `pr-status`
/// and the stage's watchers are made due and the dispatcher woken, so the next pass reads what it
/// changed at once.
pub async fn run_action(State(state): State<Shared>, UrlPath((workspace, dir, id)): UrlPath<(String, String, String)>) -> Result<Response> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let stage = stage_of(&state, &workspace, &item)?;
    let action = stage.actions.iter().find(|a| a.label == id && a.matches(&item.fields));
    let action = action.ok_or_else(|| conflict(format!("{dir} has no action '{id}' in stage {} now", item.stage)))?;
    if let Some(skill) = &action.skill {
        return Ok(start_handler(&state, &workspace, &path, &item, &stage, Some(skill), action.model.as_deref()).await?.into_response());
    }
    let script = action.script.as_deref().unwrap_or_default();
    let repo = repo_of(&state, &workspace, &item)?;
    crate::watch::run_action(&state, &workspace, repo.as_deref(), &stage, &item, script, &action.args).await.map_err(conflict)?;
    crate::watch::forget_workspace(&state, &workspace, "pr-status");
    crate::watch::forget(&state, &workspace, &item.board, &item.stage);
    state.wake.notify_one();
    Ok(StatusCode::NO_CONTENT.into_response())
}

#[derive(Serialize)]
pub struct Removed {
    /// Set when git refused to remove the worktree; the workitem folder is gone regardless.
    worktree_left: Option<String>,
}

/// Path of the workitem's worktree if git has it registered.
async fn worktree_of(repo: &Path, dir: &str) -> Option<std::path::PathBuf> {
    git::worktree_for(&git::worktrees(repo).await, repo, dir).cloned()
}

/// Removal is done here, not by an agent, so it is finished when the request returns and
/// the dispatcher never sees a half-removed item.
pub async fn remove(
    State(state): State<Shared>,
    UrlPath((workspace, dir)): UrlPath<(String, String)>,
) -> Result<Json<Removed>> {
    let (workspace, path, item) = find(&state, &workspace, &dir)?;
    let _busy = state.busy.lock().await;
    let worktree_left = remove_item(&state, &workspace, &path, &item).await?;
    state.wake.notify_one();
    Ok(Json(Removed { worktree_left }))
}

/// Stops the item's session, drops its worktree (always `--force`: uncommitted and
/// untracked files go with it), then deletes its folder. Branch and PR stay (decision 82).
/// Returns why git refused the worktree, if it did. The caller holds `busy`.
async fn remove_item(state: &AppState, workspace: &Workspace, path: &Path, item: &Workitem) -> Result<Option<String>> {
    let dir = &item.dir;
    // Only this workspace's session; a same-named session from another workspace is not ours.
    let session = format!("wi-{dir}");
    let sessions = tmux::sessions(state.tmux_socket.as_deref()).await;
    if tmux::named(&sessions, workspace, &session).is_some() {
        tmux::kill(state.tmux_socket.as_deref(), &session).await;
    }

    let mut worktree_left = None;
    // An item whose board has no valid file, or no repo, has no worktree to look for.
    let repo = state.repo_of(workspace, &item.board).ok().flatten();
    let worktree = match &repo {
        Some(repo) => worktree_of(repo, dir).await,
        None => None,
    };
    if let (Some(worktree), Some(repo)) = (worktree, &repo) {
        let teardown = worktree.join("bin/teardown_worktree");
        if teardown.is_file() {
            let _ = tokio::process::Command::new(&teardown).current_dir(&worktree).output().await;
        }
        let out = tokio::process::Command::new("git")
            .args(["worktree", "remove", "--force"])
            .arg(&worktree)
            .current_dir(repo)
            .output()
            .await
            .map_err(internal)?;
        if !out.status.success() {
            worktree_left = Some(format!("{}: {}", worktree.display(), String::from_utf8_lossy(&out.stderr).trim()));
        }
    }

    let folder = path.parent().ok_or_else(|| internal("workitem has no folder"))?;
    std::fs::remove_dir_all(folder).map_err(internal)?;
    attachments::release(&workspace.dir, item.fields.get(attachments::FIELD).map_or("", String::as_str));
    Ok(worktree_left)
}

#[derive(Serialize)]
pub struct BoardDeleted {
    /// How many workitems were removed with the board.
    removed: usize,
    /// One line per worktree git refused to remove; their workitem folders are gone regardless.
    worktrees_left: Vec<String>,
}

/// Deletes a board with every item on it (decision 77): each item as `remove` does, then the
/// board file, its folder and what the backend keeps by the board. An item that cannot be
/// deleted stops it before the board is touched, so no item is left on a missing board.
pub async fn delete_board(
    State(state): State<Shared>,
    UrlPath((workspace, board)): UrlPath<(String, String)>,
) -> Result<Json<BoardDeleted>> {
    let workspace = state.store.workspace(&workspace).ok_or(ApiError::not_found("workspace"))?;
    if !state.board_names(&workspace).contains(&board) {
        return Err(ApiError::not_found("board"));
    }
    // Held throughout, so the dispatcher never starts a handler on an item of the board mid-delete.
    let _busy = state.busy.lock().await;
    let items: Vec<Workitem> = workitem::list(&workspace).into_iter().filter(|item| item.board == board).collect();
    let mut worktrees_left = vec![];
    for item in &items {
        let path = workitem::path(&workspace, &item.dir).ok_or(ApiError::not_found("workitem"))?;
        worktrees_left.extend(remove_item(&state, &workspace, &path, item).await?);
    }
    state.delete_board(&workspace, &board).map_err(internal)?;
    crate::watch::forget_board(&state, &workspace, &board).map_err(internal)?;
    state.wake.notify_one();
    Ok(Json(BoardDeleted { removed: items.len(), worktrees_left }))
}

#[derive(Deserialize)]
pub struct NewWorkitem {
    input: String,
    /// Board the item starts on (the workitem-create session may add items on other boards too);
    /// the workspace's first board when absent.
    #[serde(default)]
    board: Option<String>,
}

pub async fn create(
    State(state): State<Shared>,
    UrlPath(workspace): UrlPath<String>,
    Json(body): Json<NewWorkitem>,
) -> Result<(StatusCode, Json<Launched>)> {
    let workspace = state.store.workspace(&workspace).ok_or(ApiError::not_found("workspace"))?;
    if body.input.trim().is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "describe the task or paste an issue or Sentry URL".into()));
    }
    let boards = state.board_names(&workspace);
    let board = match body.board {
        Some(board) if boards.contains(&board) => board,
        Some(board) => return Err(ApiError(StatusCode::BAD_REQUEST, format!("the workspace has no board '{board}'"))),
        None => boards.first().cloned().ok_or_else(|| conflict("add a board to the workspace first"))?,
    };
    let session = agent_session_name("wi-new-");
    let prompt = launch::create_prompt(&state, &workspace, &session, body.input.trim(), &board).map_err(conflict)?;
    let _busy = state.busy.lock().await;
    launch::spawn(&state, &session, &workspace, Scope::Workspace, &prompt, None, None).await.map_err(conflict)?;
    Ok((StatusCode::ACCEPTED, Json(Launched { session })))
}

/// A fresh `<prefix><hex id>` session name.
fn agent_session_name(prefix: &str) -> String {
    let id: [u8; 3] = rand::rng().random();
    format!("{prefix}{}", id.iter().map(|b| format!("{b:02x}")).collect::<String>())
}

/// Starts an agent that fixes what the board banner shows (decision 85): an invalid board file
/// and stage files that do not resolve, as the backend sees them now.
pub async fn fix_board(
    State(state): State<Shared>,
    UrlPath((workspace, board)): UrlPath<(String, String)>,
) -> Result<(StatusCode, Json<Launched>)> {
    let workspace = state.store.workspace(&workspace).ok_or(ApiError::not_found("workspace"))?;
    if !state.board_names(&workspace).contains(&board) {
        return Err(ApiError::not_found("board"));
    }
    let resolved = state.pipeline(&workspace, &board);
    let problems = crate::api::stage_problems(&state, &workspace, &board, &resolved);
    if resolved.error.is_none() && problems.is_empty() {
        return Err(conflict("the board has no problems to fix"));
    }
    let session = agent_session_name("wi-new-fix-");
    let prompt = launch::fix_board_prompt(&state, &workspace, &board, resolved.error.as_deref(), &problems, &session);
    let _busy = state.busy.lock().await;
    launch::spawn(&state, &session, &workspace, Scope::Workspace, &prompt, None, None).await.map_err(conflict)?;
    Ok((StatusCode::ACCEPTED, Json(Launched { session })))
}
