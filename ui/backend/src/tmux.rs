use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};

use tokio::process::Command;

use crate::config::Workspace;

pub struct Session {
    pub name: String,
    /// The folder of the workspace the session belongs to: its `@workitem_workspace` option,
    /// empty for sessions the UI did not start.
    pub workspace: PathBuf,
    /// The agent waits for input: `workitem-notify` set `@workitem_waiting` (create sessions only).
    pub waiting: bool,
    /// The session id of the Claude item run it holds: its `@workitem_run` option, else empty.
    pub run: String,
    /// The conversation id of the chat session it holds: its `@workitem_chat` option, else empty
    /// (decision 106).
    pub chat: String,
}

/// Session option `launch::start` sets to the workspace folder.
pub const WORKSPACE_OPTION: &str = "@workitem_workspace";

/// Session option `workitem-notify` sets while a create session waits for input.
const WAITING_OPTION: &str = "@workitem_waiting";

/// Session option `launch::spawn` sets to the session id of a Claude item run.
pub const RUN_OPTION: &str = "@workitem_run";

/// Session option `launch::start` sets to the conversation id of a chat session (decision 106).
pub const CHAT_OPTION: &str = "@workitem_chat";

pub fn command(socket: Option<&str>) -> Command {
    let mut command = Command::new("tmux");
    if let Some(socket) = socket {
        command.args(["-L", socket]);
    }
    command
}

/// All tmux sessions; empty when no server is running.
pub async fn sessions(socket: Option<&str>) -> Vec<Session> {
    let output = command(socket)
        .args(["list-sessions", "-F", &format!("#{{session_name}}\t#{{{WORKSPACE_OPTION}}}\t#{{{WAITING_OPTION}}}\t#{{{RUN_OPTION}}}\t#{{{CHAT_OPTION}}}")])
        .output()
        .await;
    let Ok(output) = output else {
        return vec![];
    };
    if !output.status.success() {
        return vec![];
    }
    String::from_utf8_lossy(&output.stdout).lines().map(parse_session).collect()
}

/// One `list-sessions` line: name, workspace, waiting, run and chat options (the options may be empty).
fn parse_session(line: &str) -> Session {
    let mut fields = line.splitn(5, '\t');
    let name = fields.next().unwrap_or_default().to_string();
    let workspace = fields.next().unwrap_or_default().into();
    let waiting = !fields.next().unwrap_or_default().is_empty();
    let run = fields.next().unwrap_or_default().to_string();
    let chat = fields.next().unwrap_or_default().to_string();
    Session { name, workspace, waiting, run, chat }
}

fn same_dir(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

/// The `wi-<dir>` session of this workspace's workitem. A same-named session of another
/// workspace is not a match.
pub fn session_for<'a>(sessions: &'a [Session], workspace: &Workspace, dir: &str) -> Option<&'a Session> {
    named(sessions, workspace, &format!("wi-{dir}"))
}

/// A session of this workspace by exact name.
pub fn named<'a>(sessions: &'a [Session], workspace: &Workspace, name: &str) -> Option<&'a Session> {
    sessions.iter().find(|s| s.name == name && !s.workspace.as_os_str().is_empty() && same_dir(&s.workspace, &workspace.dir))
}

/// Sessions the UI starts that are not tied to one workitem: `wi-new-<id>`.
pub fn is_agent_session(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("wi-new-") else {
        return false;
    };
    !rest.is_empty() && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// A `wi-new-*` session that fixes a board's problems rather than creating workitems.
pub fn is_fix_session(name: &str) -> bool {
    name.starts_with("wi-new-fix-") && is_agent_session(name)
}

/// Names of sessions whose pane has exited (`remain-on-exit` keeps them around).
pub async fn dead_sessions(socket: Option<&str>) -> HashSet<String> {
    let output = command(socket)
        .args(["list-panes", "-a", "-F", "#{session_name}\t#{pane_dead}"])
        .output()
        .await;
    let Ok(output) = output else {
        return HashSet::new();
    };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .filter(|(_, dead)| *dead == "1")
        .map(|(name, _)| name.to_string())
        .collect()
}

/// The PID of the session's pane process. tmux makes it a process group leader, so it is also
/// the group of everything the pane runs.
pub async fn pane_pid(socket: Option<&str>, name: &str) -> Option<String> {
    let output = command(socket).args(["display-message", "-p", "-t", &format!("={name}:"), "#{pane_pid}"]).output().await.ok()?;
    let pid = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (output.status.success() && pid.parse::<u32>().is_ok()).then_some(pid)
}

/// Waits until no process of process group `group` is left, or `limit` has passed.
pub async fn wait_exited(group: &str, limit: std::time::Duration) {
    let until = tokio::time::Instant::now() + limit;
    while tokio::time::Instant::now() < until {
        let alive = Command::new("pgrep").args(["-g", group]).output().await.is_ok_and(|o| o.status.success());
        if !alive {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

/// The last lines the session's pane shows, blank lines dropped; empty when it cannot be read.
pub async fn screen(socket: Option<&str>, name: &str) -> String {
    let output = command(socket).args(["capture-pane", "-p", "-t", &format!("={name}:")]).output().await;
    let text = output.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    let lines: Vec<&str> = text.lines().map(str::trim_end).filter(|l| !l.is_empty()).collect();
    lines[lines.len().saturating_sub(20)..].join("\n")
}

pub async fn kill(socket: Option<&str>, name: &str) {
    let _ = command(socket).args(["kill-session", "-t", &format!("={name}")]).output().await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_session_line_carries_workspace_and_waiting() {
        let s = parse_session("wi-new-1\t/w/app\t1");
        assert_eq!((s.name.as_str(), s.workspace.as_path(), s.waiting), ("wi-new-1", Path::new("/w/app"), true));
        let s = parse_session("wi-new-2\t/w/app\t");
        assert!(!s.waiting);
        let s = parse_session("wi-x\t/w/app\t\tabc");
        assert_eq!((s.waiting, s.run.as_str()), (false, "abc"));
        let s = parse_session("wi-y\t/w/app\t\t\tc-1");
        assert_eq!((s.run.as_str(), s.chat.as_str()), ("", "c-1"));
        let s = parse_session("other");
        assert_eq!((s.name.as_str(), s.workspace.as_os_str().is_empty(), s.waiting), ("other", true, false));
    }
}
