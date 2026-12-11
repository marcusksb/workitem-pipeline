use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use serde::Serialize;

use crate::config::Workspace;

#[derive(Serialize)]
pub struct Workitem {
    pub workspace: String,
    pub dir: String,
    pub title: String,
    pub kind: String,
    pub stage: String,
    /// Name of the board the item is on; empty when the frontmatter has none.
    pub board: String,
    pub approved: bool,
    pub agent_status: String,
    pub issue: String,
    /// Issue status name, as the workspace's issue-status watcher last saw it, or empty.
    pub issue_status: String,
    /// Issue status category, in Jira's keys (`new`, `indeterminate`, `done`), or empty.
    pub issue_status_category: String,
    pub pr: String,
    /// Directory name of the workitem this one was split from, or empty.
    pub parent: String,
    /// The `wi-new-*` session that wrote this item (decision 75), or empty.
    pub created_by: String,
    /// Directory names of the items that must be merged before this one may enter a stage that
    /// requires it (decision 47).
    pub depends_on: Vec<String>,
    pub created: String,
    /// Open `- [ ]` items under `## Follow-ups`: work left for after the item is done.
    pub follow_ups: Vec<String>,
    /// PR approval, merge and CI status as `pr-status` last read it; `None` before that.
    pub review: Option<crate::review::PrStatus>,
    /// The whole frontmatter, values as written, for the stage actions' `when`.
    #[serde(skip)]
    pub fields: HashMap<String, String>,
}

/// Flat `key: value` frontmatter, as written by `workitem-create` and edited by `workitem-move`.
pub fn frontmatter(text: &str) -> HashMap<String, String> {
    let Some(rest) = text.strip_prefix("---\n") else {
        return HashMap::new();
    };
    let end = rest.find("\n---\n").or_else(|| rest.strip_suffix("\n---").map(str::len));
    let Some(end) = end else {
        return HashMap::new();
    };
    rest[..end]
        .lines()
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.trim().to_string(), value.trim().to_string()))
        .collect()
}

/// `workitem.md` of the workitem `dir` in the workspace folder, whether or not it exists.
pub fn file(workspace: &Path, dir: &str) -> PathBuf {
    workspace.join(dir).join("workitem.md")
}

/// Values are written as YAML strings, so they can arrive wrapped in quotes (an agent quotes
/// `agent_status: "blocked: x"` because of the colon).
fn unquote(value: &str) -> &str {
    ["\"", "'"]
        .iter()
        .find_map(|q| value.strip_prefix(q)?.strip_suffix(q))
        .unwrap_or(value)
}

fn parse(workspace: &Workspace, dir: &str, text: &str) -> Workitem {
    let fields = frontmatter(text);
    let field = |key: &str, default: &str| {
        fields.get(key).map(|v| unquote(v)).filter(|v| !v.is_empty()).unwrap_or(default).to_string()
    };
    Workitem {
        workspace: workspace.name.clone(),
        dir: dir.to_string(),
        title: field("title", dir),
        kind: field("type", "-"),
        stage: field("stage", ""),
        board: field("board", ""),
        approved: field("approved", "false") == "true",
        agent_status: field("agent_status", "ok"),
        issue: field("issue", "none"),
        issue_status: field("issue_status", ""),
        issue_status_category: field("issue_status_category", ""),
        pr: field("pr", ""),
        parent: field("parent", ""),
        created_by: field("created_by", ""),
        depends_on: field("depends_on", "").split(',').map(str::trim).filter(|d| !d.is_empty()).map(String::from).collect(),
        created: field("created", ""),
        follow_ups: follow_ups(text),
        review: crate::review::PrStatus::from_fields(&fields),
        fields,
    }
}

/// Texts of the unticked task list items between `## Follow-ups` and the next `##` heading.
fn follow_ups(text: &str) -> Vec<String> {
    text.lines()
        .skip_while(|line| line.trim_end() != "## Follow-ups")
        .skip(1)
        .take_while(|line| !line.starts_with("## "))
        .filter_map(|line| {
            let line = line.trim_start();
            let rest = ["- [ ]", "* [ ]", "+ [ ]"].iter().find_map(|box_| line.strip_prefix(box_))?;
            Some(rest.trim().to_string())
        })
        .collect()
}

pub fn list(workspace: &Workspace) -> Vec<Workitem> {
    let Ok(entries) = fs::read_dir(&workspace.dir) else {
        return vec![];
    };
    let mut items: Vec<Workitem> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let dir = entry.file_name().to_str()?.to_string();
            let text = fs::read_to_string(entry.path().join("workitem.md")).ok()?;
            Some(parse(workspace, &dir, &text))
        })
        .collect();
    items.sort_by(|a, b| a.dir.cmp(&b.dir));
    items
}

/// Path of `workitem.md` for a plain directory name that exists.
pub fn path(workspace: &Workspace, dir: &str) -> Option<PathBuf> {
    if dir.is_empty() || dir == "." || dir == ".." || dir.contains(['/', '\\', '\0']) {
        return None;
    }
    let path = file(&workspace.dir, dir);
    path.is_file().then_some(path)
}

/// Returns the item and its raw markdown.
pub fn read(workspace: &Workspace, dir: &str) -> Option<(Workitem, String)> {
    let text = fs::read_to_string(path(workspace, dir)?).ok()?;
    Some((parse(workspace, dir, &text), text))
}

fn frontmatter_end(text: &str) -> Option<usize> {
    let rest = text.strip_prefix("---\n")?;
    Some(4 + rest.find("\n---\n")?)
}

/// Replaces the file with `change(text)`; `None` leaves it alone and returns `false`. Agents and the
/// watchers write the same file, so it rereads the file right before replacing it, starts over
/// (calling `change` again on the new text) when someone wrote in between, and replaces it with
/// one rename, so a reader never sees half a file. Same as `workitem_fields.update_file`.
fn replace(path: &Path, mut change: impl FnMut(&str) -> io::Result<Option<String>>) -> io::Result<bool> {
    // The backend writes from several threads, so the pid alone does not make the name unique.
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let tmp = path.with_file_name(format!("{name}.{}.{}.tmp", std::process::id(), WRITES.fetch_add(1, Ordering::Relaxed)));
    for _ in 0..5 {
        let text = fs::read_to_string(path)?;
        let Some(new) = change(&text)? else { return Ok(false) };
        if new == text {
            return Ok(true);
        }
        fs::write(&tmp, &new)?;
        if fs::read_to_string(path)? == text {
            return fs::rename(&tmp, path).map(|()| true);
        }
        fs::remove_file(&tmp)?;
    }
    Err(io::Error::other(format!("{} kept changing; not written", path.display())))
}

fn no_frontmatter() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "workitem.md has no frontmatter")
}

/// Sets frontmatter fields in place, appending missing ones. The body is untouched.
pub fn set_fields(path: &std::path::Path, fields: &[(&str, &str)]) -> io::Result<()> {
    replace(path, |text| with_fields(text, fields).map(Some)).map(|_| ())
}

fn with_fields(text: &str, fields: &[(&str, &str)]) -> io::Result<String> {
    let end = frontmatter_end(text).ok_or_else(no_frontmatter)?;
    let mut lines: Vec<String> = text[4..end].lines().map(String::from).collect();
    for (key, value) in fields {
        let line = format!("{key}: {value}");
        match lines.iter_mut().find(|l| l.split_once(':').is_some_and(|(k, _)| k.trim() == *key)) {
            Some(existing) => *existing = line,
            None => lines.push(line),
        }
    }
    Ok(format!("---\n{}{}", lines.join("\n"), &text[end..]))
}

/// Sets frontmatter field `key` to `value`, but only while its current value (empty when missing)
/// passes `when`, checked in the same write so a concurrent change is never overwritten. Returns
/// `false` when it did not pass.
pub fn set_field_if(path: &std::path::Path, key: &str, value: &str, when: impl Fn(&str) -> bool) -> io::Result<bool> {
    replace(path, |text| {
        let current = frontmatter(text).remove(key).unwrap_or_default();
        if !when(&current) {
            return Ok(None);
        }
        with_fields(text, &[(key, value)]).map(Some)
    })
}

/// Adds `values` missing from the comma-separated frontmatter field `key`, in the same write as the read.
pub fn add_to_list(path: &std::path::Path, key: &str, values: &[String]) -> io::Result<()> {
    replace(path, |text| {
        let current = frontmatter(text).remove(key).unwrap_or_default();
        let mut list = split_list(&current);
        list.extend(values.iter().filter(|v| !list.contains(v)).cloned().collect::<Vec<_>>());
        with_fields(text, &[(key, &list.join(", "))]).map(Some)
    })
    .map(|_| ())
}

/// The entries of a comma-separated frontmatter value.
pub fn split_list(value: &str) -> Vec<String> {
    unquote(value).split(',').map(str::trim).filter(|v| !v.is_empty()).map(String::from).collect()
}

/// Replaces everything after the frontmatter with `body`, but only while it still equals `base`
/// (what the editor started from), so an agent's concurrent edit is never overwritten.
/// Returns `false` when it changed.
pub fn set_body(path: &std::path::Path, base: &str, body: &str) -> io::Result<bool> {
    replace(path, |text| {
        let end = frontmatter_end(text).ok_or_else(no_frontmatter)? + "\n---\n".len();
        Ok((text[end..] == *base).then(|| format!("{}{body}", &text[..end])))
    })
}

/// Replaces (or appends) a `## Rejection` section holding `comment`.
pub fn set_rejection(path: &std::path::Path, comment: &str) -> io::Result<()> {
    replace(path, |text| {
        let mut kept = String::new();
        let mut skipping = false;
        for line in text.split_inclusive('\n') {
            if line.starts_with("## ") {
                skipping = line.trim_end() == "## Rejection";
            }
            if !skipping {
                kept.push_str(line);
            }
        }
        Ok(Some(format!("{}\n\n## Rejection\n\n{}\n", kept.trim_end(), comment.trim())))
    })
    .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace(dir: &std::path::Path) -> Workspace {
        Workspace { name: "app".into(), dir: dir.to_path_buf(), agent: None, issue_tracker: "jira".into(), session_ui: Default::default(), github_account: None, bkt_context: None, watch: vec![], error: None }
    }

    #[test]
    fn follow_ups_are_the_open_tasks_of_their_section() {
        let text = "---\nstage: done\n---\n## Review brief\n- [ ] not a follow-up\n\n## Follow-ups\n\n- [ ] Deploy to prod\n- [x] Tell support\n  * [ ] Nested one\n- plain bullet\n\n## Notes\n- [ ] after the section\n";
        assert_eq!(follow_ups(text), ["Deploy to prod", "Nested one"]);
        assert!(follow_ups("---\n---\n- [ ] no section\n").is_empty());
    }

    #[test]
    fn parses_frontmatter_values_with_colons() {
        let fields = frontmatter("---\ntitle: Fix: login\nstage: analyze\n---\n\n# body\nnot: field\n");
        assert_eq!(fields["title"], "Fix: login");
        assert_eq!(fields["stage"], "analyze");
        assert!(!fields.contains_key("not"));
        assert!(frontmatter("no frontmatter").is_empty());
    }

    #[test]
    fn lists_items_and_defaults_missing_fields() {
        let repo = tempfile::tempdir().unwrap();
        let dir = repo.path().join("SHAPE-1-foo");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("workitem.md"), "---\ntitle: Foo\nstage: analyze\nagent_status: blocked: why\napproved: true\npr: https://github.com/app/pull/9\n---\nbody").unwrap();
        fs::create_dir_all(repo.path().join("SHAPE-2-bar")).unwrap();
        fs::write(repo.path().join("SHAPE-2-bar/workitem.md"), "---\ntitle: Bar\nstage: analyze\nparent: SHAPE-1-foo\ncreated_by: wi-new-7\nboard: web\ndepends_on: SHAPE-1-foo, X-9\n---\nbody").unwrap();
        fs::create_dir_all(repo.path().join("no-file")).unwrap();
        let items = list(&workspace(repo.path()));
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].stage, "analyze");
        assert_eq!(items[0].agent_status, "blocked: why");
        assert!(items[0].approved);
        assert_eq!(items[0].issue, "none");
        assert_eq!(items[0].pr, "https://github.com/app/pull/9");
        assert_eq!(items[1].pr, "");
        assert_eq!(items[1].parent, "SHAPE-1-foo");
        assert_eq!(items[0].parent, "");
        assert_eq!((items[0].created_by.as_str(), items[1].created_by.as_str()), ("", "wi-new-7"));
        assert_eq!((items[0].board.as_str(), items[1].board.as_str()), ("", "web"));
        assert_eq!((items[0].depends_on.len(), &items[1].depends_on[..]), (0, &["SHAPE-1-foo".to_string(), "X-9".to_string()][..]));
    }

    #[test]
    fn unquotes_quoted_values() {
        let repo = tempfile::tempdir().unwrap();
        let dir = repo.path().join("T-1-a");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("workitem.md"), "---\ntitle: 'Fix: login'\nstage: \"analyze\"\nagent_status: \"blocked: x\"\n---\nbody").unwrap();
        let items = list(&workspace(repo.path()));
        assert_eq!(items[0].title, "Fix: login");
        assert_eq!(items[0].stage, "analyze");
        assert_eq!(items[0].agent_status, "blocked: x");
    }

    #[test]
    fn reads_the_jira_status_and_leaves_it_empty_when_missing() {
        let repo = tempfile::tempdir().unwrap();
        let root = repo.path().to_path_buf();
        fs::create_dir_all(root.join("T-1-a")).unwrap();
        fs::write(root.join("T-1-a/workitem.md"), "---\ntitle: A\nissue_status: Waiting for Deployment\nissue_status_category: done\n---\nbody").unwrap();
        fs::create_dir_all(root.join("T-2-b")).unwrap();
        fs::write(root.join("T-2-b/workitem.md"), "---\ntitle: B\n---\nbody").unwrap();
        let items = list(&workspace(repo.path()));
        assert_eq!(items[0].issue_status, "Waiting for Deployment");
        assert_eq!(items[0].issue_status_category, "done");
        assert_eq!(items[1].issue_status, "");
        assert_eq!(items[1].issue_status_category, "");
    }

    #[test]
    fn set_field_if_writes_only_while_the_current_value_passes() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workitem.md");
        fs::write(&file, "---\ntitle: T\nagent_status: ok\n---\nbody\n").unwrap();
        assert!(!set_field_if(&file, "agent_status", "working", |s| s.starts_with("blocked")).unwrap());
        assert_eq!(fs::read_to_string(&file).unwrap(), "---\ntitle: T\nagent_status: ok\n---\nbody\n");
        assert!(set_field_if(&file, "agent_status", "working", |s| s == "ok").unwrap());
        assert_eq!(fs::read_to_string(&file).unwrap(), "---\ntitle: T\nagent_status: working\n---\nbody\n");
    }

    #[test]
    fn set_fields_replaces_and_appends_without_touching_body() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workitem.md");
        fs::write(&file, "---\ntitle: T\nagent_status: blocked: x\n---\n\nagent_status: in body\n").unwrap();
        set_fields(&file, &[("agent_status", "ok"), ("approved_at", "2026-09-28")]).unwrap();
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            "---\ntitle: T\nagent_status: ok\napproved_at: 2026-09-28\n---\n\nagent_status: in body\n"
        );
    }

    #[test]
    fn set_body_keeps_frontmatter_and_refuses_a_stale_base() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workitem.md");
        fs::write(&file, "---\nstage: analyze\n---\n\n# Old\n").unwrap();
        assert!(!set_body(&file, "\n# Something else\n", "\n# New\n").unwrap());
        assert!(set_body(&file, "\n# Old\n", "\n# New\n").unwrap());
        assert_eq!(fs::read_to_string(&file).unwrap(), "---\nstage: analyze\n---\n\n# New\n");
    }

    #[test]
    fn set_rejection_replaces_older_section_and_keeps_others() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workitem.md");
        fs::write(&file, "---\na: 1\n---\n# T\n\n## Rejection\n\nold\n\n## Review brief\n\nkeep\n").unwrap();
        set_rejection(&file, "  new reason ").unwrap();
        let text = fs::read_to_string(&file).unwrap();
        assert!(text.contains("## Review brief\n\nkeep"));
        assert!(text.ends_with("## Rejection\n\nnew reason\n"));
        assert!(!text.contains("old"));
    }

    #[test]
    fn replace_keeps_a_write_that_lands_between_read_and_rename() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workitem.md");
        fs::write(&file, "---\nagent_status: working\n---\nbody\n").unwrap();
        let mut calls = 0;
        let written = replace(&file, |text| {
            calls += 1;
            if calls == 1 {
                fs::write(&file, "---\nagent_status: working\npr_state: open\n---\nbody\n").unwrap();
            }
            Ok(Some(text.replace("working", "ok")))
        })
        .unwrap();
        assert!(written);
        assert_eq!(calls, 2);
        assert_eq!(fs::read_to_string(&file).unwrap(), "---\nagent_status: ok\npr_state: open\n---\nbody\n");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1, "no temp file left");
    }

    #[test]
    fn replace_gives_up_on_a_file_that_keeps_changing_and_skips_on_none() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workitem.md");
        fs::write(&file, "---\n---\n").unwrap();
        let mut n = 0;
        let result = replace(&file, |text| {
            n += 1;
            fs::write(&file, format!("---\nn: {n}\n---\n")).unwrap();
            Ok(Some(format!("{text}x")))
        });
        assert!(result.is_err());
        assert!(!replace(&file, |_| Ok(None)).unwrap());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1, "no temp file left");
    }

    #[test]
    fn read_rejects_path_traversal() {
        let repo = tempfile::tempdir().unwrap();
        let p = workspace(repo.path());
        assert!(read(&p, "../x").is_none());
        assert!(read(&p, "a/b").is_none());
        assert!(read(&p, "..").is_none());
    }
}
