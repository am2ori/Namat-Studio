//! The window never closes over unsaved work without asking.
//!
//! The page says whether it holds unsaved changes. When the user then closes the window (X, Alt+F4, Cmd+Q, the taskbar)
//! the page asks what to do, and calls `close_window` when the answer is to close.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, CloseRequestApi, Manager, State, Window};

/// How long a window takes to get its old size back. On a Mac it slides there.
const LEAVES_FULLSCREEN: Duration =
    Duration::from_millis(if cfg!(target_os = "macos") { 1500 } else { 300 });

#[derive(Default)]
pub struct CloseGuard {
    unsaved: AtomicBool,
    /// The page was asked and has not reacted yet.
    waiting: AtomicBool,
    leaving_fullscreen: AtomicBool,
}

impl CloseGuard {
    /// Whether the window has to stay open. A page that did not react to the last request is stuck: then the user must
    /// still be able to close the window.
    fn holds(&self) -> bool {
        self.unsaved.load(Ordering::SeqCst) && !self.waiting.swap(true, Ordering::SeqCst)
    }
}

pub fn close_requested(window: &Window, api: &CloseRequestApi) {
    let app = window.app_handle();
    let guard = app.state::<CloseGuard>();
    if guard.holds() {
        api.prevent_close();
        crate::show_window(app);
        crate::tell_page(app, "namat:close-requested", "null");
    } else if window.is_fullscreen().unwrap_or(false)
        && !guard.leaving_fullscreen.swap(true, Ordering::SeqCst)
    {
        // The window remembers its last size: closed in full screen, it would start as large as the screen next time.
        api.prevent_close();
        let _ = window.set_fullscreen(false);
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(LEAVES_FULLSCREEN);
            let _ = window.close();
        });
    }
}

#[tauri::command]
pub fn set_unsaved_changes(unsaved: bool, guard: State<'_, CloseGuard>) {
    guard.unsaved.store(unsaved, Ordering::SeqCst);
    guard.waiting.store(false, Ordering::SeqCst);
}

/// On Linux the page asks the window to fill the screen, see `src/services/fullscreen.ts`.
#[tauri::command]
pub fn set_fullscreen(full: bool, window: tauri::WebviewWindow) -> Result<(), String> {
    window.set_fullscreen(full).map_err(|e| e.to_string())
}

/// The page shows the question.
#[tauri::command]
pub fn close_question_shown(guard: State<'_, CloseGuard>) {
    guard.waiting.store(false, Ordering::SeqCst);
}

/// The user answered that the window may close.
#[tauri::command]
pub fn close_window(app: AppHandle, guard: State<'_, CloseGuard>) -> Result<(), String> {
    guard.unsaved.store(false, Ordering::SeqCst);
    match app.get_webview_window("main") {
        Some(window) => window.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn holds_the_window_only_for_unsaved_work_and_a_page_that_reacts() {
        let guard = CloseGuard::default();
        assert!(!guard.holds());
        guard.unsaved.store(true, Ordering::SeqCst);
        assert!(guard.holds());
        assert!(!guard.holds()); // no reaction: let go
        guard.waiting.store(false, Ordering::SeqCst); // the question is on the screen
        assert!(guard.holds());
    }
}
