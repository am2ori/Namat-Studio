//! Printing the document, not the app's window.
//!
//! macOS draws the PDF itself. Elsewhere the page makes a picture of every page: Linux puts them on paper here
//! (`print_pictures`), and WebView2 on Windows prints the window, which shows nothing but those pages on paper
//! (`print_window`).

use tauri::ipc::{InvokeBody, Request};
use tauri::WebviewWindow;

/// Prints the PDF with the system's own print dialog and says "done", or says what the page has to do instead.
#[tauri::command(async)]
pub fn print_pdf(request: Request<'_>, window: WebviewWindow) -> Result<&'static str, String> {
    #[cfg(target_os = "macos")]
    {
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err("Expected raw bytes".to_string());
        };
        let bytes = bytes.clone();
        let (tell, wait) = std::sync::mpsc::channel();
        window
            .with_webview(move |webview| {
                let _ = tell.send(macos::print(webview.ns_window(), &bytes));
            })
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|e| e.to_string())?.map(|()| "done")
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (request, window);
        Ok(if cfg!(target_os = "linux") {
            "pictures"
        } else {
            "pages"
        })
    }
}

/// Opens the print dialog of the web view for what the window shows on paper.
#[tauri::command(async)]
pub fn print_window(window: WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

/// Prints one picture on each sheet, and returns when the dialog is closed and everything was sent to the printer.
#[tauri::command(async)]
pub fn print_pictures(request: Request<'_>, window: WebviewWindow) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw bytes".to_string());
    };
    let job = Job::read(bytes).ok_or("Not a list of pictures")?;
    #[cfg(target_os = "linux")]
    {
        let (tell, wait) = std::sync::mpsc::channel();
        let parent = window.clone();
        window
            .run_on_main_thread(move || linux::print(&parent, job, tell))
            .map_err(|e| e.to_string())?;
        wait.recv().map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (job, window);
        Err("Only Linux prints pictures".to_string())
    }
}

/// Pictures of pages, with the size of each page in points.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
struct Job {
    name: String,
    pages: Vec<Page>,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
struct Page {
    width: f64,
    height: f64,
    picture: Vec<u8>,
}

impl Job {
    /// The length of a JSON list (4 bytes), the list, and the pictures one after the other.
    fn read(mut bytes: &[u8]) -> Option<Job> {
        let mut take = |length: usize| {
            let part = bytes.get(..length)?;
            bytes = &bytes[length..];
            Some(part)
        };
        let length = u32::from_be_bytes(take(4)?.try_into().ok()?);
        let list: serde_json::Value = serde_json::from_slice(take(length as usize)?).ok()?;
        let mut pages = Vec::new();
        for page in list["pages"].as_array()? {
            pages.push(Page {
                width: page["width"].as_f64().filter(|w| *w > 0.0)?,
                height: page["height"].as_f64().filter(|h| *h > 0.0)?,
                picture: take(page["length"].as_u64()?.try_into().ok()?)?.to_vec(),
            });
        }
        Some(Job {
            name: list["jobName"].as_str()?.to_string(),
            pages,
        })
        .filter(|job| !job.pages.is_empty())
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use super::{Job, Page};
    use gtk::prelude::*;
    use gtk::{PageOrientation, PageSetup, PaperSize, PrintOperationResult, Unit};
    use std::cell::Cell;
    use std::rc::Rc;
    use std::sync::mpsc::Sender;

    /// The paper that is made for pages of this size, whichever way round they are.
    fn paper_for(page: &Page) -> Option<PaperSize> {
        let (short, long) = (page.width.min(page.height), page.width.max(page.height));
        let near = |a: f64, b: f64| (a - b).abs() < 4.0;
        PaperSize::paper_sizes(false).into_iter().find(|paper| {
            near(paper.width(Unit::Points), short) && near(paper.height(Unit::Points), long)
        })
    }

    /// Draws the page in its own size in the middle of the sheet, or smaller when the sheet is too small.
    fn draw(page: &Page, context: &gtk::PrintContext) -> Option<()> {
        let sheet = context.cairo_context()?;
        let scale = (context.width() / page.width)
            .min(context.height() / page.height)
            .min(1.0);
        let loader = gtk::gdk_pixbuf::PixbufLoader::new();
        loader.write(&page.picture).ok()?;
        loader.close().ok()?;
        let picture = loader.pixbuf()?;
        sheet.translate(
            (context.width() - page.width * scale) / 2.0,
            (context.height() - page.height * scale) / 2.0,
        );
        sheet.scale(
            page.width * scale / f64::from(picture.width()),
            page.height * scale / f64::from(picture.height()),
        );
        sheet.set_source_pixbuf(&picture, 0.0, 0.0);
        sheet.paint().ok()
    }

    pub fn print(window: &tauri::WebviewWindow, job: Job, tell: Sender<Result<(), String>>) {
        let operation = gtk::PrintOperation::new();
        operation.set_job_name(&job.name);
        operation.set_n_pages(i32::try_from(job.pages.len()).unwrap_or(i32::MAX));
        operation.set_unit(Unit::Points);
        // The pages have their own margins.
        operation.set_use_full_page(true);
        operation.set_embed_page_setup(true);
        operation.set_show_progress(true);
        operation.set_allow_async(true); // the app stays alive behind the dialog
        if let Some(paper) = paper_for(&job.pages[0]) {
            let setup = PageSetup::new();
            setup.set_paper_size_and_default_margins(&paper);
            operation.set_default_page_setup(Some(&setup));
        }

        let pages = Rc::new(job.pages);
        let failed = Rc::new(Cell::new(false));
        let turned = Rc::clone(&pages);
        operation.connect_request_page_setup(move |_, _, number, setup| {
            let page = &turned[number as usize];
            setup.set_orientation(if page.width > page.height {
                PageOrientation::Landscape
            } else {
                PageOrientation::Portrait
            });
        });
        let drawing_failed = Rc::clone(&failed);
        operation.connect_draw_page(move |operation, context, number| {
            if draw(&pages[number as usize], context).is_none() {
                drawing_failed.set(true);
                operation.cancel();
            }
        });
        let told = tell.clone();
        operation.connect_done(move |_, result| {
            let _ = told.send(if failed.get() || result == PrintOperationResult::Error {
                Err("The printer did not take the pages".to_string())
            } else {
                Ok(())
            });
        });
        let parent = window.gtk_window().ok();
        if let Err(error) = operation.run(gtk::PrintOperationAction::PrintDialog, parent.as_ref()) {
            let _ = tell.send(Err(error.to_string()));
        }
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    fn message(list: &str, pictures: &[u8]) -> Vec<u8> {
        let mut bytes = (list.len() as u32).to_be_bytes().to_vec();
        bytes.extend_from_slice(list.as_bytes());
        bytes.extend_from_slice(pictures);
        bytes
    }

    #[test]
    fn reads_the_pictures_of_a_job() {
        let list = r#"{"jobName":"تقرير.pdf","pages":[{"width":595,"height":842.5,"length":2},{"width":842,"height":595,"length":1}]}"#;
        let job = Job::read(&message(list, &[1, 2, 3])).unwrap();
        assert_eq!(job.name, "تقرير.pdf");
        assert_eq!(job.pages.len(), 2);
        assert_eq!(job.pages[0].height, 842.5);
        assert_eq!(job.pages[0].picture, [1, 2]);
        assert_eq!(job.pages[1].picture, [3]);
    }

    #[test]
    fn refuses_a_job_that_is_cut_off_or_empty() {
        let list = r#"{"jobName":"a","pages":[{"width":595,"height":842,"length":9}]}"#;
        assert!(Job::read(&message(list, &[1, 2, 3])).is_none());
        assert!(Job::read(&message(r#"{"jobName":"a","pages":[]}"#, &[])).is_none());
        assert!(Job::read(&[0, 0]).is_none());
    }
}
