//! The `permission` MCP tool of chat sessions (decision 107): Claude's `--permission-prompt-tool`
//! calls it when a tool needs the human's yes, and the call stays open until the UI answers.

use std::path::PathBuf;

use axum::{
    extract::{Path as UrlPath, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::oneshot;

use crate::{
    api::ApiError,
    chat::Target,
    config::Workspace,
    plans, questions, workitem, AppState, Shared,
};

/// The block of an item that waits for a permission answer.
pub const BLOCKED: &str = "blocked: permission: ";

/// The requests of one conversation that wait for the human, and the status they replaced,
/// which comes back when the last is gone.
pub struct Waiting {
    prior: String,
    list: Vec<Pending>,
}

/// One request that waits for the human.
pub struct Pending {
    id: String,
    /// The JSON-RPC id of its `tools/call`, which a `notifications/cancelled` names.
    rpc_id: Value,
    tool_name: String,
    input: Value,
    tool_use_id: String,
    asked_at: String,
    answer: Option<oneshot::Sender<Decision>>,
}

/// A pending request as the UI sees it.
#[derive(Serialize, PartialEq, Debug)]
pub struct Request {
    id: String,
    tool_name: String,
    input: Value,
    tool_use_id: String,
    asked_at: String,
}

/// The human's answer to one request.
#[derive(Deserialize)]
pub struct Decision {
    id: String,
    /// `allow` or `deny`.
    behavior: String,
    /// Why a request was denied; Claude sees it.
    #[serde(default)]
    message: Option<String>,
    /// The choices for an `AskUserQuestion`, put into the tool's input as `answers`.
    #[serde(default)]
    answers: Option<Value>,
}

/// Where a conversation's pending requests are kept: `<workspace>/<dir>` or `<workspace>/plan/<id>`.
pub fn key(workspace: &str, target: &Target) -> String {
    match target {
        Target::Item(dir) => format!("{workspace}/{dir}"),
        Target::Plan(id) => format!("{workspace}/plan/{id}"),
    }
}

pub fn requests(state: &AppState, key: &str) -> Vec<Request> {
    let pending = state.pending.lock().unwrap();
    let list = pending.get(key).map(|w| w.list.as_slice()).unwrap_or_default();
    list.iter().filter(|p| p.answer.is_some()).map(|p| Request { id: p.id.clone(), tool_name: p.tool_name.clone(), input: p.input.clone(), tool_use_id: p.tool_use_id.clone(), asked_at: p.asked_at.clone() }).collect()
}

/// Whether the item has a request that waits.
pub fn pending(state: &AppState, workspace: &str, dir: &str) -> bool {
    state.pending.lock().unwrap().contains_key(&format!("{workspace}/{dir}"))
}

/// Puts a permission block without its request (the backend restarted while it waited) back to
/// `working`. The check holds the lock and compares in the write, so a request answered or a
/// status written meanwhile is left alone.
pub fn lift_stale(state: &AppState, workspace: &str, dir: &str, path: &std::path::Path) {
    let pending = state.pending.lock().unwrap();
    if !pending.contains_key(&format!("{workspace}/{dir}")) {
        let _ = workitem::set_field_if(path, "agent_status", "working", |s| s.starts_with(BLOCKED));
    }
}

/// The file whose status the target keeps: an item's `workitem.md` (`agent_status`), a plan's
/// record (`status`).
fn status_file(workspace: &Workspace, target: &Target) -> Option<(PathBuf, &'static str)> {
    match target {
        Target::Item(dir) => workitem::path(workspace, dir).map(|path| (path, "agent_status")),
        Target::Plan(id) => plans::record(workspace, id).map(|path| (path, "status")),
    }
}

/// The text of a request, one line, for the item's status.
fn summary(tool_name: &str, input: &Value) -> String {
    let what = input.get("command").and_then(Value::as_str).map(String::from).unwrap_or_else(|| input.to_string());
    questions::summary(&format!("{tool_name} {what}"))
}

/// The status of a target with a request pending: an item names the request, a plan record is
/// `waiting`, as the Notification hook sets it in a terminal.
fn blocked_status(target: &Target, tool_name: &str, input: &Value) -> String {
    match target {
        Target::Item(_) => format!("{BLOCKED}{}", summary(tool_name, input)),
        Target::Plan(_) => "waiting".into(),
    }
}

fn is_blocked(target: &Target, status: &str) -> bool {
    match target {
        Target::Item(_) => status.starts_with(BLOCKED),
        Target::Plan(_) => status == "waiting",
    }
}

fn read_status(path: &std::path::Path, field: &str) -> Option<String> {
    std::fs::read_to_string(path).ok().and_then(|text| workitem::frontmatter(&text).remove(field))
}

/// Takes the request out of the pending list however the call ends: the answer arrives, Claude
/// cancels it, or the client goes (the session was killed), so an item is never left blocked by a
/// request nobody holds. While others wait the status names one of them; after the last it is the
/// status the first request replaced (`working` if that was a stale block or an `asking parent`
/// one, which a later answer lifts on its own). A status someone else changed meanwhile is left
/// alone. The status is written under the lock, so it cannot interleave
/// with a new request's.
struct Release<'a> {
    state: &'a AppState,
    workspace: &'a Workspace,
    target: &'a Target,
    key: String,
    id: String,
}

impl Drop for Release<'_> {
    fn drop(&mut self) {
        let mut pending = self.state.pending.lock().unwrap();
        let Some(waiting) = pending.get_mut(&self.key) else {
            return;
        };
        waiting.list.retain(|p| p.id != self.id);
        let next = match waiting.list.last() {
            Some(p) => blocked_status(self.target, &p.tool_name, &p.input),
            None => pending.remove(&self.key).map(|w| w.prior).unwrap_or_default(),
        };
        if let Some((path, field)) = status_file(self.workspace, self.target) {
            let _ = workitem::set_field_if(&path, field, &next, |s| is_blocked(self.target, s));
        }
        drop(pending);
        self.state.wake.notify_one();
    }
}

/// The `permission` tool: records the request, blocks the session's status, and returns once
/// the human answered, as Claude expects it: `{"behavior":"allow","updatedInput":...}` or
/// `{"behavior":"deny","message":...}`. There is no deadline: Claude has one answer to wait for.
pub async fn request(state: &AppState, workspace: &Workspace, target: &Target, args: &Value, rpc_id: &Value) -> Result<String, String> {
    let tool_name = args.get("tool_name").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("tool_name is required")?;
    let input = args.get("input").cloned().unwrap_or_else(|| json!({}));
    let tool_use_id = args.get("tool_use_id").and_then(Value::as_str).unwrap_or_default();
    let (answer, decision) = oneshot::channel();
    let id = plans::uuid();
    let key = key(&workspace.name, target);
    let file = status_file(workspace, target);
    {
        let mut pending = state.pending.lock().unwrap();
        let waiting = pending.entry(key.clone()).or_insert_with(|| {
            let prior = file.as_ref().and_then(|(path, field)| read_status(path, field)).filter(|s| !is_blocked(target, s) && !s.starts_with(questions::ASKING));
            Waiting { prior: prior.unwrap_or_else(|| "working".into()), list: vec![] }
        });
        waiting.list.push(Pending {
            id: id.clone(),
            rpc_id: rpc_id.clone(),
            tool_name: tool_name.into(),
            input: input.clone(),
            tool_use_id: tool_use_id.into(),
            asked_at: questions::now(),
            answer: Some(answer),
        });
        if let Some((path, field)) = &file {
            // An open `ask_parent` question stays visible to the parent's watcher.
            let _ = workitem::set_field_if(path, field, &blocked_status(target, tool_name, &input), |s| !s.starts_with(questions::ASKING));
        }
    }
    let _release = Release { state, workspace, target, key, id };
    state.wake.notify_one();
    let decision = decision.await.map_err(|_| "the request was dropped")?;
    Ok(result(&input, decision))
}

/// Claude gave up on a call (the human interrupted, or its timeout): dropping the answer's sender
/// ends the waiting call, whose guard lifts the block.
pub fn cancel(state: &AppState, workspace: &str, target: &Target, rpc_id: &Value) {
    let mut pending = state.pending.lock().unwrap();
    if let Some(waiting) = pending.get_mut(&key(workspace, target)) {
        waiting.list.iter_mut().filter(|p| &p.rpc_id == rpc_id).for_each(|p| drop(p.answer.take()));
    }
}

fn result(input: &Value, decision: Decision) -> String {
    if decision.behavior != "allow" {
        let message = decision.message.filter(|m| !m.trim().is_empty()).unwrap_or_else(|| "The user denied this tool call.".into());
        return json!({ "behavior": "deny", "message": message }).to_string();
    }
    let mut updated = input.clone();
    if let (Some(answers), Some(object)) = (decision.answers, updated.as_object_mut()) {
        object.insert("answers".into(), answers);
    }
    json!({ "behavior": "allow", "updatedInput": updated }).to_string()
}

async fn answer(state: &AppState, workspace: &str, target: Target, decision: Decision) -> Result<StatusCode, ApiError> {
    if !matches!(decision.behavior.as_str(), "allow" | "deny") {
        return Err(ApiError(StatusCode::BAD_REQUEST, "behavior is allow or deny".into()));
    }
    let workspace = state.store.workspace(workspace).ok_or(ApiError::not_found("workspace"))?;
    target.resolve(&workspace)?;
    let sender = {
        let mut pending = state.pending.lock().unwrap();
        let waiting = pending.get_mut(&key(&workspace.name, &target));
        waiting.and_then(|w| w.list.iter_mut().find(|p| p.id == decision.id)).and_then(|p| p.answer.take())
    };
    // A request whose answer was taken is gone for the UI at once, so a second answer is 404.
    let sender = sender.ok_or(ApiError::not_found("permission request"))?;
    sender.send(decision).map_err(|_| ApiError::not_found("permission request"))?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn item_answer(State(state): State<Shared>, UrlPath((workspace, dir)): UrlPath<(String, String)>, Json(decision): Json<Decision>) -> Result<StatusCode, ApiError> {
    answer(&state, &workspace, Target::Item(dir), decision).await
}

pub async fn plan_answer(State(state): State<Shared>, UrlPath((workspace, id)): UrlPath<(String, String)>, Json(decision): Json<Decision>) -> Result<StatusCode, ApiError> {
    answer(&state, &workspace, Target::Plan(id), decision).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decision(behavior: &str, message: Option<&str>, answers: Option<Value>) -> Decision {
        Decision { id: String::new(), behavior: behavior.into(), message: message.map(String::from), answers }
    }

    #[test]
    fn allow_returns_the_input_and_merges_the_answers() {
        let input = json!({ "questions": [{ "question": "Which?" }] });
        let plain: Value = serde_json::from_str(&result(&input, decision("allow", None, None))).unwrap();
        assert_eq!(plain, json!({ "behavior": "allow", "updatedInput": input }));
        let answers = json!({ "Which?": "A" });
        let asked: Value = serde_json::from_str(&result(&input, decision("allow", None, Some(answers.clone())))).unwrap();
        assert_eq!(asked["updatedInput"], json!({ "questions": [{ "question": "Which?" }], "answers": answers }));
    }

    #[test]
    fn deny_carries_a_message() {
        let denied: Value = serde_json::from_str(&result(&json!({}), decision("deny", Some("not here"), None))).unwrap();
        assert_eq!(denied, json!({ "behavior": "deny", "message": "not here" }));
        let denied: Value = serde_json::from_str(&result(&json!({}), decision("deny", Some(" "), None))).unwrap();
        assert_eq!(denied["message"], "The user denied this tool call.");
    }

    #[test]
    fn the_status_names_the_tool_and_its_command() {
        assert_eq!(summary("Bash", &json!({ "command": "rm -rf\n target" })), "Bash rm -rf target");
        assert_eq!(summary("Edit", &json!({ "file_path": "a" })), r#"Edit {"file_path":"a"}"#);
    }
}
