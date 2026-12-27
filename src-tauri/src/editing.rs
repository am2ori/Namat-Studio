//! The keys that edit text, on Linux. WebKitGTK does nothing on Ctrl+C and the like while the keyboard types Arabic
//! letters, and has no undo for a text box, so the page sees the key and asks for the command here.

use tauri::WebviewWindow;

#[tauri::command]
pub fn edit_text(command: String, window: WebviewWindow) -> Result<(), String> {
    if !matches!(
        command.as_str(),
        "Undo" | "Redo" | "SelectAll" | "Copy" | "Cut" | "Paste"
    ) {
        return Err("Not an editing command".to_string());
    }
    #[cfg(target_os = "linux")]
    window
        .with_webview(move |webview| {
            use webkit2gtk::WebViewExt;
            webview.inner().execute_editing_command(&command);
        })
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "linux"))]
    let _ = window;
    Ok(())
}
