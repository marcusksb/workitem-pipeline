//! Images pasted into the chat, New workitem and plan inputs (decision 119): saved as files in the
//! workspace, so every kind of session can read them by path.

use axum::{
    body::Bytes,
    extract::{Path as UrlPath, State},
    http::{header, HeaderMap, StatusCode},
    Json,
};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

use crate::{api::ApiError, plans::uuid, workitem, Shared};

/// The frontmatter field of a workitem or plan record that lists the images its texts name.
pub const FIELD: &str = "attachments";

/// The workspace folder that holds the images.
fn folder(workspace: &Path) -> PathBuf {
    workspace.join("attachments")
}

/// A name `upload` could have chosen: `<uuid>.<ext>`. Anything else is never deleted.
fn valid(name: &str) -> bool {
    name.split_once('.').is_some_and(|(stem, ext)| {
        !stem.is_empty() && stem.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') && matches!(ext, "png" | "jpg" | "gif" | "webp")
    })
}

/// The names of the workspace's images that `text` refers to by path, in order, each once.
pub fn named(workspace: &Path, text: &str) -> Vec<String> {
    let prefix = format!("{}/", folder(workspace).display());
    let mut names: Vec<String> = vec![];
    for (at, _) in text.match_indices(&prefix) {
        let rest = &text[at + prefix.len()..];
        let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '.').collect();
        let name = name.trim_end_matches('.').to_string();
        if valid(&name) && !names.contains(&name) {
            names.push(name);
        }
    }
    names
}

/// Adds the images `text` names to the `attachments` field of the record at `path`.
pub fn record(path: &Path, workspace: &Path, text: &str) -> std::io::Result<()> {
    let names = named(workspace, text);
    if names.is_empty() {
        return Ok(());
    }
    workitem::add_to_list(path, FIELD, &names)
}

/// Every image some workitem or plan record of the workspace still lists in its field or names
/// in its text: a plan or a split item can pass `Image: <path>` lines into the briefs of the
/// items it creates without listing them.
fn listed(workspace: &Path) -> HashSet<String> {
    let items = fs::read_dir(workspace).into_iter().flatten().flatten().map(|e| e.path().join("workitem.md"));
    let plans = fs::read_dir(workspace.join("plans")).into_iter().flatten().flatten().map(|e| e.path());
    items
        .chain(plans)
        .filter_map(|path| fs::read_to_string(path).ok())
        .flat_map(|text| {
            let mut names = workitem::split_list(workitem::frontmatter(&text).get(FIELD).map_or("", String::as_str));
            names.extend(named(workspace, &text));
            names
        })
        .collect()
}

/// Deletes the images of a record that is gone, except those another record still lists
/// (one New workitem input can become several items). `value` is its `attachments` field.
pub fn release(workspace: &Path, value: &str) {
    let names: Vec<String> = workitem::split_list(value).into_iter().filter(|n| valid(n)).collect();
    if names.is_empty() {
        return;
    }
    let kept = listed(workspace);
    for name in names.iter().filter(|n| !kept.contains(*n)) {
        let _ = fs::remove_file(folder(workspace).join(name));
    }
}

/// The most an image may weigh; the route's body limit is the same.
pub const MAX_BYTES: usize = 20 * 1024 * 1024;

/// The file extension of an image content type, if it is one that is accepted.
fn extension(content_type: &str) -> Option<&'static str> {
    match content_type.split(';').next()?.trim().to_ascii_lowercase().as_str() {
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

/// Saves the request body as `<workspace>/attachments/<uuid>.<ext>` and returns its absolute path.
pub async fn upload(
    State(state): State<Shared>,
    UrlPath(workspace): UrlPath<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    let workspace = state.store.workspace(&workspace).ok_or(ApiError::not_found("workspace"))?;
    let content_type = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let ext = extension(content_type)
        .ok_or_else(|| ApiError(StatusCode::UNSUPPORTED_MEDIA_TYPE, "only png, jpeg, gif and webp images can be attached".into()))?;
    if body.is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "the image is empty".into()));
    }
    let folder = folder(&workspace.dir);
    let internal = |e: std::io::Error| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    tokio::fs::create_dir_all(&folder).await.map_err(internal)?;
    let path = folder.join(format!("{}.{ext}", uuid()));
    tokio::fs::write(&path, &body).await.map_err(internal)?;
    Ok(Json(json!({ "path": path })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn named_finds_only_this_workspaces_images() {
        let text = "see\nImage: /w/attachments/0a-1b.png\nImage: /w/attachments/0a-1b.png\n/w/attachments/c2.jpg.\n/x/attachments/d3.png /w/attachments/../e.png /w/attachments/f4.svg";
        assert_eq!(named(Path::new("/w"), text), ["0a-1b.png", "c2.jpg"]);
    }

    #[test]
    fn release_keeps_images_another_record_lists_or_names() {
        let ws = std::env::temp_dir().join(format!("attachments-{}", uuid()));
        fs::create_dir_all(ws.join("attachments")).unwrap();
        fs::create_dir_all(ws.join("b")).unwrap();
        fs::create_dir_all(ws.join("plans")).unwrap();
        fs::create_dir_all(ws.join("child")).unwrap();
        for name in ["a1.png", "b2.png", "c3.png", "d4.png"] {
            fs::write(ws.join("attachments").join(name), "x").unwrap();
        }
        fs::write(ws.join("b/workitem.md"), "---\nattachments: b2.png\n---\n").unwrap();
        fs::write(ws.join("child/workitem.md"), format!("---\ntitle: t\n---\n\nImage: {}/attachments/d4.png\n", ws.display())).unwrap();
        fs::write(ws.join("plans/ab.md"), "---\nattachments: c3.png\n---\n").unwrap();
        fs::write(ws.join("outside.png"), "x").unwrap();
        release(&ws, "a1.png, b2.png, c3.png, d4.png, ../outside.png");
        assert!(!ws.join("attachments/a1.png").exists());
        assert!(ws.join("attachments/b2.png").exists());
        assert!(ws.join("attachments/c3.png").exists());
        assert!(ws.join("attachments/d4.png").exists());
        assert!(ws.join("outside.png").exists());
        fs::remove_dir_all(&ws).unwrap();
    }

    #[test]
    fn record_adds_each_name_once() {
        let ws = std::env::temp_dir().join(format!("attachments-{}", uuid()));
        fs::create_dir_all(&ws).unwrap();
        let path = ws.join("workitem.md");
        fs::write(&path, "---\ntitle: t\n---\n\nbody\n").unwrap();
        let image = |name: &str| format!("Image: {}/attachments/{name}", ws.display());
        record(&path, &ws, &image("a1.png")).unwrap();
        record(&path, &ws, &format!("{}\n{}", image("a1.png"), image("b2.gif"))).unwrap();
        record(&path, &ws, "no image").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "---\ntitle: t\nattachments: a1.png, b2.gif\n---\n\nbody\n");
        fs::remove_dir_all(&ws).unwrap();
    }

    #[test]
    fn only_images_have_an_extension() {
        assert_eq!(extension("image/png"), Some("png"));
        assert_eq!(extension("IMAGE/JPEG; charset=x"), Some("jpg"));
        assert_eq!(extension("image/svg+xml"), None);
        assert_eq!(extension("text/plain"), None);
        assert_eq!(extension(""), None);
    }
}
