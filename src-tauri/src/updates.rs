//! In-app updates. The signature is checked here, against the public key baked into the build, never in the page.

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
    date: Option<String>,
}

/// True when this build carries an updater configuration (public key + endpoints under
/// `plugins.updater`). Release builds get it from `scripts/tauri-updater-config.mjs`; ordinary and
/// test builds have none, so the updater stays completely off (no plugin, no network).
pub fn configured(app: &AppHandle) -> bool {
    app.config().plugins.0.contains_key("updater")
}

fn notify_progress(app: &AppHandle, downloaded: u64, total: Option<u64>) {
    let total = total.map_or_else(|| "null".to_string(), |t| t.to_string());
    crate::tell_page(
        app,
        "namat:update-progress",
        &format!("{{ downloaded: {downloaded}, total: {total} }}"),
    );
}

#[tauri::command]
pub fn updater_enabled(app: AppHandle) -> bool {
    configured(&app)
}

/// Asks the update server whether a newer, correctly signed version exists.
#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    if !configured(&app) {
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
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if !configured(&app) {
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
                notify_progress(&progress_app, downloaded, total);
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;

    // On Windows the installer has already taken over and ended this process; elsewhere restart.
    app.restart()
}
