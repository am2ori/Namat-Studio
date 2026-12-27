//! Namat Studio (ستوديو نمط) — Tauri v2 native desktop backend.
//!
//! Security model (Phase 5.1 / ADR 0002):
//! - Least-privilege capabilities (`capabilities/default.json`).
//! - All file reads and overwrites are gated by an in-memory allowlist (`AllowedPaths`) populated
//!   exclusively from native OS file dialogs, CLI arguments, or single-instance launches.
//! - Overwrites validate PDF framing (`%PDF-` header and `%%EOF` trailer), write to a sibling
//!   temporary file, sync to disk, verify byte length, and atomically rename over the target.
//!
//! Migration note (v2 -> v3):
//! - The Windows MSI/NSIS installer should remove legacy `UtsPdfStudioHost` startup/file-association
//!   registry entries under `HKCU\Software\Classes\UTS.PDFStudio` while preserving the user's
//!   IndexedDB recent-files store (which remains under `uts_pdf_studio_db` for compatibility).

use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_updater::UpdaterExt;

/// Canonical `.pdf` paths explicitly approved by the user in this session.
struct AllowedPaths(Mutex<HashSet<PathBuf>>);

/// `.pdf` paths passed via CLI or single-instance before the frontend drained them.
struct PendingFiles(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TauriFilePayload {
    name: String,
    full_path: String,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TauriSaveAsPayload {
    status: &'static str,
    name: Option<String>,
    full_path: Option<String>,
}

fn is_pdf_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
}

fn canonical_pdf_path(path: &Path) -> Result<PathBuf, String> {
    if !is_pdf_path(path) {
        return Err("Only .pdf files are permitted".to_string());
    }
    fs::canonicalize(path).map_err(|e| format!("Failed to resolve path: {e}"))
}

fn allow_path(allowed: &AllowedPaths, path: PathBuf) -> Result<PathBuf, String> {
    let canonical = canonical_pdf_path(&path)?;
    let mut guard = allowed
        .0
        .lock()
        .map_err(|_| "Allowlist lock poisoned".to_string())?;
    guard.insert(canonical.clone());
    Ok(canonical)
}

fn read_pdf_payload(canonical: &Path) -> Result<TauriFilePayload, String> {
    let bytes = fs::read(canonical).map_err(|e| format!("Failed to read PDF: {e}"))?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Document.pdf")
        .to_string();
    Ok(TauriFilePayload {
        name,
        full_path: canonical.to_string_lossy().into_owned(),
        bytes,
    })
}

fn validate_pdf_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 16 || !bytes.starts_with(b"%PDF-") {
        return Err("Refusing to write: missing %PDF- header".to_string());
    }
    let tail_start = bytes.len().saturating_sub(1024);
    let tail = &bytes[tail_start..];
    if !tail.windows(5).any(|w| w == b"%%EOF") {
        return Err("Refusing to write: missing %%EOF trailer".to_string());
    }
    Ok(())
}

/// Atomic write: temp file in the same directory -> flush & sync -> size check -> rename.
fn atomic_write_pdf(target: &Path, bytes: &[u8]) -> Result<(), String> {
    validate_pdf_bytes(bytes)?;
    let parent = target
        .parent()
        .ok_or_else(|| "Target path has no parent directory".to_string())?;
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document.pdf");
    let tmp_path = parent.join(format!(".{file_name}.namat-tmp-{}", std::process::id()));

    {
        let mut tmp_file =
            File::create(&tmp_path).map_err(|e| format!("Failed to create temp file: {e}"))?;
        tmp_file
            .write_all(bytes)
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        tmp_file
            .sync_all()
            .map_err(|e| format!("Failed to sync temp file: {e}"))?;
    }

    let written_len = fs::metadata(&tmp_path)
        .map_err(|e| format!("Failed to stat temp file: {e}"))?
        .len();
    if written_len != bytes.len() as u64 {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Write verification failed: expected {} bytes, got {}",
            bytes.len(),
            written_len
        ));
    }

    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Atomic replace failed: {err}"));
    }

    Ok(())
}

fn extract_pdf_args<I, S>(args: I) -> Vec<PathBuf>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .filter_map(|arg| {
            let candidate = PathBuf::from(arg.as_ref());
            if candidate.is_file() && is_pdf_path(&candidate) {
                Some(candidate)
            } else {
                None
            }
        })
        .collect()
}

fn notify_frontend_open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.eval("window.dispatchEvent(new CustomEvent('namat:open-file'))");
    }
}

/// True when this build carries an updater configuration (public key + endpoints under
/// `plugins.updater`). Release builds get it from `scripts/tauri-updater-config.mjs`; ordinary and
/// test builds have none, so the updater stays completely off (no plugin, no network).
fn updater_configured(app: &AppHandle) -> bool {
    app.config().plugins.0.contains_key("updater")
}

/// Keeps the window on the interface embedded in this program file: no service worker, and the ones that versions
/// up to 2.2.2 left behind are removed before their cached (old) interface can run. See `shell-init.js`.
fn embedded_interface_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("namat-embedded-interface")
        .js_init_script(include_str!("shell-init.js").to_string())
        .build()
}

fn notify_update_progress(app: &AppHandle, downloaded: u64, total: Option<u64>) {
    if let Some(window) = app.get_webview_window("main") {
        let total = total.map_or_else(|| "null".to_string(), |t| t.to_string());
        let _ = window.eval(format!(
            "window.dispatchEvent(new CustomEvent('namat:update-progress', {{ detail: {{ downloaded: {downloaded}, total: {total} }} }}))"
        ));
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
    date: Option<String>,
}

#[tauri::command]
fn updater_enabled(app: AppHandle) -> bool {
    updater_configured(&app)
}

/// Asks the update server whether a newer, correctly signed version exists.
#[tauri::command]
async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    if !updater_configured(&app) {
        return Err("Updates are not configured in this build".to_string());
    }
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo {
        version: u.version,
        current_version: u.current_version,
        notes: u.body,
        date: u.date.map(|d| d.to_string()),
    }))
}

/// Downloads the newer version, verifies its signature against the embedded public key, installs
/// it and restarts. Progress is sent to the page as `namat:update-progress` events.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    if !updater_configured(&app) {
        return Err("Updates are not configured in this build".to_string());
    }
    let Some(update) = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
    else {
        return Err("No update is available".to_string());
    };

    let progress_app = app.clone();
    let mut downloaded: u64 = 0;
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                notify_update_progress(&progress_app, downloaded, total);
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;

    // On Windows the installer has already taken over and ended this process; elsewhere restart.
    app.restart()
}

#[tauri::command]
fn open_pdf_files(
    app: AppHandle,
    allowed: State<'_, AllowedPaths>,
) -> Result<Vec<TauriFilePayload>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("PDF Document", &["pdf"])
        .blocking_pick_files();

    let Some(paths) = picked else {
        return Ok(Vec::new());
    };

    let mut out = Vec::new();
    for item in paths {
        if let FilePath::Path(path) = item {
            let canonical = allow_path(&allowed, path)?;
            out.push(read_pdf_payload(&canonical)?);
        }
    }
    Ok(out)
}

#[tauri::command]
fn read_opened_file(
    path: String,
    allowed: State<'_, AllowedPaths>,
) -> Result<TauriFilePayload, String> {
    let canonical = canonical_pdf_path(Path::new(&path))?;
    {
        let guard = allowed
            .0
            .lock()
            .map_err(|_| "Allowlist lock poisoned".to_string())?;
        if !guard.contains(&canonical) {
            return Err("Path is not in the session allowlist".to_string());
        }
    }
    read_pdf_payload(&canonical)
}

#[tauri::command]
fn drain_pending_files(
    pending: State<'_, PendingFiles>,
    allowed: State<'_, AllowedPaths>,
) -> Result<Vec<TauriFilePayload>, String> {
    let paths = {
        let mut guard = pending
            .0
            .lock()
            .map_err(|_| "Pending lock poisoned".to_string())?;
        std::mem::take(&mut *guard)
    };
    let mut out = Vec::new();
    for path in paths {
        if let Ok(canonical) = allow_path(&allowed, path) {
            if let Ok(payload) = read_pdf_payload(&canonical) {
                out.push(payload);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
fn save_pdf_overwrite(
    path: String,
    bytes: Vec<u8>,
    allowed: State<'_, AllowedPaths>,
) -> Result<(), String> {
    let canonical = canonical_pdf_path(Path::new(&path))?;
    {
        let guard = allowed
            .0
            .lock()
            .map_err(|_| "Allowlist lock poisoned".to_string())?;
        if !guard.contains(&canonical) {
            return Err("Refusing to overwrite a path not opened by the user".to_string());
        }
    }
    atomic_write_pdf(&canonical, &bytes)
}

#[tauri::command]
fn save_pdf_as(
    app: AppHandle,
    suggested_name: String,
    bytes: Vec<u8>,
    allowed: State<'_, AllowedPaths>,
) -> Result<TauriSaveAsPayload, String> {
    let default_name = if suggested_name.to_lowercase().ends_with(".pdf") {
        suggested_name
    } else {
        format!("{suggested_name}.pdf")
    };

    let chosen = app
        .dialog()
        .file()
        .add_filter("PDF Document", &["pdf"])
        .set_file_name(&default_name)
        .blocking_save_file();

    let Some(FilePath::Path(mut target)) = chosen else {
        return Ok(TauriSaveAsPayload {
            status: "cancelled",
            name: None,
            full_path: None,
        });
    };

    if !is_pdf_path(&target) {
        target.set_extension("pdf");
    }

    atomic_write_pdf(&target, &bytes)?;
    let canonical = allow_path(&allowed, target)?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Document.pdf")
        .to_string();

    Ok(TauriSaveAsPayload {
        status: "saved",
        name: Some(name),
        full_path: Some(canonical.to_string_lossy().into_owned()),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_pdfs = extract_pdf_args(std::env::args());

    tauri::Builder::default()
        .manage(AllowedPaths(Mutex::new(HashSet::new())))
        .manage(PendingFiles(Mutex::new(initial_pdfs)))
        .plugin(embedded_interface_plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let pdfs = extract_pdf_args(args);
            if !pdfs.is_empty() {
                if let Some(pending) = app.try_state::<PendingFiles>() {
                    if let Ok(mut guard) = pending.0.lock() {
                        guard.extend(pdfs);
                    }
                }
            }
            notify_frontend_open(app);
        }))
        .setup(|app| {
            if updater_configured(app.handle()) {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            updater_enabled,
            check_for_update,
            install_update,
            open_pdf_files,
            read_opened_file,
            drain_pending_files,
            save_pdf_overwrite,
            save_pdf_as
        ])
        .run(tauri::generate_context!())
        .expect("error while running Namat Studio");
}
