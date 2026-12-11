//! Images pasted into the chat, New workitem and plan inputs (decision 119): saved as files in the
//! workspace, so every kind of session can read them by path.

use axum::{
    body::Bytes,
    extract::{Path as UrlPath, State},
    http::{header, HeaderMap, StatusCode},
    Json,
};
use serde_json::{json, Value};

use crate::{api::ApiError, plans::uuid, Shared};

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
    let folder = workspace.dir.join("attachments");
    let internal = |e: std::io::Error| ApiError(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    tokio::fs::create_dir_all(&folder).await.map_err(internal)?;
    let path = folder.join(format!("{}.{ext}", uuid()));
    tokio::fs::write(&path, &body).await.map_err(internal)?;
    Ok(Json(json!({ "path": path })))
}

#[cfg(test)]
mod tests {
    use super::extension;

    #[test]
    fn only_images_have_an_extension() {
        assert_eq!(extension("image/png"), Some("png"));
        assert_eq!(extension("IMAGE/JPEG; charset=x"), Some("jpg"));
        assert_eq!(extension("image/svg+xml"), None);
        assert_eq!(extension("text/plain"), None);
        assert_eq!(extension(""), None);
    }
}
