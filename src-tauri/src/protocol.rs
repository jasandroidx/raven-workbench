//! The `ravenpack://` protocol: the only path from the webview to pack bytes.
//!
//! One handler serves every icon, atlas page, CSV and manifest under the chosen pack
//! root. It asks `pack_path::resolve` for a safe path first and never falls back to a
//! looser rule when that fails.

use std::borrow::Cow;
use std::path::Path;

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};

use crate::pack_path;
use crate::AppState;

/// The smoke page reads manifests and CSVs with `fetch`, from the dev server's origin.
const ALLOW_ORIGIN: &str = "*";

pub fn serve(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let method = request.method().as_str();
    if method != "GET" && method != "HEAD" {
        return text(405, "only GET and HEAD are served");
    }

    let root = match app.state::<AppState>().pack_root() {
        Some(root) => root,
        None => return text(503, "no pack folder has been chosen"),
    };

    let trimmed = request.uri().path().trim_start_matches('/');
    if trimmed.is_empty() {
        return text(400, "empty ref");
    }

    let decoded = match percent_encoding::percent_decode_str(trimmed).decode_utf8() {
        Ok(value) => value.into_owned(),
        Err(_) => return text(400, "ref is not utf-8"),
    };

    let path = match pack_path::resolve(&root, &decoded) {
        Ok(path) => path,
        Err(error) => {
            eprintln!("[ravenpack] refused {decoded:?}: {}", error.label());
            return text(error.status(), error.label());
        }
    };

    let bytes = match std::fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return text(404, "not found")
        }
        Err(error) => {
            eprintln!("[ravenpack] unreadable {}: {error}", path.display());
            return text(500, "unreadable");
        }
    };

    let length = bytes.len();
    let body = if method == "HEAD" { Vec::new() } else { bytes };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime_for(&path))
        .header(header::CONTENT_LENGTH, length.to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, ALLOW_ORIGIN)
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(Cow::Owned(body))
        .unwrap_or_else(|_| text(500, "response could not be built"))
}

fn text(status: u16, message: &str) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, ALLOW_ORIGIN)
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(Cow::Owned(message.as_bytes().to_vec()))
        .unwrap_or_else(|_| Response::new(Cow::Borrowed(b"error" as &'static [u8])))
}

fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("json") => "application/json",
        Some("csv") => "text/csv; charset=utf-8",
        Some("txt") | Some("md") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}
