//! Namat Studio (ستوديو نمط) — Tauri v2 native desktop backend.
//!
//! Security model (Phase 5.1 / ADR 0002):
//! - Least-privilege capabilities (`capabilities/default.json`).
//! - All file reads and overwrites are gated by allowlists that only Rust fills, from what the user chose: native
//!   dialogs, a double-click, a dropped file (`files.rs`).
//! - Overwrites validate PDF framing (`%PDF-` header and `%%EOF` trailer), write to a sibling
//!   temporary file, sync to disk, verify byte length, and atomically rename over the target.
//! - The window never leaves the embedded interface (`links.rs`).
//!
//! Migration note (v2 -> v3):
//! - The Windows MSI/NSIS installer should remove legacy `UtsPdfStudioHost` startup/file-association
//!   registry entries under `HKCU\Software\Classes\UTS.PDFStudio` while preserving the user's
//!   IndexedDB recent-files store (which remains under `uts_pdf_studio_db` for compatibility).

mod closing;
mod editing;
mod files;
mod links;
mod printing;
mod updates;

use std::path::{Path, PathBuf};
use tauri::{AppHandle, DragDropEvent, Manager, WindowEvent};
use tauri_plugin_window_state::StateFlags;

/// Sends an event to the page. `detail` is JavaScript written by this program, never text from outside.
fn tell_page(app: &AppHandle, event: &str, detail: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval(format!(
            "window.dispatchEvent(new CustomEvent('{event}', {{ detail: {detail} }}))"
        ));
    }
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Files that arrived from outside: the page picks them up with `drain_pending_files`.
fn open_from_outside(app: &AppHandle, pdfs: Vec<PathBuf>) {
    app.state::<files::PendingFiles>().add(pdfs);
    show_window(app);
    tell_page(app, "namat:open-file", "null");
}

/// Files dragged over the window. The system gives their paths only to this side, so the page cannot do it alone.
fn dragged(app: &AppHandle, event: &DragDropEvent) {
    let state = match event {
        DragDropEvent::Enter { paths, .. } => {
            if paths.iter().any(|path| files::is_pdf_path(path)) {
                "over"
            } else {
                "refused"
            }
        }
        DragDropEvent::Drop { paths, .. } => {
            let pdfs: Vec<PathBuf> = paths
                .iter()
                .filter(|path| files::is_pdf_path(path) && path.is_file())
                .cloned()
                .collect();
            if pdfs.is_empty() {
                "nothing"
            } else {
                open_from_outside(app, pdfs);
                "dropped"
            }
        }
        DragDropEvent::Leave => "left",
        _ => return,
    };
    tell_page(app, "namat:drag", &format!("'{state}'"));
}

/// Keeps the window on the interface embedded in this program file: no service worker, and the ones that versions
/// up to 2.2.2 left behind are removed before their cached (old) interface can run. See `shell-init.js`.
fn embedded_interface_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("namat-embedded-interface")
        .js_init_script(include_str!("shell-init.js").to_string())
        .on_navigation(|_, url| links::may_navigate(url))
        .build()
}

/// The menu bar at the top of a Mac. The default one quits without asking about unsaved work, and its Cmd+W closes
/// the window where the app closes a tab.
#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem as Item, Submenu};
    let name = app.package_info().name.clone();
    let quit = MenuItem::with_id(app, "quit", format!("Quit {name}"), true, Some("Cmd+Q"))?;
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                &name,
                true,
                &[
                    &Item::services(app, None)?,
                    &Item::separator(app)?,
                    &Item::hide(app, None)?,
                    &Item::hide_others(app, None)?,
                    &Item::show_all(app, None)?,
                    &Item::separator(app)?,
                    &quit,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &Item::undo(app, None)?,
                    &Item::redo(app, None)?,
                    &Item::separator(app)?,
                    &Item::cut(app, None)?,
                    &Item::copy(app, None)?,
                    &Item::paste(app, None)?,
                    &Item::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &Item::minimize(app, None)?,
                    &Item::maximize(app, None)?,
                    &Item::fullscreen(app, None)?,
                ],
            )?,
        ],
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_pdfs = files::pdf_arguments(std::env::args(), None);

    let builder = tauri::Builder::default()
        .manage(files::AllowedPaths::default())
        .manage(files::KnownFiles::default())
        .manage(files::PendingFiles::new(initial_pdfs))
        .manage(closing::CloseGuard::default())
        .plugin(embedded_interface_plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Closed in full screen, the next start would have no title bar and no way to see why.
                .with_state_flags(StateFlags::all() & !StateFlags::FULLSCREEN)
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_from_outside(app, files::pdf_arguments(args, Some(Path::new(&cwd))));
        }))
        .setup(|app| {
            files::load_known_files(app.handle());
            if updates::configured(app.handle()) {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                closing::close_requested(window.app_handle(), api)
            }
            WindowEvent::DragDrop(event) => dragged(window.app_handle(), event),
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            updates::updater_enabled,
            updates::check_for_update,
            updates::install_update,
            files::open_pdf_files,
            files::read_opened_file,
            files::drain_pending_files,
            files::reopen_known_file,
            files::forget_known_files,
            files::save_pdf_overwrite,
            files::save_file_as,
            closing::set_unsaved_changes,
            closing::close_question_shown,
            closing::close_window,
            editing::edit_text,
            links::open_external,
            printing::print_pdf,
            printing::print_pictures,
            printing::print_window
        ]);

    #[cfg(target_os = "macos")]
    let builder = builder.menu(mac_menu).on_menu_event(|app, event| {
        if event.id() == "quit" {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
        }
    });

    builder
        .build(tauri::generate_context!())
        .expect("error while starting Namat Studio")
        .run(|_app, _event| {
            // A Mac hands over double-clicked files this way, not as arguments.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let pdfs = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter(|path| files::is_pdf_path(path))
                    .collect();
                open_from_outside(_app, pdfs);
            }
        });
}
