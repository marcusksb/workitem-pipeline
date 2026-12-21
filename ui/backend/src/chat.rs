//! Chat sessions (decision 106): item and planning sessions of a workspace with `session_ui =
//! "chat"` run headless Claude (`-p`, stream-json) in the usual tmux session. Its conversation is
//! two files per conversation id in the session's chat folder: `<id>.in.jsonl`, which a `tail -f`
//! feeds to Claude's stdin (see `launch::LAUNCH_CHAT`), and `<id>.out.jsonl`, which Claude's stdout
//! is appended to, user messages included (`--replay-user-messages`), so the file alone is the whole
//! history. The routes here append to the first, interrupt the turn, and stream the second.
use std::{
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path as UrlPath, State,
    },
    http::StatusCode,
    response::Response,
    Json,
};
use serde::Deserialize;
use serde_json::json;

use crate::{api::ApiError, attachments, config::Workspace, permissions, plans, tmux, workitem, AppState, Shared};

type Result<T> = std::result::Result<T, ApiError>;

/// What the turn-end hook sets an item to between turns: idle until the human writes. `workitem-notify --turn-end`, `--turn-start` and
/// `boardState.ts::WAITING_FOR_INPUT` repeat it (decision 113); change all three together.
pub const WAITING_FOR_INPUT: &str = "blocked: waiting for input";

/// The folder of an item's chat files; a dot folder, so the Files tab leaves it out.
pub fn item_dir(workspace: &Path, dir: &str) -> PathBuf {
    workspace.join(dir).join(".chat")
}

/// The folder of a planning session's chat files, next to its record.
pub fn plan_dir(workspace: &Path, id: &str) -> PathBuf {
    workspace.join("plans").join(format!("{id}.chat"))
}

/// A conversation id is a file name here, so only plain ones are accepted.
pub fn valid_conversation(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// One conversation's files.
pub struct Chat {
    pub dir: PathBuf,
    pub id: String,
}

impl Chat {
    pub fn input(&self) -> PathBuf {
        self.dir.join(format!("{}.in.jsonl", self.id))
    }

    pub fn output(&self) -> PathBuf {
        self.dir.join(format!("{}.out.jsonl", self.id))
    }

    /// The human's first message while the launch prompt's turn runs (decision 121): the turn-end
    /// hook (`workitem-notify --turn-end`) moves it into the input. Claude reads a line queued in
    /// the input during a turn into that turn, so the message would arrive mid-work.
    pub fn next(&self) -> PathBuf {
        self.dir.join(format!("{}.next.jsonl", self.id))
    }

    /// Empties the input, since a resume must not replay the earlier user messages as new turns,
    /// and writes `prompt` as its first line and `message` to `next` (a start without one removes
    /// a left-over one); creates the output when the conversation is new,
    /// which a continued one appends to. Called after the session name is known to be free, so a
    /// live session's input is never truncated.
    pub fn prepare(&self, prompt: Option<&str>, message: Option<&str>) -> std::result::Result<(), String> {
        let fail = |path: &Path| {
            let path = path.to_path_buf();
            move |e: std::io::Error| format!("{}: {e}", path.display())
        };
        if !valid_conversation(&self.id) {
            return Err(format!("'{}' is not a conversation id", self.id));
        }
        fs::create_dir_all(&self.dir).map_err(fail(&self.dir))?;
        let lines = |text: Option<&str>| text.map(|text| user_line(text) + "\n").unwrap_or_default();
        fs::write(self.input(), lines(prompt)).map_err(fail(&self.input()))?;
        match message {
            Some(_) => fs::write(self.next(), lines(message)).map_err(fail(&self.next()))?,
            None => fs::remove_file(self.next())
                .or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) })
                .map_err(fail(&self.next()))?,
        }
        let output = self.output();
        let mut file = fs::OpenOptions::new().create(true).read(true).append(true).open(&output).map_err(fail(&output))?;
        // A session killed mid-write leaves a partial last line; the next event must not join it.
        let len = file.metadata().map_err(fail(&output))?.len();
        if len > 0 {
            let mut last = [0u8];
            file.seek(SeekFrom::Start(len - 1)).and_then(|_| file.read_exact(&mut last)).map_err(fail(&output))?;
            if last[0] != b'\n' {
                file.write_all(b"\n").map_err(fail(&output))?;
            }
        }
        // Tells the chat a new process starts: a turn cut off by the last one's end is not running,
        // and the first message that waits in `next` shows as sent until Claude echoes it.
        let start = match message {
            Some(message) => json!({ "type": "session_start", "queued": message }),
            None => json!({ "type": "session_start" }),
        };
        file.write_all(format!("{start}\n").as_bytes()).map_err(fail(&output))?;
        Ok(())
    }
}

/// Appends the marker that says where a conversation's mode changed (decision 109); the chat
/// shows it as a divider. Best effort: a missing marker only loses the divider.
pub fn mark_switch(dir: &Path, id: &str, to_chat: bool) {
    if !valid_conversation(id) {
        return;
    }
    let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(Chat { dir: dir.to_path_buf(), id: id.to_string() }.output()) else {
        return;
    };
    // Never glue it to a line the killed session left unfinished.
    let _ = file.write_all(format!("\n{}\n", json!({ "type": "workload_switch", "to": if to_chat { "chat" } else { "terminal" } })).as_bytes());
}

/// A user turn in Claude's stream-json input.
pub fn user_line(text: &str) -> String {
    json!({ "type": "user", "message": { "role": "user", "content": text } }).to_string()
}

fn interrupt_line() -> String {
    json!({ "type": "control_request", "request_id": plans::uuid(), "request": { "subtype": "interrupt" } }).to_string()
}

/// What a route addresses: an item or a planning session.
pub enum Target {
    Item(String),
    Plan(String),
}

pub(crate) struct Resolved {
    session: String,
    dir: PathBuf,
}

impl Target {
    pub(crate) fn resolve(&self, workspace: &Workspace) -> Result<Resolved> {
        match self {
            Target::Item(dir) => {
                workitem::read(workspace, dir).ok_or(ApiError::not_found("workitem"))?;
                Ok(Resolved { session: format!("wi-{dir}"), dir: item_dir(&workspace.dir, dir) })
            }
            Target::Plan(id) => {
                plans::record(workspace, id).ok_or(ApiError::not_found("plan"))?;
                Ok(Resolved { session: plans::session_name(id), dir: plan_dir(&workspace.dir, id) })
            }
        }
    }
}

fn conflict(message: &str) -> ApiError {
    ApiError(StatusCode::CONFLICT, message.into())
}

fn workspace_of(state: &AppState, name: &str) -> Result<Workspace> {
    state.store.workspace(name).ok_or(ApiError::not_found("workspace"))
}

/// The conversation of the target's live chat session: the session exists, its pane is alive and
/// it carries a conversation id.
async fn live(state: &AppState, workspace: &Workspace, resolved: &Resolved) -> Result<Chat> {
    let socket = state.tmux_socket.as_deref();
    let sessions = tmux::sessions(socket).await;
    let dead = tmux::dead_sessions(socket).await;
    let session = tmux::named(&sessions, workspace, &resolved.session).filter(|s| !dead.contains(&s.name));
    match session {
        Some(s) if valid_conversation(&s.chat) => Ok(Chat { dir: resolved.dir.clone(), id: s.chat.clone() }),
        _ => Err(conflict("there is no running chat session")),
    }
}

/// The conversation to show: the live session's, else the newest one on disk, so an ended
/// session's history stays readable.
async fn shown(state: &AppState, workspace: &Workspace, resolved: &Resolved) -> Option<Chat> {
    if let Ok(chat) = live(state, workspace, resolved).await {
        return Some(chat);
    }
    let newest = fs::read_dir(&resolved.dir)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_string();
            let id = name.strip_suffix(".out.jsonl").filter(|id| valid_conversation(id))?.to_string();
            Some((entry.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH), id))
        })
        .max()?;
    Some(Chat { dir: resolved.dir.clone(), id: newest.1 })
}

/// Appends one line to the input. `O_APPEND`, never a rename: `tail -f` follows the file it opened.
fn append(path: &Path, line: &str) -> std::io::Result<()> {
    let mut file = fs::OpenOptions::new().append(true).open(path)?;
    file.write_all(format!("{line}\n").as_bytes())
}

async fn send(state: &AppState, workspace: &str, target: Target, line: impl FnOnce() -> Result<String>) -> Result<StatusCode> {
    let workspace = workspace_of(state, workspace)?;
    let resolved = target.resolve(&workspace)?;
    let line = line()?;
    let chat = live(state, &workspace, &resolved).await?;
    append(&chat.input(), &line).map_err(|e| ApiError(StatusCode::INTERNAL_SERVER_ERROR, format!("{}: {e}", chat.input().display())))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Text {
    text: String,
}

fn message_line(body: Text) -> Result<String> {
    if body.text.trim().is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "write a message".into()));
    }
    Ok(user_line(&body.text))
}

/// A message starts a turn, so an item the turn-end hook left waiting for input is `working` again.
/// The images it names are listed in the item, so removing it deletes them (decision 120).
pub async fn item_message(State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>, Json(body): Json<Text>) -> Result<StatusCode> {
    let text = body.text.clone();
    let status = send(&state, &workspace, Target::Item(dir.clone()), || message_line(body)).await?;
    if let Some((ws, path)) = workspace_of(&state, &workspace).ok().and_then(|ws| workitem::path(&ws, &dir).map(|p| (ws, p))) {
        let _ = workitem::set_field_if(&path, "agent_status", "working", |s| s == WAITING_FOR_INPUT);
        let _ = attachments::record(&path, &ws.dir, &text);
    }
    Ok(status)
}

pub async fn item_interrupt(State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>) -> Result<StatusCode> {
    send(&state, &workspace, Target::Item(dir), || Ok(interrupt_line())).await
}

pub async fn plan_message(State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>, Json(body): Json<Text>) -> Result<StatusCode> {
    let text = body.text.clone();
    let status = send(&state, &workspace, Target::Plan(id.clone()), || message_line(body)).await?;
    if let Some((ws, path)) = workspace_of(&state, &workspace).ok().and_then(|ws| plans::record(&ws, &id).map(|p| (ws, p))) {
        let _ = attachments::record(&path, &ws.dir, &text);
    }
    Ok(status)
}

pub async fn plan_interrupt(State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>) -> Result<StatusCode> {
    send(&state, &workspace, Target::Plan(id), || Ok(interrupt_line())).await
}

async fn stream(upgrade: WebSocketUpgrade, state: &Shared, workspace: &str, target: Target) -> Result<Response> {
    let workspace = workspace_of(state, workspace)?;
    let key = permissions::key(&workspace.name, &target);
    let resolved = target.resolve(&workspace)?;
    let chat = shown(state, &workspace, &resolved).await.ok_or(ApiError::not_found("chat"))?;
    let state = state.clone();
    Ok(upgrade.on_upgrade(move |socket| follow(socket, chat, state, key, workspace, resolved)))
}

pub async fn item_stream(upgrade: WebSocketUpgrade, State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>) -> Result<Response> {
    stream(upgrade, &state, &workspace, Target::Item(dir)).await
}

pub async fn plan_stream(upgrade: WebSocketUpgrade, State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>) -> Result<Response> {
    stream(upgrade, &state, &workspace, Target::Plan(id)).await
}

/// What `path` holds from `offset` on, up to a megabyte.
fn read_from(path: &Path, offset: u64) -> std::io::Result<Vec<u8>> {
    let mut file = fs::File::open(path)?;
    file.seek(SeekFrom::Start(offset))?;
    let mut bytes = vec![];
    file.take(1 << 20).read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// Sends every line of the output file as a text frame, from its start, then each line as it is
/// appended. Only whole lines are sent: Claude's write may be caught half done. The pending
/// permission requests of the conversation (`key`) go out as a `permission` frame whenever they
/// change, and on connect when there are any (decision 107). One `workload_live` frame, with the
/// conversation id, follows the first read that reaches the end of the file: what came before it is
/// history (decision 119). When the target's live session
/// holds another conversation (the next run started), the socket is closed so the client
/// reconnects to that one.
async fn follow(mut socket: WebSocket, chat: Chat, state: Shared, key: String, workspace: Workspace, resolved: Resolved) {
    let path = chat.output();
    let mut check = tokio::time::interval(Duration::from_secs(1));
    let mut sent = vec![];
    let mut offset = 0u64;
    let mut pending: Vec<u8> = vec![];
    let mut caught_up = false;
    let mut tick = tokio::time::interval(Duration::from_millis(150));
    loop {
        tokio::select! {
            _ = tick.tick() => {
                let requests = permissions::requests(&state, &key);
                if requests != sent {
                    let frame = json!({ "type": "permission", "requests": requests }).to_string();
                    if socket.send(Message::Text(frame.into())).await.is_err() {
                        return;
                    }
                    sent = requests;
                }
                let at = offset;
                let file = path.clone();
                let Ok(Ok(bytes)) = tokio::task::spawn_blocking(move || read_from(&file, at)).await else { continue };
                offset += bytes.len() as u64;
                let at_end = bytes.len() < 1 << 20;
                pending.extend(bytes);
                while let Some(end) = pending.iter().position(|b| *b == b'\n') {
                    let line: Vec<u8> = pending.drain(..=end).collect();
                    let text = String::from_utf8_lossy(&line[..end]).into_owned();
                    if !text.is_empty() && socket.send(Message::Text(text.into())).await.is_err() {
                        return;
                    }
                }
                // A half-written last line (Claude is still writing it) is not history yet.
                if at_end && pending.is_empty() && !caught_up {
                    caught_up = true;
                    if socket.send(Message::Text(json!({ "type": "workload_live", "conversation": chat.id }).to_string().into())).await.is_err() {
                        return;
                    }
                }
            }
            _ = check.tick() => {
                if live(&state, &workspace, &resolved).await.is_ok_and(|live| live.id != chat.id) {
                    return;
                }
            }
            message = socket.recv() => match message {
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => return,
                Some(Ok(_)) => {}
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_user_line_is_a_stream_json_user_message() {
        let line: serde_json::Value = serde_json::from_str(&user_line("hi \"there\"\nnow")).unwrap();
        assert_eq!(line, json!({ "type": "user", "message": { "role": "user", "content": "hi \"there\"\nnow" } }));
    }

    #[test]
    fn an_interrupt_is_a_control_request() {
        let line: serde_json::Value = serde_json::from_str(&interrupt_line()).unwrap();
        assert_eq!((line["type"].as_str(), line["request"]["subtype"].as_str()), (Some("control_request"), Some("interrupt")));
        assert!(line["request_id"].as_str().is_some_and(|id| id.len() == 36));
    }

    #[test]
    fn prepare_empties_the_input_and_keeps_the_output() {
        let dir = tempfile::tempdir().unwrap();
        let chat = Chat { dir: dir.path().join(".chat"), id: "abc-1".into() };
        chat.prepare(Some("first"), Some("hi")).unwrap();
        assert_eq!(fs::read_to_string(chat.input()).unwrap(), format!("{}\n", user_line("first")));
        assert_eq!(fs::read_to_string(chat.next()).unwrap(), format!("{}\n", user_line("hi")), "the message waits for the first turn's end");
        assert_eq!(fs::read_to_string(chat.output()).unwrap(), "{\"type\":\"session_start\",\"queued\":\"hi\"}\n", "each start is marked, with the message that waits");
        let start = "{\"type\":\"session_start\"}\n";
        fs::write(chat.output(), "old\n").unwrap();
        append(&chat.input(), "second").unwrap();
        chat.prepare(None, None).unwrap();
        assert_eq!(fs::read_to_string(chat.input()).unwrap(), "", "a resume replays nothing");
        assert!(!chat.next().exists(), "nor sends a message a dead session left waiting");
        assert_eq!(fs::read_to_string(chat.output()).unwrap(), format!("old\n{start}"), "history stays");
        fs::write(chat.output(), "old\n{\"cut").unwrap();
        chat.prepare(None, None).unwrap();
        assert_eq!(fs::read_to_string(chat.output()).unwrap(), format!("old\n{{\"cut\n{start}"), "a partial line is ended");
    }

    #[test]
    fn a_conversation_id_is_a_plain_file_name() {
        assert!(valid_conversation("0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"));
        for bad in ["", "../x", "a/b", "a.b", "a b"] {
            assert!(!valid_conversation(bad), "{bad}");
            assert!(Chat { dir: PathBuf::from("/nonexistent"), id: bad.into() }.prepare(None, None).is_err());
        }
    }

    #[test]
    fn reading_continues_from_an_offset() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("out");
        fs::write(&file, "one\ntwo\n").unwrap();
        assert_eq!(read_from(&file, 4).unwrap(), b"two\n");
        assert!(read_from(&dir.path().join("none"), 0).is_err());
    }
}
