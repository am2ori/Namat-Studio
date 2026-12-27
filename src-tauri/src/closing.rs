//! The window never closes over unsaved work without asking.
//!
//! The page says whether it holds unsaved changes. When the user then closes the window (X, Alt+F4, Cmd+Q, the taskbar)
//! the page asks what to do, and calls `close_window` when the answer is to close.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, CloseRequestApi, Manager, State};

#[derive(Default)]
pub struct CloseGuard {
    unsaved: AtomicBool,
    /// The page was asked and has not reacted yet.
    waiting: AtomicBool,
}

impl CloseGuard {
    /// Whether the window has to stay open. A page that did not react to the last request is stuck: then the user must
    /// still be able to close the window.
    fn holds(&self) -> bool {
        self.unsaved.load(Ordering::SeqCst) && !self.waiting.swap(true, Ordering::SeqCst)
    }
}

pub fn close_requested(app: &AppHandle, api: &CloseRequestApi) {
    if app.state::<CloseGuard>().holds() {
        api.prevent_close();
        crate::show_window(app);
        crate::tell_page(app, "namat:close-requested", "null");
    }
}

#[tauri::command]
pub fn set_unsaved_changes(unsaved: bool, guard: State<'_, CloseGuard>) {
    guard.unsaved.store(unsaved, Ordering::SeqCst);
    guard.waiting.store(false, Ordering::SeqCst);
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
