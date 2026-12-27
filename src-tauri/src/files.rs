//! Reading and writing files, only where the user pointed the app to.
//!
//! - `AllowedPaths`: files the user chose in this session (open/save dialog, double-click, drag and drop).
//! - `KnownFiles`: the same choices from earlier sessions, kept by this process in its own data folder, so that
//!   "Recent files" can open the file on disk again. The page can only ask for a path that is in there.
//! - Bytes cross to the page as raw bodies, not as JSON: a 60 MB scan would otherwise take minutes.

use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

const KNOWN_FILES: &str = "known-files.json";
const MAX_KNOWN_FILES: usize = 100;

/// Canonical `.pdf` paths explicitly approved by the user in this session.
#[derive(Default)]
pub struct AllowedPaths(Mutex<HashSet<PathBuf>>);

/// `.pdf` paths that arrived from outside (command line, second launch, drag and drop) and wait for the page.
pub struct PendingFiles(Mutex<Vec<PathBuf>>);

/// Approved paths of all sessions, oldest first.
#[derive(Default)]
pub struct KnownFiles(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    name: String,
    full_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAs {
    status: &'static str,
    name: Option<String>,
    full_path: Option<String>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // A panic elsewhere must not lock the user out of saving: the data itself is always complete.
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn is_pdf_path(path: &Path) -> bool {
    has_extension(path, "pdf")
}

fn has_extension(path: &Path, wanted: &str) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case(wanted))
}

fn canonical_pdf_path(path: &Path) -> Result<PathBuf, String> {
    if !is_pdf_path(path) {
        return Err("Only .pdf files are permitted".to_string());
    }
    fs::canonicalize(path).map_err(|e| format!("Failed to resolve path: {e}"))
}

fn info_of(canonical: &Path) -> FileInfo {
    FileInfo {
        name: canonical
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Document.pdf")
            .to_string(),
        full_path: canonical.to_string_lossy().into_owned(),
    }
}

/// Paths of the PDF files in a list of arguments. The first one is the program itself.
pub fn pdf_arguments<I, S>(args: I, folder: Option<&Path>) -> Vec<PathBuf>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .map(|arg| match folder {
            Some(folder) => folder.join(arg.as_ref()), // an absolute argument stays as it is
            None => PathBuf::from(arg.as_ref()),
        })
        .filter(|path| is_pdf_path(path) && path.is_file())
        .collect()
}

impl PendingFiles {
    pub fn new(paths: Vec<PathBuf>) -> Self {
        Self(Mutex::new(paths))
    }

    pub fn add(&self, paths: Vec<PathBuf>) {
        lock(&self.0).extend(paths);
    }
}

fn known_files_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(KNOWN_FILES))
}

/// Reads the approvals of earlier sessions. A missing or damaged file only means that there are none.
pub fn load_known_files(app: &AppHandle) {
    let Some(path) = known_files_path(app) else {
        return;
    };
    let known = fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Vec<PathBuf>>(&bytes).ok())
        .unwrap_or_default();
    *lock(&app.state::<KnownFiles>().0) = known;
}

fn store_known_files(app: &AppHandle, known: &[PathBuf]) {
    let Some(path) = known_files_path(app) else {
        return;
    };
    // Losing this list costs a file dialog, nothing else: never a reason to fail what the user is doing.
    if let (Some(dir), Ok(json)) = (path.parent(), serde_json::to_vec(known)) {
        let _ = fs::create_dir_all(dir);
        let temporary = path.with_extension("tmp");
        if fs::write(&temporary, json).is_ok() {
            let _ = fs::rename(&temporary, &path);
        }
    }
}

/// The newest `MAX_KNOWN_FILES`, each once.
fn remember(known: &mut Vec<PathBuf>, path: PathBuf) {
    known.retain(|other| *other != path);
    known.push(path);
    let extra = known.len().saturating_sub(MAX_KNOWN_FILES);
    known.drain(..extra);
}

fn allow(app: &AppHandle, path: &Path) -> Result<PathBuf, String> {
    let canonical = canonical_pdf_path(path)?;
    lock(&app.state::<AllowedPaths>().0).insert(canonical.clone());
    let known_files = app.state::<KnownFiles>();
    let mut known = lock(&known_files.0);
    remember(&mut known, canonical.clone());
    store_known_files(app, &known);
    Ok(canonical)
}

fn allowed(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    let canonical = canonical_pdf_path(Path::new(path))?;
    if lock(&app.state::<AllowedPaths>().0).contains(&canonical) {
        Ok(canonical)
    } else {
        Err("Path is not in the session allowlist".to_string())
    }
}

fn validate(bytes: &[u8], kind: Kind) -> Result<(), String> {
    match kind {
        Kind::Pdf => {
            if bytes.len() < 16 || !bytes.starts_with(b"%PDF-") {
                return Err("Refusing to write: missing %PDF- header".to_string());
            }
            let tail = &bytes[bytes.len().saturating_sub(1024)..];
            if !tail.windows(5).any(|w| w == b"%%EOF") {
                return Err("Refusing to write: missing %%EOF trailer".to_string());
            }
            Ok(())
        }
        Kind::Png if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") => {
            Err("Refusing to write: not a PNG picture".to_string())
        }
        Kind::Text if std::str::from_utf8(bytes).is_err() => {
            Err("Refusing to write: not a text".to_string())
        }
        _ => Ok(()),
    }
}

/// Atomic write: temp file in the same directory -> flush & sync -> size check -> rename.
fn atomic_write(target: &Path, bytes: &[u8], kind: Kind) -> Result<(), String> {
    validate(bytes, kind)?;
    // Unix lets a file be replaced that may not be written into. Who made it read-only does not expect that.
    if target.exists() {
        fs::OpenOptions::new()
            .write(true)
            .open(target)
            .map_err(|e| format!("The file is write-protected: {e}"))?;
    }
    let parent = target
        .parent()
        .ok_or_else(|| "Target path has no parent directory".to_string())?;
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document");
    let tmp_path = parent.join(format!(".{file_name}.namat-tmp-{}", std::process::id()));
    let result = write_and_replace(&tmp_path, target, bytes);
    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

fn write_and_replace(tmp_path: &Path, target: &Path, bytes: &[u8]) -> Result<(), String> {
    {
        let mut tmp_file =
            File::create(tmp_path).map_err(|e| format!("Failed to create temp file: {e}"))?;
        tmp_file
            .write_all(bytes)
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        tmp_file
            .sync_all()
            .map_err(|e| format!("Failed to sync temp file: {e}"))?;
    }
    let written = fs::metadata(tmp_path)
        .map_err(|e| format!("Failed to stat temp file: {e}"))?
        .len();
    if written != bytes.len() as u64 {
        return Err(format!(
            "Write verification failed: expected {} bytes, got {written}",
            bytes.len()
        ));
    }
    #[cfg(unix)] // the file keeps who may read it
    if let Ok(original) = fs::metadata(target) {
        let _ = fs::set_permissions(tmp_path, original.permissions());
    }
    fs::rename(tmp_path, target).map_err(|e| format!("Atomic replace failed: {e}"))
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Pdf,
    Png,
    Text,
}

impl Kind {
    fn of(name: &str) -> Self {
        let path = Path::new(name);
        if has_extension(path, "png") {
            Kind::Png
        } else if has_extension(path, "txt") {
            Kind::Text
        } else {
            Kind::Pdf
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Kind::Pdf => "pdf",
            Kind::Png => "png",
            Kind::Text => "txt",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Kind::Pdf => "PDF",
            Kind::Png => "PNG",
            Kind::Text => "TXT",
        }
    }
}

/// `report.v2` becomes `report.v2.pdf`, never `report.pdf`.
fn with_extension(path: PathBuf, extension: &str) -> PathBuf {
    if has_extension(&path, extension) {
        return path;
    }
    let mut name = path.into_os_string();
    name.push(".");
    name.push(extension);
    PathBuf::from(name)
}

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    let value = request.headers().get(name)?.to_str().ok()?;
    let text = percent_decode_str(value).decode_utf8().ok()?;
    (!text.is_empty()).then(|| text.into_owned())
}

fn body<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("Expected raw bytes".to_string()),
    }
}

// The dialogs below wait for the user, so these commands must be `async`: an ordinary command runs on the main thread,
// where on macOS and Linux the dialog itself has to be drawn, and the whole window would freeze for ever.

#[tauri::command(async)]
pub fn open_pdf_files(app: AppHandle, window: WebviewWindow) -> Result<Vec<FileInfo>, String> {
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("PDF", &["pdf", "PDF"])
        .blocking_pick_files();
    let mut files = Vec::new();
    for item in picked.unwrap_or_default() {
        if let FilePath::Path(path) = item {
            files.push(info_of(&allow(&app, &path)?));
        }
    }
    Ok(files)
}

/// The content of a file from `open_pdf_files`, `drain_pending_files` or `reopen_known_file`.
#[tauri::command(async)]
pub fn read_opened_file(path: String, app: AppHandle) -> Result<Response, String> {
    let canonical = allowed(&app, &path)?;
    let bytes = fs::read(canonical).map_err(|e| format!("Failed to read PDF: {e}"))?;
    Ok(Response::new(bytes))
}

#[tauri::command(async)]
pub fn drain_pending_files(app: AppHandle, pending: State<'_, PendingFiles>) -> Vec<FileInfo> {
    let paths = std::mem::take(&mut *lock(&pending.0));
    paths
        .iter()
        .filter_map(|path| allow(&app, path).ok())
        .map(|canonical| info_of(&canonical))
        .collect()
}

/// Lets the page read and save a file again that the user opened in an earlier session. `None` when it was never opened
/// through this app, an error when it is no longer there.
#[tauri::command(async)]
pub fn reopen_known_file(path: PathBuf, app: AppHandle) -> Result<Option<FileInfo>, String> {
    // Compared as it was given out: a file that is gone can no longer be resolved.
    if !lock(&app.state::<KnownFiles>().0).contains(&path) {
        return Ok(None);
    }
    let canonical = allow_again(&app, &path)?;
    Ok(Some(info_of(&canonical)))
}

/// Approves a known path, unless it now leads somewhere else (replaced by a link).
fn allow_again(app: &AppHandle, known: &Path) -> Result<PathBuf, String> {
    let canonical = canonical_pdf_path(known)?;
    if canonical != known || !canonical.is_file() {
        return Err("The file is no longer there".to_string());
    }
    allow(app, &canonical)
}

/// The user removed files from "Recent files" (`None`: all of them), so this list forgets them too.
#[tauri::command(async)]
pub fn forget_known_files(paths: Option<Vec<PathBuf>>, app: AppHandle) {
    let known_files = app.state::<KnownFiles>();
    let mut known = lock(&known_files.0);
    match paths {
        Some(paths) => known.retain(|path| !paths.contains(path)),
        None => known.clear(),
    }
    store_known_files(&app, &known);
}

#[tauri::command(async)]
pub fn save_pdf_overwrite(request: Request<'_>, app: AppHandle) -> Result<(), String> {
    let path = header(&request, "x-namat-path").ok_or("No path")?;
    let canonical = allowed(&app, &path)?;
    atomic_write(&canonical, body(&request)?, Kind::Pdf)
}

/// Asks where to save, and saves. The extension of the suggested name decides the kind of file (pdf, png, txt).
#[tauri::command(async)]
pub fn save_file_as(
    request: Request<'_>,
    app: AppHandle,
    window: WebviewWindow,
) -> Result<SavedAs, String> {
    let suggested = header(&request, "x-namat-name").unwrap_or_else(|| "document.pdf".to_string());
    let bytes = body(&request)?;
    let kind = Kind::of(&suggested);
    validate(bytes, kind)?;

    let mut folder = header(&request, "x-namat-near")
        .and_then(|near| allowed(&app, &near).ok())
        .and_then(|near| near.parent().map(Path::to_path_buf));
    let mut name = with_extension(PathBuf::from(suggested), kind.extension());
    let target = loop {
        let mut dialog = app
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter(kind.label(), &[kind.extension()])
            .set_file_name(name.to_string_lossy());
        if let Some(folder) = &folder {
            dialog = dialog.set_directory(plain(folder));
        }
        let Some(FilePath::Path(chosen)) = dialog.blocking_save_file() else {
            return Ok(SavedAs {
                status: "cancelled",
                name: None,
                full_path: None,
            });
        };
        let target = with_extension(chosen.clone(), kind.extension());
        // The dialog asked about replacing `chosen`. With the extension it may be another, existing file: ask again.
        if target == chosen || !target.exists() {
            break target;
        }
        folder = target.parent().map(Path::to_path_buf);
        name = target
            .file_name()
            .map(PathBuf::from)
            .unwrap_or_else(|| name.clone());
    };

    atomic_write(&target, bytes, kind)?;
    let saved = if kind == Kind::Pdf {
        info_of(&allow(&app, &target)?)
    } else {
        info_of(&target)
    };
    Ok(SavedAs {
        status: "saved",
        name: Some(saved.name),
        full_path: Some(saved.full_path),
    })
}

/// Windows writes canonical paths as `\\?\C:\...`, which its own dialogs do not understand.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_dots_of_a_name() {
        assert_eq!(
            with_extension(PathBuf::from("a/report.v2"), "pdf"),
            PathBuf::from("a/report.v2.pdf")
        );
        assert_eq!(
            with_extension(PathBuf::from("scan.PDF"), "pdf"),
            PathBuf::from("scan.PDF")
        );
    }

    #[test]
    fn the_name_decides_the_kind() {
        assert_eq!(Kind::of("page-1.png"), Kind::Png);
        assert_eq!(Kind::of("نص.txt"), Kind::Text);
        assert_eq!(Kind::of("ملف.pdf"), Kind::Pdf);
        assert_eq!(Kind::of("no extension"), Kind::Pdf);
    }

    #[test]
    fn refuses_what_is_not_the_announced_kind() {
        assert!(validate(b"%PDF-1.7 ........ %%EOF", Kind::Pdf).is_ok());
        assert!(validate(b"%PDF-1.7 cut in the middle", Kind::Pdf).is_err());
        assert!(validate(b"MZ program", Kind::Png).is_err());
        assert!(validate("نص".as_bytes(), Kind::Text).is_ok());
    }

    #[test]
    fn remembers_the_newest_files_once() {
        let mut known = Vec::new();
        for i in 0..MAX_KNOWN_FILES + 5 {
            remember(&mut known, PathBuf::from(format!("{i}.pdf")));
        }
        remember(&mut known, PathBuf::from("50.pdf"));
        assert_eq!(known.len(), MAX_KNOWN_FILES);
        assert_eq!(known.last(), Some(&PathBuf::from("50.pdf")));
        assert_eq!(known.iter().filter(|p| p.ends_with("50.pdf")).count(), 1);
        assert!(!known.contains(&PathBuf::from("0.pdf")));
    }

    #[test]
    fn finds_files_relative_to_the_folder_of_the_second_launch() {
        let dir = std::env::temp_dir().join(format!("namat-args-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("here.pdf"), b"x").unwrap();
        let found = pdf_arguments(["program", "here.pdf", "missing.pdf", "--flag"], Some(&dir));
        assert_eq!(found, vec![dir.join("here.pdf")]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn writes_over_a_file_or_leaves_it_alone() {
        let dir = std::env::temp_dir().join(format!("namat-write-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.pdf");
        let old = b"%PDF-1.7 the old one %%EOF";
        let new = b"%PDF-1.7 the new, longer one %%EOF";
        fs::write(&file, old).unwrap();
        assert!(atomic_write(&file, b"broken", Kind::Pdf).is_err());
        assert_eq!(fs::read(&file).unwrap(), old);
        atomic_write(&file, new, Kind::Pdf).unwrap();
        assert_eq!(fs::read(&file).unwrap(), new);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1); // nothing left behind
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn leaves_a_read_only_file_alone() {
        let file = std::env::temp_dir().join(format!("namat-locked-{}.pdf", std::process::id()));
        let old = b"%PDF-1.7 the old one %%EOF";
        fs::write(&file, old).unwrap();
        let open = fs::metadata(&file).unwrap().permissions();
        let mut locked = open.clone();
        locked.set_readonly(true);
        fs::set_permissions(&file, locked).unwrap();
        // The administrator of a Unix computer may write into it all the same.
        if fs::OpenOptions::new().write(true).open(&file).is_err() {
            assert!(atomic_write(&file, b"%PDF-1.7 the new one %%EOF", Kind::Pdf).is_err());
            assert_eq!(fs::read(&file).unwrap(), old);
        }
        fs::set_permissions(&file, open).unwrap();
        fs::remove_file(&file).unwrap();
    }

    #[test]
    fn shows_dialogs_a_path_they_understand() {
        assert_eq!(plain(Path::new(r"\\?\C:\Docs")), PathBuf::from(r"C:\Docs"));
        assert_eq!(plain(Path::new("/home/a")), PathBuf::from("/home/a"));
    }
}
