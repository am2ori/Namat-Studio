//! Links leave the app: they open in the user's browser, and the window always stays on the embedded interface.

use tauri::Url;

fn may_leave(url: &Url) -> bool {
    matches!(url.scheme(), "https" | "http" | "mailto" | "tel")
}

fn is_own_page(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "blob" | "about" => true,
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost")
                || (cfg!(debug_assertions) && url.host_str() == Some("localhost"))
        }
        _ => false,
    }
}

fn open(url: &Url) -> Result<(), String> {
    // An AppImage points the programs it starts to its own old libraries; the browser needs those of the system.
    #[cfg(target_os = "linux")]
    {
        let mut last = "No program to open links with".to_string();
        for mut command in open::commands(url.as_str()) {
            for name in [
                "LD_LIBRARY_PATH",
                "GTK_PATH",
                "GIO_MODULE_DIR",
                "GDK_PIXBUF_MODULE_FILE",
            ] {
                command.env_remove(name);
            }
            command
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());
            match command.spawn() {
                Ok(mut child) => {
                    std::thread::spawn(move || child.wait()); // no zombie process
                    return Ok(());
                }
                Err(error) => last = error.to_string(),
            }
        }
        Err(last)
    }
    #[cfg(not(target_os = "linux"))]
    open::that_detached(url.as_str()).map_err(|e| e.to_string())
}

/// Opens a web page or a mail address in the program the user has for it.
#[tauri::command(async)]
pub fn open_external(url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if !may_leave(&url) || is_own_page(&url) {
        return Err("Only web and mail links can be opened".to_string());
    }
    open(&url)
}

/// Whether the window itself may go to this address. A web address goes to the browser instead.
pub fn may_navigate(url: &Url) -> bool {
    if is_own_page(url) {
        return true;
    }
    if may_leave(url) {
        let _ = open(url);
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn only_harmless_links_leave_the_app() {
        for text in [
            "https://umarali.cc",
            "http://example.com/a?b=c",
            "mailto:a@example.com",
        ] {
            assert!(may_leave(&url(text)), "{text}");
            assert!(!is_own_page(&url(text)), "{text}");
        }
        for text in [
            "file:///C:/Windows/system32/calc.exe",
            "javascript:alert(1)",
            "ms-settings:display",
        ] {
            assert!(!may_leave(&url(text)), "{text}");
            assert!(!is_own_page(&url(text)), "{text}");
        }
    }

    #[test]
    fn the_window_stays_on_the_interface() {
        assert!(is_own_page(&url("tauri://localhost/index.html")));
        assert!(is_own_page(&url("http://tauri.localhost/")));
        assert!(!is_own_page(&url("http://tauri.localhost.example.com/")));
    }
}
