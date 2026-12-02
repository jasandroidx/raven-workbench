//! The remembered reference folder.
//!
//! The desktop app must open on the folder you chose last time without asking again, so
//! the path lives in the app-config directory as JSON, written through a temp file and
//! renamed into place: a killed process leaves the old file, never a truncated one.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Debug, Default, Serialize, Deserialize)]
struct Settings {
    #[serde(default, rename = "packRoot")]
    pack_root: Option<String>,
}

pub fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("settings.json"))
}

pub fn load_pack_root(app: &AppHandle) -> Option<PathBuf> {
    let path = settings_path(app)?;
    let text = fs::read_to_string(path).ok()?;
    let settings: Settings = serde_json::from_str(&text).ok()?;
    settings
        .pack_root
        .filter(|root| !root.trim().is_empty())
        .map(PathBuf::from)
}

pub fn save_pack_root(app: &AppHandle, root: &Path) -> Result<(), String> {
    let path = settings_path(app).ok_or_else(|| "no config directory is available".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("config dir: {error}"))?;
    }
    let settings = Settings {
        pack_root: Some(root.display().to_string()),
    };
    let text = serde_json::to_string_pretty(&settings)
        .map_err(|error| format!("settings encode: {error}"))?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, text).map_err(|error| format!("settings write: {error}"))?;
    fs::rename(&temp, &path).map_err(|error| format!("settings rename: {error}"))?;
    Ok(())
}
