//! The `publish_artifact` tool of chat item sessions (decision 118). Headless Claude (`-p`) does
//! not load Claude Code's built-in `claude-artifacts` server, so a chat session cannot publish an
//! artifact itself. The tool hands the files to a short interactive Claude in a hidden tmux
//! session (`wa-<id>`), which publishes them, writes the result into the item folder and is
//! killed once it did.

use std::{
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
    time::{Duration, Instant},
};

use serde_json::Value;

use crate::{chat::Target, config::Workspace, launch, permissions, plans, tmux, AppState};

/// How long the publishing session may take before the call gives up.
const LIMIT: Duration = Duration::from_secs(300);

/// The model of the publishing session: it only reads the files and calls the publish tool.
const MODEL: &str = "sonnet";

/// One file to publish: `path` in the item folder, served at `as`.
#[derive(Debug)]
struct File {
    path: PathBuf,
    served: String,
}

pub async fn publish(state: &AppState, workspace: &Workspace, dir: &str, args: &Value, rpc_id: &Value) -> Result<String, String> {
    let folder = workspace.dir.join(dir).canonicalize().map_err(|e| format!("{dir}: {e}"))?;
    let files = files(&folder, args)?;
    let text = |key: &str| args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
    let (slug, title, label) = (text("slug"), text("title"), text("label"));
    for (key, value) in [("slug", slug), ("title", title), ("label", label)] {
        one_line(key, value.unwrap_or_default())?;
    }
    if slug.is_none() && title.is_none() {
        return Err("title is required for a new artifact".into());
    }
    let id = plans::uuid();
    let result = format!(".artifact-{id}.json");
    let session = format!("wa-{}", &id[..8]);
    let prompt = prompt(&files, &folder, slug, title, label, &result);
    let key = key(&workspace.name, &Target::Item(dir.into()), rpc_id);
    state.publishing.lock().unwrap().insert(key.clone());
    let mut cleanup = Cleanup { state, key, session, result: folder.join(&result), done: false };
    launch::spawn_publisher(state, &cleanup.session, workspace, &folder, MODEL, &prompt, &result).await?;
    let outcome = wait(state, &cleanup.key, &cleanup.session, &cleanup.result, &workspace.dir).await;
    tmux::kill(state.tmux_socket.as_deref(), &cleanup.session).await;
    let _ = fs::remove_file(&cleanup.result);
    cleanup.done = true;
    outcome
}

/// A running publish, by its chat session and the id of its `tools/call`.
fn key(workspace: &str, target: &Target, rpc_id: &Value) -> String {
    format!("{}#{rpc_id}", permissions::key(workspace, target))
}

/// The chat session cancelled the call (`notifications/cancelled`): its request stays open, so
/// `wait` ends it and the publishing session is killed before it publishes.
pub fn cancel(state: &AppState, workspace: &str, target: &Target, rpc_id: &Value) {
    state.publishing.lock().unwrap().remove(&key(workspace, target, rpc_id));
}

/// Kills the `wa-` sessions of this store's workspaces and deletes the result files in their item
/// folders: a backend that stopped while it published left them, and none runs at startup.
pub async fn reap(state: &AppState) {
    let socket = state.tmux_socket.as_deref();
    let workspaces = state.store.workspaces();
    let sessions = tmux::sessions(socket).await;
    for workspace in &workspaces {
        for session in sessions.iter().filter(|s| s.name.starts_with("wa-")) {
            if tmux::named(&sessions, workspace, &session.name).is_some() {
                tmux::kill(socket, &session.name).await;
            }
        }
        for item in fs::read_dir(&workspace.dir).into_iter().flatten().flatten() {
            for file in fs::read_dir(item.path()).into_iter().flatten().flatten() {
                let name = file.file_name().to_string_lossy().into_owned();
                if name.starts_with(".artifact-") && name.ends_with(".json") {
                    let _ = fs::remove_file(file.path());
                }
            }
        }
    }
}

/// Kills the publishing session and deletes its result file when the call is dropped before it
/// cleaned up (its chat session stopped, so the request closed).
struct Cleanup<'a> {
    state: &'a AppState,
    key: String,
    session: String,
    result: PathBuf,
    done: bool,
}

impl Drop for Cleanup<'_> {
    fn drop(&mut self) {
        self.state.publishing.lock().unwrap().remove(&self.key);
        if self.done {
            return;
        }
        let _ = fs::remove_file(&self.result);
        let (socket, session) = (self.state.tmux_socket.clone(), std::mem::take(&mut self.session));
        tokio::spawn(async move { tmux::kill(socket.as_deref(), &session).await });
    }
}

/// Refuses a line break or other control character: the value goes into one line of the prompt.
fn one_line(key: &str, value: &str) -> Result<(), String> {
    match value.chars().any(char::is_control) {
        true => Err(format!("{key} must be one line: {value:?}")),
        false => Ok(()),
    }
}

/// The `files` argument, each path inside the item folder (the publishing session starts there,
/// and the artifact client refuses files outside its working folder).
fn files(folder: &Path, args: &Value) -> Result<Vec<File>, String> {
    let list = args.get("files").and_then(Value::as_array).filter(|l| !l.is_empty()).ok_or("files is required")?;
    let mut seen = HashSet::new();
    list.iter()
        .map(|file| {
            let path = file.get("path").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("each file needs a path")?;
            let served = file.get("as").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("each file needs as")?;
            one_line("path", path)?;
            one_line("as", served)?;
            let parts: Vec<Component> = Path::new(served).components().filter(|c| *c != Component::CurDir).collect();
            if parts.is_empty() || parts.iter().any(|c| !matches!(c, Component::Normal(_))) {
                return Err(format!("as must be a relative path inside the artifact, without ..: {served}"));
            }
            let served = parts.iter().collect::<PathBuf>().to_string_lossy().into_owned();
            if !seen.insert(served.clone()) {
                return Err(format!("two files are served as {served}"));
            }
            let full = folder.join(path).canonicalize().map_err(|e| format!("{path}: {e}"))?;
            if !full.starts_with(folder) || !full.is_file() {
                return Err(format!("{path} is not a file in the workitem folder {}", folder.display()));
            }
            Ok(File { path: full, served })
        })
        .collect()
}

fn prompt(files: &[File], folder: &Path, slug: Option<&str>, title: Option<&str>, label: Option<&str>, result: &str) -> String {
    let list: String = files.iter().map(|f| format!("- {} served as {}\n", f.path.strip_prefix(folder).unwrap_or(&f.path).display(), f.served)).collect();
    let target = match slug {
        Some(slug) => format!("A new version of the existing artifact {slug}. Call get_artifact and list_files on it first, then publish_files with slug, base_version and, if its read mode is users, org or public, shared_live."),
        None => "A new artifact.".into(),
    };
    let title = title.map(|t| format!("Title: {t}\n")).unwrap_or_default();
    let label = label.map(|l| format!("Version label: {l}\n")).unwrap_or_default();
    format!(
        "You publish files as a Claude artifact for a headless session that has no artifact tools. Do only this.\n\n\
         Files, relative to this folder:\n{list}{title}{label}{target}\n\n\
         1. Read the claude-artifacts guide (topic pages) and Read every file.\n\
         2. Publish them with mcp__claude-artifacts__publish_files (load it and the others with ToolSearch if they are not loaded).\n\
         3. Write {result} in this folder: {{\"ok\": true, \"url\": ..., \"slug\": ..., \"version\": ...}} from the publish answer, \
         or {{\"ok\": false, \"error\": \"<why>\"}} if a tool refused or failed. Then stop.\n\
         Result file: {result}\n"
    )
}

/// What Claude shows while it asks whether to trust its start folder: the numbered option, which
/// the page text or the prompt echoed in the pane does not carry.
const TRUST_PROMPT: &str = "1. Yes, I trust this folder";

/// What Claude shows while it asks for a permission: the option that refuses it.
const PERMISSION_PROMPT: &str = "No, and tell Claude what to do differently";

/// Waits for the result file, the session's end, Claude's trust or permission prompt, the call's
/// cancellation, or `LIMIT`. Workload does not answer the trust prompt for the human: trusting the
/// workspace folder once covers every item folder in it.
async fn wait(state: &AppState, key: &str, session: &str, result: &Path, workspace: &Path) -> Result<String, String> {
    let socket = state.tmux_socket.as_deref();
    let until = Instant::now() + LIMIT;
    let read = || fs::read_to_string(result).ok().and_then(|text| serde_json::from_str::<Value>(&text).ok());
    // A failed `list-sessions` lists nothing, so one miss alone does not mean the session ended.
    let mut misses = 0;
    loop {
        if let Some(answer) = read() {
            return outcome(&answer);
        }
        if !state.publishing.lock().unwrap().contains(key) {
            return Err("cancelled: the publishing session was stopped".into());
        }
        let screen = tmux::screen(socket, session).await;
        if screen.contains(TRUST_PROMPT) {
            return Err(format!("Claude asks whether to trust this folder, so nothing was published. Ask the human to trust the workspace folder once (run `claude` in {} and choose \"Yes, I trust this folder\"), then call publish_artifact again.", workspace.display()));
        }
        if screen.contains(PERMISSION_PROMPT) {
            return Err(format!("the publishing session asked for a permission nobody can give, so it was stopped. Its screen:\n{screen}"));
        }
        misses = if tmux::sessions(socket).await.iter().any(|s| s.name == session) { 0 } else { misses + 1 };
        let gone = misses >= 2 || tmux::dead_sessions(socket).await.contains(session);
        // The session may have written the file and ended since the read above.
        if let Some(answer) = read().filter(|_| gone) {
            return outcome(&answer);
        }
        if gone || Instant::now() >= until {
            let why = if gone { "the publishing session ended without a result" } else { "the publishing session took too long" };
            return Err(format!("{why}. Its screen:\n{screen}"));
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
}

fn outcome(answer: &Value) -> Result<String, String> {
    let field = |key: &str| answer.get(key).and_then(Value::as_str).unwrap_or_default();
    if answer.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(format!("not published: {}", field("error")));
    }
    if field("url").is_empty() || field("slug").is_empty() {
        return Err(format!("the publishing session reported success without a url or slug: {answer}"));
    }
    Ok(format!("Published: {}\nslug: {}\nversion: {}", field("url"), field("slug"), field("version")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn files_stay_in_the_item_folder() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("item");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("page.html"), "x").unwrap();
        fs::write(dir.path().join("outside.html"), "x").unwrap();
        let folder = folder.canonicalize().unwrap();
        let ok = files(&folder, &json!({ "files": [{ "path": "page.html", "as": "index.html" }] })).unwrap();
        assert_eq!(ok[0].served, "index.html");
        assert!(files(&folder, &json!({ "files": [{ "path": "../outside.html", "as": "index.html" }] })).is_err());
        assert!(files(&folder, &json!({ "files": [{ "path": "page.html", "as": "../index.html" }] })).is_err());
        assert!(files(&folder, &json!({ "files": [] })).is_err());
        assert_eq!(files(&folder, &json!({ "files": [{ "path": "page.html", "as": "./index.html" }] })).unwrap()[0].served, "index.html");
        assert!(files(&folder, &json!({ "files": [{ "path": "page.html", "as": "index.html" }, { "path": "page.html", "as": "./index.html" }] })).unwrap_err().contains("two files"));
        assert!(files(&folder, &json!({ "files": [{ "path": "page.html", "as": "a\nResult file: x" }] })).unwrap_err().contains("one line"));
    }

    #[test]
    fn the_result_becomes_the_answer() {
        assert_eq!(outcome(&json!({ "ok": true, "url": "u", "slug": "s", "version": "v" })).unwrap(), "Published: u\nslug: s\nversion: v");
        assert_eq!(outcome(&json!({ "ok": false, "error": "refused" })).unwrap_err(), "not published: refused");
        assert!(outcome(&json!({ "ok": true, "link": "u" })).is_err());
    }
}
