pub mod actions;
pub mod api;
pub mod artifacts;
pub mod attachments;
pub mod auth;
pub mod bkt;
pub mod chat;
pub mod config;
pub mod dispatch;
pub mod files;
pub mod git;
pub mod github;
pub mod launch;
pub mod locate;
pub mod permissions;
pub mod pipeline;
pub mod questions;
pub mod plans;
pub mod review;
pub mod runs;
pub mod static_files;
pub mod terminal;
pub mod tmux;
pub mod watch;
pub mod workitem;

use std::{collections::HashMap, path::PathBuf, sync::Arc};

use axum::{
    extract::DefaultBodyLimit,
    middleware,
    routing::{delete, get, post, put},
    Router,
};

pub struct AppState {
    pub store: config::Store,
    /// `tmux -L <socket>`; `None` uses the default server.
    pub tmux_socket: Option<String>,
    pub port: u16,
    /// Host names or IPs (no port) the Host check accepts besides loopback; `WORKITEM_UI_ALLOWED_HOSTS`.
    pub allowed_hosts: Vec<String>,
    /// Holds `workitem-pipeline/{pipeline.json,hooks.json,bin/workitem-move}`.
    pub skills_dir: PathBuf,
    /// Executable that runs a handler session; `claude` unless a test swaps in a stub.
    pub claude: String,
    /// Executable that reads PR state; `gh` unless a test swaps in a stub.
    pub gh: String,
    /// Last valid board and last read per `workspace/board`; see `AppState::pipeline`.
    pub pipelines: std::sync::Mutex<HashMap<String, pipeline::Cached>>,
    /// Serialises session launches and dispatcher passes so an item is never started twice.
    pub busy: tokio::sync::Mutex<()>,
    /// Keys (`workspace/board/stage`) of column watchers whose script is running, so one never overlaps itself.
    pub watching: Arc<std::sync::Mutex<std::collections::HashSet<String>>>,
    /// Wakes the dispatcher ahead of its tick.
    pub wake: tokio::sync::Notify,
    /// Stages (`workspace/board/stage`) whose watchers do not start; see `watch::set_paused`.
    pub paused: std::sync::Mutex<std::collections::HashSet<String>>,
    /// How long one `ask_parent` or `wait_for_answer` call waits for its answer (`questions.rs`).
    pub ask_wait: std::time::Duration,
    /// Workspaces whose `github_account` could not be read the last time, with why (`github.rs`).
    pub account_errors: std::sync::Mutex<HashMap<String, String>>,
    /// GitHub tokens by login, with when gh gave them (`github.rs`).
    pub tokens: std::sync::Mutex<HashMap<String, (std::time::Instant, String)>>,
    /// Where the `bkt` binary is; Bitbucket Cloud runs through it (`watch.rs`, `review.rs`).
    pub bkt: String,
    /// Claude's `projects` folder, where the transcripts of runs are (`runs.rs`).
    pub claude_projects: Option<PathBuf>,
    /// Permission requests of chat sessions that wait for the human, by `permissions::key`.
    pub pending: std::sync::Mutex<HashMap<String, permissions::Waiting>>,
    /// Running `publish_artifact` calls by `artifacts::key`; a cancelled one is removed.
    pub publishing: std::sync::Mutex<std::collections::HashSet<String>>,
}

impl AppState {
    /// Defaults plus the `WORKITEM_UI_*` environment overrides.
    pub fn new(store: config::Store, port: u16) -> Self {
        let env = |name: &str| std::env::var(name).ok();
        let home = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
        AppState {
            tmux_socket: env("WORKITEM_UI_TMUX_SOCKET"),
            port,
            allowed_hosts: env("WORKITEM_UI_ALLOWED_HOSTS")
                .map(|v| v.split(',').map(str::trim).filter(|h| !h.is_empty()).map(String::from).collect())
                .unwrap_or_default(),
            skills_dir: env("WORKITEM_UI_SKILLS").map(PathBuf::from).unwrap_or_else(|| home.join(".claude/skills")),
            claude: env("WORKITEM_UI_CLAUDE").unwrap_or_else(|| "claude".into()),
            gh: env("WORKITEM_UI_GH").unwrap_or_else(|| "gh".into()),
            bkt: env("WORKITEM_UI_BKT").unwrap_or_else(|| "bkt".into()),
            pipelines: Default::default(),
            busy: Default::default(),
            watching: Default::default(),
            wake: Default::default(),
            paused: std::sync::Mutex::new(watch::load_paused(&store)),
            ask_wait: std::time::Duration::from_secs(240),
            account_errors: Default::default(),
            tokens: Default::default(),
            claude_projects: runs::projects_root(),
            pending: Default::default(),
            publishing: Default::default(),
            store,
        }
    }
}

pub type Shared = Arc<AppState>;

pub fn router(state: Shared) -> Router {
    Router::new()
        .route("/api/login", post(api::login))
        .route("/api/me", get(api::me))
        .route("/api/state", get(api::snapshot))
        .route("/api/workspaces", post(api::add_workspace))
        .route("/api/workspaces/{name}", put(api::update_workspace))
        .route("/api/agent", get(api::default_agent).put(api::set_default_agent))
        .route("/api/workspaces/{workspace}/boards", post(api::add_board))
        .route("/api/workspaces/{workspace}/boards/{board}", put(api::update_board).delete(actions::delete_board))
        .route("/api/workspaces/{workspace}/boards/{board}/fix", post(actions::fix_board))
        .route("/api/workspaces/{workspace}/boards/{board}/stages/{stage}", put(api::update_stage))
        .route("/api/workspaces/{workspace}/boards/{board}/stages/{stage}/source", get(api::stage_source))
        .route("/api/workspaces/{workspace}/boards/{board}/stages/{stage}/paused", put(api::pause_stage))
        .route("/api/workspaces/{workspace}/boards/{board}/learnings", get(api::learnings).put(api::save_learnings))
        .route("/api/workitems/{workspace}/{dir}", get(api::item))
        .route("/api/workitems/{workspace}/{dir}/pr", get(api::pr_conversation))
        .route("/api/workitems/{workspace}/{dir}/runs", get(api::runs))
        .route("/api/workitems/{workspace}/{dir}/files", get(files::list_files))
        .route("/api/workitems/{workspace}/{dir}/files/{*path}", get(files::file))
        .route("/api/workitems/{workspace}/{dir}/reveal", post(files::reveal))
        .route("/api/workitems/{workspace}/{dir}/approve", post(actions::approve))
        .route("/api/workitems/{workspace}/{dir}/reject", post(actions::reject))
        .route("/api/workitems/{workspace}/{dir}/brief", post(actions::edit_brief))
        .route("/api/workitems/{workspace}/{dir}/frontmatter", post(actions::edit_frontmatter))
        .route("/api/workitems/{workspace}/{dir}/clear-blocked", post(actions::clear_blocked))
        .route("/api/workitems/{workspace}/{dir}/kill-session", post(actions::kill_session))
        .route("/api/workitems/{workspace}/{dir}/start", post(actions::start))
        .route("/api/workitems/{workspace}/{dir}/run", post(actions::run_handler))
        .route("/api/workitems/{workspace}/{dir}/fix", post(actions::fix))
        .route("/api/workitems/{workspace}/{dir}/session", post(actions::start_session))
        .route("/api/workitems/{workspace}/{dir}/resume", post(actions::resume_session))
        .route("/api/workitems/{workspace}/{dir}/switch", post(actions::switch_session))
        .route("/api/workitems/{workspace}/{dir}/discuss", post(actions::discuss_brief))
        .route("/api/workitems/{workspace}/{dir}/action/{id}", post(actions::run_action))
        .route("/api/workitems/{workspace}/{dir}/remove", post(actions::remove))
        .route("/api/mcp/{workspace}/{dir}", post(questions::mcp).get(questions::mcp_stream))
        .route("/api/mcp/{workspace}/plans/{id}", post(questions::plan_mcp).get(questions::mcp_stream))
        .route("/api/workitems/{workspace}/{dir}/chat/permission", post(permissions::item_answer))
        .route("/api/plans/{workspace}/{id}/chat/permission", post(permissions::plan_answer))
        .route("/api/workitems/{workspace}/{dir}/chat/message", post(chat::item_message))
        .route("/api/workitems/{workspace}/{dir}/chat/interrupt", post(chat::item_interrupt))
        .route("/api/plans/{workspace}/{id}/chat/message", post(chat::plan_message))
        .route("/api/plans/{workspace}/{id}/chat/interrupt", post(chat::plan_interrupt))
        .route("/api/workspaces/{workspace}/create", post(actions::create))
        .route("/api/sessions/{workspace}/{name}", delete(api::kill_agent_session))
        .route("/api/plans/{workspace}/{id}", get(plans::plan).delete(plans::delete))
        .route("/api/plans/{workspace}/{id}/resume", post(plans::resume))
        // Attachments come with the request (decision 123); axum allows 2 MB by default.
        .route("/api/workspaces/{workspace}/plans", post(plans::create).layer(DefaultBodyLimit::max(plans::BODY_LIMIT)))
        .route(
            "/api/workspaces/{workspace}/attachments",
            post(attachments::upload).layer(DefaultBodyLimit::max(attachments::MAX_BYTES)),
        )
        .route("/ws/terminal/{workspace}/{dir}", get(terminal::attach_item))
        .route("/ws/session/{workspace}/{name}", get(terminal::attach_agent))
        .route("/ws/chat/{workspace}/{dir}", get(chat::item_stream))
        .route("/ws/chat-plan/{workspace}/{id}", get(chat::plan_stream))
        .fallback(static_files::serve)
        .layer(middleware::from_fn_with_state(state.clone(), auth::guard))
        .with_state(state)
}
