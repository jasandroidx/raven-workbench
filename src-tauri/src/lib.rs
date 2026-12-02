//! The Tauri shell: one window around the existing React app, one `ravenpack://` protocol,
//! one remembered reference folder.
//!
//! The catalog stays in the webview's worker. Nothing here parses records or owns art; the
//! shell only hands the UI bytes and a validated root.

mod pack_path;
mod protocol;
mod settings;
mod validate;

use std::path::PathBuf;
use std::sync::RwLock;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

pub struct AppState {
    pack_root: RwLock<Option<PathBuf>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            pack_root: RwLock::new(None),
        }
    }
}

impl AppState {
    pub fn pack_root(&self) -> Option<PathBuf> {
        self.pack_root.read().ok().and_then(|guard| guard.clone())
    }

    fn set_pack_root(&self, root: Option<PathBuf>) {
        if let Ok(mut guard) = self.pack_root.write() {
            *guard = root;
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PackStatus {
    root: Option<String>,
    validation: Option<validate::PackValidation>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PackFileBytes {
    name: String,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileStat {
    exists: bool,
    size: u64,
    mtime_ms: Option<u64>,
}

#[tauri::command]
fn pack_status(app: AppHandle) -> PackStatus {
    match app.state::<AppState>().pack_root() {
        Some(root) => PackStatus {
            validation: Some(validate::validate(&root)),
            root: Some(root.display().to_string()),
        },
        None => PackStatus {
            root: None,
            validation: None,
        },
    }
}

/// Open the native folder picker. A folder that does not validate is returned with its
/// problems and is *not* remembered: `ravenpack://` must never serve an unchecked folder.
#[tauri::command]
async fn choose_pack_folder(app: AppHandle) -> Result<validate::PackValidation, String> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Err("no folder was chosen".to_string());
    };
    let root = picked
        .into_path()
        .map_err(|error| format!("folder path: {error}"))?;
    let validation = validate::validate(&root);
    if validation.ok {
        settings::save_pack_root(&app, &root)?;
        app.state::<AppState>().set_pack_root(Some(root));
    }
    Ok(validation)
}

#[tauri::command]
fn validate_pack_folder(path: String) -> validate::PackValidation {
    validate::validate(&PathBuf::from(path))
}

/// The pack's CSV roles as `{name, bytes}` for the unchanged worker import. `name` is the
/// pack-relative path so the import summary can say where a role came from.
#[tauri::command]
fn load_pack_files(app: AppHandle) -> Result<Vec<PackFileBytes>, String> {
    let root = app
        .state::<AppState>()
        .pack_root()
        .ok_or_else(|| "no pack folder has been chosen".to_string())?;
    let validation = validate::validate(&root);
    if !validation.ok {
        return Err(validation.problems.join("; "));
    }

    let mut names: Vec<String> = validation.roles.iter().map(|hit| hit.file.clone()).collect();
    if root.join("icons/manifest.csv").is_file() {
        names.push("icons/manifest.csv".to_string());
    }

    let mut out = Vec::with_capacity(names.len());
    for name in names {
        let bytes = std::fs::read(root.join(&name))
            .map_err(|error| format!("{name}: {error}"))?;
        out.push(PackFileBytes { name, bytes });
    }
    Ok(out)
}

#[tauri::command]
fn read_pack_file(app: AppHandle, r#ref: String) -> Result<Vec<u8>, String> {
    let root = app
        .state::<AppState>()
        .pack_root()
        .ok_or_else(|| "no pack folder has been chosen".to_string())?;
    let path = pack_path::resolve(&root, &r#ref).map_err(|error| error.label().to_string())?;
    std::fs::read(path).map_err(|error| error.to_string())
}

#[tauri::command]
fn stat_pack_file(app: AppHandle, r#ref: String) -> Result<FileStat, String> {
    let root = app
        .state::<AppState>()
        .pack_root()
        .ok_or_else(|| "no pack folder has been chosen".to_string())?;
    let path = pack_path::resolve(&root, &r#ref).map_err(|error| error.label().to_string())?;
    let metadata = std::fs::metadata(&path).ok();
    let mtime_ms = metadata
        .as_ref()
        .and_then(|data| data.modified().ok())
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|elapsed| elapsed.as_millis() as u64);
    Ok(FileStat {
        exists: metadata.is_some(),
        size: metadata.map(|data| data.len()).unwrap_or(0),
        mtime_ms,
    })
}

/// The dev smoke page reports what it actually decoded; this is the only way a headless
/// run can prove bytes reached WebKitGTK as an image rather than as a 200 response.
#[tauri::command]
fn smoke_report(report: serde_json::Value) {
    eprintln!("[ravenpack-smoke] {report}");
}

pub fn run() {
    let context = tauri::generate_context!();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .register_uri_scheme_protocol("ravenpack", |ctx, request| {
            protocol::serve(ctx.app_handle(), &request)
        })
        .setup(|app| {
            let state = app.state::<AppState>();
            match settings::load_pack_root(app.handle()) {
                Some(root) => {
                    let validation = validate::validate(&root);
                    if validation.ok {
                        eprintln!("[ravenpack] restored pack root {}", root.display());
                        state.set_pack_root(Some(root));
                    } else {
                        eprintln!(
                            "[ravenpack] stored pack root is no longer valid: {:?}",
                            validation.problems
                        );
                    }
                }
                None => eprintln!("[ravenpack] no pack root stored yet"),
            }

            // A headless run cannot click the folder dialog. The override is validated by
            // the same rules as a chosen folder and never bypasses them.
            if let Ok(path) = std::env::var("RAVENPACK_PACK_ROOT") {
                let root = PathBuf::from(path);
                let validation = validate::validate(&root);
                if validation.ok {
                    eprintln!("[ravenpack] pack root from env: {}", root.display());
                    state.set_pack_root(Some(root));
                } else {
                    eprintln!(
                        "[ravenpack] RAVENPACK_PACK_ROOT does not validate: {:?}",
                        validation.problems
                    );
                }
            }

            #[cfg(debug_assertions)]
            if let Ok(url) = std::env::var("RAVENPACK_SMOKE_URL") {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    // Let the configured window load first; the smoke page then replaces it.
                    std::thread::sleep(std::time::Duration::from_millis(1800));
                    let window_handle = handle.clone();
                    let _ = handle.run_on_main_thread(move || {
                        let parsed: Result<tauri::Url, _> = url.parse();
                        match (parsed, window_handle.get_webview_window("main")) {
                            (Ok(parsed), Some(window)) => match window.navigate(parsed) {
                                Ok(()) => eprintln!("[ravenpack] smoke page loaded: {url}"),
                                Err(error) => {
                                    eprintln!("[ravenpack] smoke navigate failed: {error}")
                                }
                            },
                            (Err(error), _) => {
                                eprintln!("[ravenpack] bad RAVENPACK_SMOKE_URL {url}: {error}")
                            }
                            (_, None) => eprintln!("[ravenpack] no main window to navigate"),
                        }
                    });
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pack_status,
            choose_pack_folder,
            validate_pack_folder,
            load_pack_files,
            read_pack_file,
            stat_pack_file,
            smoke_report
        ])
        .build(context)
        .expect("the Tauri application failed to build")
        .run(|_app, _event| {});
}
