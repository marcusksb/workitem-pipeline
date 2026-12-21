//! Planning sessions (decisions 36, 49, 56): a conversation with the workspace's agent about a
//! workspace with no workitem and no worktree, in tmux session `wi-plan-<id>`. Its record
//! `<workspace>/plans/<id>.md` is the source of truth (topic, summary, status, the agent's kind and
//! session id, optional plan); tmux only tells whether it is live. The agent updates the record
//! through `workitem-plan-note` and the hooks (Claude) or its glue. Files sent with the request are
//! kept in `<workspace>/plans/<id>/attachments/` (decision 123).
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    body::Bytes,
    extract::{FromRequest, Multipart, Path as UrlPath, Request, State},
    http::{header, StatusCode},
    Json,
};
use rand::Rng;
use serde::{Deserialize, Serialize};

use crate::{
    api::ApiError,
    attachments,
    config::{Agent, AgentKind, Workspace},
    launch::{self, Conversation},
    tmux,
    workitem::{self, frontmatter},
    AppState, Shared,
};

type Result<T> = std::result::Result<T, ApiError>;

const PREFIX: &str = "wi-plan-";
const TOPIC_MAX: usize = 160;
/// The request size `create` accepts, attachments included.
pub const BODY_LIMIT: usize = 25 * 1024 * 1024;
/// Longest attachment name, in bytes.
const NAME_MAX: usize = 200;

#[derive(Serialize)]
pub struct Plan {
    pub workspace: String,
    pub id: String,
    pub topic: String,
    pub summary: String,
    /// `working`, `waiting` or `ended`.
    pub status: String,
    /// Directory names of the workitems made from this session.
    pub workitems: Vec<String>,
    /// Epoch seconds.
    pub created: u64,
    /// A `## Plan` was saved.
    pub has_plan: bool,
    /// Its `wi-plan-<id>` session is running.
    pub live: bool,
    /// The running session is a chat session (decision 106): the UI shows a chat, not a terminal.
    pub chat: bool,
}

pub fn session_name(id: &str) -> String {
    format!("{PREFIX}{id}")
}

pub fn is_session(name: &str) -> bool {
    name.strip_prefix(PREFIX).is_some_and(valid_id)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn folder(workspace: &Path) -> PathBuf {
    workspace.join("plans")
}

/// The folder of plan `id`'s own files, next to its record.
fn files_folder(workspace: &Path, id: &str) -> PathBuf {
    folder(workspace).join(id)
}

/// The record of plan `id`, if it exists.
pub(crate) fn record(workspace: &Workspace, id: &str) -> Option<PathBuf> {
    let path = folder(&workspace.dir).join(format!("{id}.md"));
    (valid_id(id) && path.is_file()).then_some(path)
}

/// The text between `## <name>` and the next `## ` heading, trimmed. `Plan` is the record's last section and runs
/// to the end, since the plan holds `## ` headings of its own (decision 97).
fn section(text: &str, name: &str) -> Option<String> {
    let heading = format!("## {name}");
    let mut lines = text.lines().skip_while(|line| line.trim_end() != heading);
    lines.next()?;
    let body = lines.take_while(|line| name == "Plan" || !line.starts_with("## ")).collect::<Vec<_>>().join("\n");
    Some(body.trim().to_string())
}

fn parse(workspace: &Workspace, id: &str, text: &str, live: Option<bool>) -> Plan {
    let fields = frontmatter(text);
    let field = |key: &str| fields.get(key).cloned().unwrap_or_default();
    Plan {
        workspace: workspace.name.clone(),
        id: id.to_string(),
        topic: field("topic"),
        summary: field("summary"),
        status: if fields.get("status").is_some_and(|s| !s.is_empty()) { field("status") } else { "ended".into() },
        // `workitem` is the single item of records written before plans could make several.
        workitems: [field("workitems"), field("workitem")].join(",").split(',').map(str::trim).filter(|d| !d.is_empty()).map(String::from).collect(),
        created: field("created").parse().unwrap_or(0),
        has_plan: section(text, "Plan").is_some_and(|plan| !plan.is_empty()),
        live: live.is_some(),
        chat: live == Some(true),
    }
}

/// The workspace's plans, newest first.
fn list(workspace: &Workspace, live: &HashMap<String, bool>) -> Vec<Plan> {
    let Ok(entries) = fs::read_dir(folder(&workspace.dir)) else {
        return vec![];
    };
    let mut plans: Vec<Plan> = entries
        .filter_map(std::result::Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_string();
            let id = name.strip_suffix(".md").filter(|id| valid_id(id))?;
            let text = fs::read_to_string(entry.path()).ok()?;
            Some(parse(workspace, id, &text, live.get(&session_name(id)).copied()))
        })
        .collect();
    plans.sort_by(|a, b| b.created.cmp(&a.created).then_with(|| a.id.cmp(&b.id)));
    plans
}

/// Live `wi-plan-*` session names of this workspace, each with whether it is a chat session.
fn live_sessions(sessions: &[tmux::Session], dead: &HashSet<String>, workspace: &Workspace) -> HashMap<String, bool> {
    sessions
        .iter()
        .filter(|s| is_session(&s.name) && !dead.contains(&s.name) && tmux::named(sessions, workspace, &s.name).is_some())
        .map(|s| (s.name.clone(), !s.chat.is_empty()))
        .collect()
}

/// Dispatcher housekeeping: a plan whose session exited or is gone is `ended`, and an exited
/// session is killed. The caller holds `AppState::busy`, which `create` and `resume` also hold
/// between writing `working` and starting the session.
pub async fn reap(state: &AppState, workspace: &Workspace, sessions: &[tmux::Session], dead: &HashSet<String>) {
    let live = live_sessions(sessions, dead, workspace);
    for plan in list(workspace, &live) {
        let name = session_name(&plan.id);
        if tmux::named(sessions, workspace, &name).is_some() && dead.contains(&name) {
            tmux::kill(state.tmux_socket.as_deref(), &name).await;
        }
        if !plan.live && plan.status != "ended" {
            if let Some(path) = record(workspace, &plan.id) {
                let _ = workitem::set_fields(&path, &[("status", "ended")]);
            }
        }
    }
}

fn workspace_of(state: &AppState, name: &str) -> Result<Workspace> {
    state.store.workspace(name).ok_or(ApiError::not_found("workspace"))
}

fn internal(message: impl ToString) -> ApiError {
    ApiError(StatusCode::INTERNAL_SERVER_ERROR, message.to_string())
}

fn conflict(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::CONFLICT, message.into())
}

/// Plans of every configured workspace, newest first per workspace.
/// The plans of every workspace.
pub fn all(workspaces: &[Workspace], sessions: &[tmux::Session], dead: &HashSet<String>) -> Vec<Plan> {
    workspaces.iter().flat_map(|workspace| list(workspace, &live_sessions(sessions, dead, workspace))).collect()
}

#[derive(Serialize)]
pub struct Detail {
    #[serde(flatten)]
    plan: Plan,
    /// The text typed when the session was started.
    prompt: String,
    /// The saved `## Plan`, if any.
    text: Option<String>,
}

pub async fn plan(State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>) -> Result<Json<Detail>> {
    let workspace = workspace_of(&state, &workspace)?;
    let path = record(&workspace, &id).ok_or(ApiError::not_found("plan"))?;
    let text = fs::read_to_string(&path).map_err(internal)?;
    let sessions = tmux::sessions(state.tmux_socket.as_deref()).await;
    let dead = tmux::dead_sessions(state.tmux_socket.as_deref()).await;
    let live = live_sessions(&sessions, &dead, &workspace);
    Ok(Json(Detail {
        plan: parse(&workspace, &id, &text, live.get(&session_name(&id)).copied()),
        prompt: section(&text, "Prompt").unwrap_or_default(),
        text: section(&text, "Plan").filter(|plan| !plan.is_empty()),
    }))
}

#[derive(Deserialize)]
pub struct NewPlan {
    input: String,
}

#[derive(Serialize)]
pub struct Started {
    id: String,
    session: String,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A random (version 4) UUID, which `claude --session-id` requires.
pub fn uuid() -> String {
    let mut bytes: [u8; 16] = rand::rng().random();
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let h = hex(&bytes);
    format!("{}-{}-{}-{}-{}", &h[..8], &h[8..12], &h[12..16], &h[16..20], &h[20..])
}

fn topic(input: &str) -> String {
    // A pasted image is an `Image: <path>` line (decision 120), not a topic.
    let line = input.lines().map(str::trim).find(|line| !line.is_empty() && !line.starts_with("Image: ")).unwrap_or("Pasted image");
    match line.char_indices().nth(TOPIC_MAX - 1) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line.to_string(),
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// An attachment's name made safe to write in its folder: the last path component, without control
/// characters or leading dots (so never `.` or `..`), at most `NAME_MAX` bytes; `attachment` when
/// nothing is left.
fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let clean: String = base.chars().filter(|c| !c.is_control()).collect();
    let clean = clean.trim().trim_start_matches('.').trim();
    let mut end = clean.len().min(NAME_MAX);
    while !clean.is_char_boundary(end) {
        end -= 1;
    }
    let clean = clean[..end].trim_end();
    if clean.is_empty() { "attachment".into() } else { clean.to_string() }
}

/// `name`, or `name-2`, `name-3`, ... before its extension, whichever is not in `taken`.
fn unique_name(name: &str, taken: &HashSet<String>) -> String {
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    };
    (1..).map(|n| if n == 1 { name.to_string() } else { format!("{stem}-{n}{ext}") }).find(|c| !taken.contains(c)).unwrap()
}

/// The list appended to the request when files came with it.
fn attached(paths: &[PathBuf]) -> String {
    if paths.is_empty() {
        return String::new();
    }
    let list: String = paths.iter().map(|p| format!("- {}\n", p.display())).collect();
    format!("\nAttached files:\n{list}")
}

/// The first prompt: the planning rules, then what the human typed and the files that came with it.
fn prompt(state: &AppState, workspace: &Workspace, session: &str, input: &str, attachments: &[PathBuf]) -> String {
    let note = state.skills_dir.join("workitem-pipeline/bin/workitem-plan-note");
    format!(
        "This is a planning session in workspace {workspace}, started from the Workload web UI. A human wants to think something through \
with you: explore the code, answer questions, compare options and work towards a plan. Ask when something is unclear.\n\
The workspace has these boards, each with its repo; all of the repos are added to this session:\n{boards}\
You do not change code here. Edits outside {workspace} are refused; prefer read-only shell commands, others ask the human first.\n\
Only when the human asks, you may edit the workspace's board files ({workspace}/boards/<board>.json) and skills ({workspace}/skills/, \
{workspace}/boards/<board>/skills/). Do not edit existing workitems; their stage changes only through workitem-move.\n\
Keep the record of this session current, always with exactly these commands:\n\
- Right after reading the request, and after each meaningful step: python3 {note} \"<one line: what this is about and where it stands>\"\n\
- Only when the human wants a plan saved: python3 {note} --plan <<'PLAN' ... PLAN (the whole plan as markdown on stdin).\n\
- Only when the human asks for workitems: follow the instructions in {create} with --workspace {workspace} --board <board>, once per board \
the work touches (one item per repo, linked with depends_on as that skill describes), then python3 {note} --workitem <dir> for each item.\n\
The status (working, waiting) is kept by hooks; do not set it. The tmux session is {session}.\n\
The request, as typed in the web UI:\n\n{input}\n{files}",
        workspace = workspace.dir.display(),
        files = if attachments.is_empty() { String::new() } else { format!("{}Read them with your file tools.\n", attached(attachments)) },
        boards = launch::board_list(state, workspace),
        note = note.display(),
        create = state.skills_dir.join("workitem-create/SKILL.md").display(),
    )
}

fn bad_request(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, message.into())
}

/// The request text and the files sent with it, as (name as sent, content).
type Upload = (String, Vec<(String, Bytes)>);

/// Reads `create`'s body: JSON `{ input }`, or `multipart/form-data` with an `input` field and any
/// number of `files` parts.
async fn upload(state: &Shared, request: Request) -> Result<Upload> {
    let multipart = request.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.trim_start().to_ascii_lowercase().starts_with("multipart/form-data"));
    if !multipart {
        let Json(body) = Json::<NewPlan>::from_request(request, state).await.map_err(|e| ApiError(e.status(), e.body_text()))?;
        return Ok((body.input, vec![]));
    }
    let mut form = Multipart::from_request(request, state).await.map_err(|e| ApiError(e.status(), e.body_text()))?;
    let field_error = |e: axum::extract::multipart::MultipartError| ApiError(e.status(), e.body_text());
    let (mut input, mut files) = (None, vec![]);
    while let Some(field) = form.next_field().await.map_err(field_error)? {
        match field.name() {
            Some("input") => input = Some(field.text().await.map_err(field_error)?),
            Some("files") => {
                let name = field.file_name().unwrap_or_default().to_string();
                let data = field.bytes().await.map_err(field_error)?;
                // A file input with nothing chosen sends an empty part without a name.
                if !(name.is_empty() && data.is_empty()) {
                    files.push((name, data));
                }
            }
            other => return Err(bad_request(format!("unexpected form field '{}'", other.unwrap_or_default()))),
        }
    }
    Ok((input.unwrap_or_default(), files))
}

/// Writes the files into `dir`, under safe and distinct names, and returns their paths.
fn save_attachments(dir: &Path, files: &[(String, Bytes)]) -> std::io::Result<Vec<PathBuf>> {
    let mut taken = HashSet::new();
    let mut paths = vec![];
    for (name, data) in files {
        let name = unique_name(&safe_name(name), &taken);
        let path = dir.join(&name);
        fs::write(&path, data)?;
        taken.insert(name);
        paths.push(path);
    }
    Ok(paths)
}

pub async fn create(State(state): State<Shared>, UrlPath(workspace): UrlPath<String>, request: Request) -> Result<(StatusCode, Json<Started>)> {
    let workspace = workspace_of(&state, &workspace)?;
    let (input, files) = upload(&state, request).await?;
    let input = input.trim();
    if input.is_empty() {
        return Err(bad_request("describe what you want to plan"));
    }
    let id = hex(&rand::rng().random::<[u8; 3]>());
    let session = session_name(&id);
    let agent = state.store.agent_for(&workspace);
    // Kinds that pick their own id get it recorded by their glue once it exists.
    let agent_session = if launch::presets_session(agent.kind) { uuid() } else { String::new() };
    let folder = folder(&workspace.dir);
    let path = folder.join(format!("{id}.md"));
    let own = files_folder(&workspace.dir, &id);
    let _busy = state.busy.lock().await;
    if path.exists() || own.exists() {
        return Err(conflict(format!("plan {id} already exists, try again")));
    }
    // Removes what this request wrote, when it fails.
    let undo = || {
        let _ = fs::remove_file(&path);
        let _ = fs::remove_dir_all(&own);
    };
    fs::create_dir_all(&folder).map_err(internal)?;
    let saved = if files.is_empty() {
        vec![]
    } else {
        let dir = own.join("attachments");
        match fs::create_dir_all(&dir).and_then(|()| save_attachments(&dir, &files)) {
            Ok(paths) => paths,
            Err(e) => {
                undo();
                return Err(internal(e));
            }
        }
    };
    let text = format!(
        "---\ntopic: {topic}\nsummary: \nstatus: working\nagent: {kind}\nagent_session: {agent_session}\ncreated: {created}\n{images}---\n\n## Prompt\n\n{input}\n{files}",
        topic = topic(input),
        images = match attachments::named(&workspace.dir, input).join(", ") {
            names if names.is_empty() => String::new(),
            names => format!("{}: {names}\n", attachments::FIELD),
        },
        kind = agent.kind.name(),
        created = now(),
        files = attached(&saved),
    );
    let prompt = prompt(&state, &workspace, &session, input, &saved);
    if let Err(e) = fs::write(&path, text) {
        undo();
        return Err(internal(e));
    }
    let preset = (!agent_session.is_empty()).then_some(agent_session.as_str());
    if let Err(e) = launch::spawn_plan(&state, &session, &workspace, &path, &agent, Conversation::New(preset), Some(&prompt)).await {
        undo();
        return Err(conflict(e));
    }
    Ok((StatusCode::ACCEPTED, Json(Started { id, session })))
}

/// Continues an ended plan's agent conversation in a new `wi-plan-<id>` session, with the kind
/// that holds it: the workspace's agent when it is that kind, else the kind's own CLI. Older
/// records hold a Claude conversation as `claude_session`.
pub async fn resume(State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>) -> Result<(StatusCode, Json<Started>)> {
    let workspace = workspace_of(&state, &workspace)?;
    let path = record(&workspace, &id).ok_or(ApiError::not_found("plan"))?;
    let text = fs::read_to_string(&path).map_err(internal)?;
    let fields = frontmatter(&text);
    let field = |key: &str| fields.get(key).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let kind = match field("agent") {
        Some(name) => serde_json::from_value::<AgentKind>(serde_json::Value::String(name.clone())).map_err(|_| conflict(format!("the plan's agent '{name}' is unknown")))?,
        None => AgentKind::Claude,
    };
    let Some(agent_session) = field("agent_session").or_else(|| field("claude_session")) else {
        return Err(conflict(format!("the plan has no {} session to resume", kind.name())));
    };
    let agent = Some(state.store.agent_for(&workspace)).filter(|a| a.kind == kind).unwrap_or(Agent { kind, command: None });
    let session = session_name(&id);
    let _busy = state.busy.lock().await;
    let sessions = tmux::sessions(state.tmux_socket.as_deref()).await;
    if tmux::named(&sessions, &workspace, &session).is_some() {
        return Err(conflict(format!("{session} is still running")));
    }
    // A chat resume runs no turn until the human writes, so it starts waiting (decision 106).
    let status = if launch::headless(&workspace, agent.kind) { "waiting" } else { "working" };
    workitem::set_fields(&path, &[("status", status)]).map_err(internal)?;
    if let Err(e) = launch::spawn_plan(&state, &session, &workspace, &path, &agent, Conversation::Resume(&agent_session), None).await {
        let _ = workitem::set_fields(&path, &[("status", "ended")]);
        return Err(conflict(e));
    }
    Ok((StatusCode::ACCEPTED, Json(Started { id, session })))
}

/// Kills the plan's session, if any, and deletes its record and its files.
pub async fn delete(State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>) -> Result<StatusCode> {
    let workspace = workspace_of(&state, &workspace)?;
    let path = record(&workspace, &id).ok_or(ApiError::not_found("plan"))?;
    let session = session_name(&id);
    let _busy = state.busy.lock().await;
    let sessions = tmux::sessions(state.tmux_socket.as_deref()).await;
    if tmux::named(&sessions, &workspace, &session).is_some() {
        tmux::kill(state.tmux_socket.as_deref(), &session).await;
    }
    let images = fs::read_to_string(&path).ok().and_then(|text| frontmatter(&text).remove(attachments::FIELD)).unwrap_or_default();
    fs::remove_file(&path).map_err(internal)?;
    let own = files_folder(&workspace.dir, &id);
    if own.exists() {
        fs::remove_dir_all(&own).map_err(internal)?;
    }
    let _ = fs::remove_dir_all(crate::chat::plan_dir(&workspace.dir, &id));
    attachments::release(&workspace.dir, &images);
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_and_sessions() {
        assert!(is_session("wi-plan-0a1b2c"));
        assert!(!is_session("wi-plan-"));
        assert!(!is_session("wi-plan-../x"));
        assert!(!is_session("wi-new-0a1b2c"));
    }

    #[test]
    fn uuid_is_version_4() {
        let id = uuid();
        assert_eq!(id.len(), 36);
        assert_eq!(&id[14..15], "4");
        assert!(matches!(&id[19..20], "8" | "9" | "a" | "b"));
    }

    #[test]
    fn topic_is_the_first_line_capped() {
        assert_eq!(topic("\n  How to split auth?\nmore"), "How to split auth?");
        assert_eq!(topic(&"ä".repeat(200)).chars().count(), TOPIC_MAX);
        assert_eq!(topic("Image: /w/attachments/a.png\nWhy this?"), "Why this?");
        assert_eq!(topic("Image: /w/attachments/a.png"), "Pasted image");
    }

    #[test]
    fn sections_end_at_the_next_heading() {
        let text = "---\na: b\n---\n\n## Prompt\n\nx\ny\n\n## Plan\n\n1. z\n";
        assert_eq!(section(text, "Prompt").as_deref(), Some("x\ny"));
        assert_eq!(section(text, "Plan").as_deref(), Some("1. z"));
        assert_eq!(section(text, "Other"), None);
    }

    #[test]
    fn attachment_names_stay_in_their_folder() {
        assert_eq!(safe_name("notes.md"), "notes.md");
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name("C:\\Users\\x\\shot.png"), "shot.png");
        assert_eq!(safe_name(".."), "attachment");
        assert_eq!(safe_name("dir/.."), "attachment");
        assert_eq!(safe_name(".env"), "env");
        assert_eq!(safe_name("a\nb\0c.txt"), "abc.txt");
        assert_eq!(safe_name(""), "attachment");
        assert!(safe_name(&"ä".repeat(300)).len() <= NAME_MAX);
    }

    #[test]
    fn clashing_names_get_a_number() {
        let taken: HashSet<String> = ["a.txt", "a-2.txt", "README"].map(String::from).into();
        assert_eq!(unique_name("a.txt", &taken), "a-3.txt");
        assert_eq!(unique_name("README", &taken), "README-2");
        assert_eq!(unique_name("b.txt", &taken), "b.txt");
    }

    #[test]
    fn the_plan_runs_past_its_own_headings() {
        let text = "---\na: b\n---\n\n## Prompt\n\nx\n\n## Plan\n\n## Sub\n\n1. z\n";
        assert_eq!(section(text, "Prompt").as_deref(), Some("x"));
        assert_eq!(section(text, "Plan").as_deref(), Some("## Sub\n\n1. z"));
    }
}
