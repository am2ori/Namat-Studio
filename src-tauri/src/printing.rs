//! Printing the document, not the app's window.
//!
//! macOS draws the PDF itself (`print_pdf`). Elsewhere the page lays the pages out for paper and hides the rest of the
//! interface, and `print_window` opens the print dialog of the web view for that.

use tauri::ipc::Request;
use tauri::WebviewWindow;

/// Prints the PDF with the system's own print dialog. `false` where the system cannot: the page then lays out the pages.
#[tauri::command(async)]
pub fn print_pdf(request: Request<'_>, window: WebviewWindow) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
            return Err("Expected raw bytes".to_string());
        };
        let bytes = bytes.clone();
        let (tell, wait) = std::sync::mpsc::channel();
        window
            .with_webview(move |webview| {
                let _ = tell.send(macos::print(webview.ns_window(), &bytes));
            })
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|e| e.to_string())?.map(|()| true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (request, window);
        Ok(false)
    }
}

/// Opens the print dialog for what the page shows on paper, and returns when it is closed again.
#[tauri::command(async)]
pub fn print_window(window: WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use webkit2gtk::PrintOperationExt;
        let (tell, wait) = std::sync::mpsc::channel();
        window
            .with_webview(move |webview| {
                use gtk::prelude::*;
                let view = webview.inner();
                let operation = webkit2gtk::PrintOperation::new(&view);
                // The pages bring their own margins: paper of their size, without another border around it.
                let setup = gtk::PageSetup::new();
                for set in [
                    gtk::PageSetup::set_top_margin,
                    gtk::PageSetup::set_bottom_margin,
                    gtk::PageSetup::set_left_margin,
                    gtk::PageSetup::set_right_margin,
                ] {
                    set(&setup, 0.0, gtk::Unit::Mm);
                }
                operation.set_page_setup(&setup);
                let done = tell.clone();
                operation.connect_finished(move |_| {
                    let _ = done.send(());
                });
                let parent = view
                    .toplevel()
                    .and_then(|w| w.downcast::<gtk::Window>().ok());
                if operation.run_dialog(parent.as_ref())
                    != webkit2gtk::PrintOperationResponse::Print
                {
                    let _ = tell.send(());
                }
            })
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "linux"))]
    window.print().map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::{rc::Retained, AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSPrintInfo, NSWindow};
    use objc2_foundation::NSData;
    use objc2_pdf_kit::{PDFDocument, PDFPrintScalingMode};

    pub fn print(window: *mut std::ffi::c_void, bytes: &[u8]) -> Result<(), String> {
        let mtm = MainThreadMarker::new().ok_or("Not on the main thread")?;
        // SAFETY: tauri hands over the live NSWindow of this web view, on the main thread.
        let window: Retained<NSWindow> =
            unsafe { Retained::retain(window.cast()) }.ok_or("The window is gone")?;
        let data = NSData::with_bytes(bytes);
        let document = unsafe { PDFDocument::initWithData(PDFDocument::alloc(), &data) }
            .ok_or("Not a readable PDF")?;
        let info = NSPrintInfo::sharedPrintInfo();
        let operation = unsafe {
            document.printOperationForPrintInfo_scalingMode_autoRotate(
                Some(&info),
                PDFPrintScalingMode::PageScaleDownToFit,
                true,
                mtm,
            )
        }
        .ok_or("macOS cannot print this PDF")?;
        unsafe {
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                &window,
                None,
                None,
                std::ptr::null_mut(),
            );
        }
        Ok(())
    }
}
