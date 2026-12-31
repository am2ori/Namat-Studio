# Architecture

A map for contributors: what the pieces are, how data flows, and the rules that keep users' files safe.
Decisions that were weighed and settled live in [`docs/adr/`](adr/).

## The shape of the app

```
 React UI (src/components)         ← shows state, sends "actions"
        │
 App.tsx (shell: state + handlers) ← the one place that owns the open documents (see "Known debts")
        │
   ┌────┴─────────────────────────────┐
   │ src/services   (logic)           │  pdfEngine, pdfWriter, annotationGeometry, textLayout, dirtyState,
   │                                  │  recentFilesDb, fileFingerprint, viewPrefs, searchSummary, compressPdf, thumbnailQueue, fonts…
   │ src/platform   (where files      │  PlatformAdapter: open / save over the original / save as /
   │  come from and go to)            │  download / print / confirm
   └────┬──────────────────┬──────────┘
        │                  │
   Browser / PWA      Windows host (desktop-host/*.cs)
   (File System        local HTTP server on 127.0.0.1 with a per-run token
    Access API)
```

Two PDF libraries, each used for one job: **`pdfjs-dist`** renders pages, reads text and form fields;
**`pdf-lib`** writes PDFs (export, merge, extract, rotate, delete, reorder). `pdf-lib` is loaded on first use
(`loadPdfLib()`), so opening and reading a file does not pay for it. See ADR 0001.

## The document model — the rule that matters most

A document tab holds:

- `pdfBytes`: the PDF **as it was opened** (or after a page operation). Saving never replaces it.
- the user's edits, kept separate from the bytes: `annotations`, `formFields` (values), `watermark`,
  `pageNumbers`, `metadata`, plus its undo/redo `history` (`src/state/history.ts`).

**Undo/redo** is a pure, immutable structure: each entry is a `DocSnapshot` (`pdfBytes`, `annotations`,
`formFields`) taken _before_ a change. Snapshots share references with the live state (nothing is copied), so an
annotation edit costs a few pointers and a page operation keeps only the previous bytes array; a byte budget
(200 MB of distinct PDFs) and an entry limit drop the oldest steps. Changes that pass the same `key` within
~0.9 s (dragging, typing in a box or a form field) merge into one step. Undoing a page operation reloads the
previous bytes (`applySnapshot` in `App.tsx`).

**Every save rebuilds the output from `pdfBytes` + the current edits** (`exportFlattenedPdfBytes`). That is why
saving twice never stamps a watermark twice, and why the user can keep editing and undoing after a save.
Never write the exported bytes back into `pdfBytes`.

### Coordinates

Annotations are stored in **normalized page coordinates** (`0..1` of the page as the user sees it, i.e. after
`/Rotate`). Drawn shapes (`points`) move and scale with their box (`annotationGeometry.ts`, pure functions).
Rotating a page rotates its annotations (`rotateAnnotationsForPage`); delete / duplicate / move / insert have
matching `remapAnnotationsOnPage*` functions. A document where `/Rotate` is 90 or 270 is the usual source of
placement bugs: `tests/e2e/rotated-pages.spec.ts` covers all four orientations.

### How edits become part of the file

For each page the export draws the annotations, form values, watermark and page number onto one transparent
canvas (`renderAnnotationsOverlayToPng`; Arabic text is shaped by the browser, which is why this runs in the
page, not in Node) and places that PNG on the page, turned to match `/Rotate`. Text boxes and notes use
`textLayout.ts` (`wrapTextLines`, `detectTextDirection`) so wrapping matches the screen. Consequences: edits
are flattened (not live PDF annotations), and a test that wants to "see" an edit in the saved file either
checks for the image on the page or re-opens the saved file and looks at the pixels.

### Save safety (nothing may corrupt the user's file)

1. `verifyPdfOutput` re-opens the freshly built bytes (header, `%%EOF`, loads in `pdf-lib`, page count) before
   anything is written. On failure: nothing is written and the user is told the original is untouched.
2. Browser: the File System Access API stages the write and swaps it in on `close()`; the size on disk is read
   back afterwards and a mismatch is an error, never "saved".
3. Windows host: only files that were opened through the host can be overwritten, the body must be a complete
   PDF, it is written to a temp file next to the target, its size checked, and then swapped in atomically.
4. `dirtyState.ts` fingerprints a tab's edits (`editSignature`); a tab is "unsaved" while its fingerprint
   differs from the one stored at the last save. The tab dot, the close confirmation and `beforeunload`
   all read it.

## Rendering and performance

- Pages are drawn only near the viewport and released when they leave it (`releasePageCanvas`); thumbnails are
  drawn when they scroll into view through `ThumbnailQueue`; the text index for search is built in batches.
- Opening a document costs the PDF.js worker + first page only. `scripts/check-bundle-size.mjs` fails the build
  if the initial JavaScript passes 230 KB (gzip); dialogs and `pdf-lib` are lazy chunks.
- Old documents are released explicitly (`destroyPdfDocument`) when tabs close or bytes change.

## Storage

- **Recent files** (`recentFilesDb.ts`, IndexedDB v2): `recent_meta` (small: name, pages, last page, thumbnail,
  edits) and `recent_blobs` (the PDF bytes, read only when a file is reopened). A file's key is its path (desktop
  host) or `file_<name>_<size>-<SHA-256 prefix>` (`fileFingerprint.ts`), fixed when its tab opens. After "Save as" the
  tab continues under the key of the new file, and unsaved work on a file that changed meanwhile gets a key of its own
  (`copy_…`), so two files never share one entry. Entries are written one after the other (`useRecentFiles.ts`). The app
  asks the browser for persistent storage once per page load.
- **View per file** (`viewPrefs.ts`, local storage key `namat_view_prefs`): the layout (one page / continuous / two
  pages) and zoom (`width` / `page` / `custom` + scale) of each file, keyed by the same id as its Recent files entry.
  A list of at most 64 entries (newest kept); written ~0.4 s after a change and on `pagehide`; applied by
  `useDocumentSession.applyFileView` when a file opens and when a tab is switched; removed with the file's Recent
  files entry. The global `namat_view_mode` is only the default for files that have no saved view.
- **Compress** (`services/compressPdf.ts`, UI in `DocumentToolsCard`, action `useSaveActions.handleExportCompressedPdf`):
  walks the PDF's image objects, shrinks and re-encodes the eligible ones as JPEG and returns new bytes plus a
  summary. The pixel work is injected as a `Rasterizer` so the service stays pure and unit-testable; the browser
  implementation is `platform/imageRaster.ts` (`createImageBitmap` + canvas, `imageOrientation: 'none'`). pdf-lib is
  loaded lazily, so the initial bundle is unchanged. The input is the flattened export (edits merged), the output is
  checked with `verifyPdfOutput` before saving.
- **Desktop self-update** (Tauri only; `src-tauri/src/lib.rs`, `state/desktopUpdateStore.ts`, `DesktopUpdateBanner`, the
  Updates section in `AboutVersionModal`). Rust owns the work: `check_for_update` asks the endpoints, `install_update`
  downloads, **verifies the signature against the public key embedded in the build**, installs and restarts; progress
  reaches the page as `namat:update-progress` window events. The plugin is registered only when the build config has a
  `plugins.updater` section (key + endpoints), so test/web/unsigned builds are inert and `updater_enabled` is false. The
  page never sees the key or the file. Settings (`namat_auto_update_check`, `namat_last_update_check`) are in local storage.
  The start-up check runs 4 s after launch, at most once a day, and stays silent when offline.
- No account, no network calls for data: files never leave the device. Fonts (Cairo, Tajawal) are bundled.

## Offline, updates and security

- `public/sw.js` precaches the build. A new version waits in the background; the page offers "Update now" and only
  switches after unsaved work is saved (`serviceWorkerUpdate.ts`, `UpdateBanner`). The previous build's cache is
  kept so a window nobody reloaded still finds its lazy chunks.
- **The Tauri desktop app has no service worker.** Its interface is embedded in the program file, and a worker would keep
  answering in place of the program file. Up to 2.2.2 it did: it asked the network for the page first, and
  `http://tauri.localhost` is port 80 of the computer itself. Nothing answers there on nearly every computer, so the
  window showed the interface the worker had cached (the old version after an update). With a web server there (IIS, as on
  CI machines) the window stayed empty, from the second start on, update or not. `registerServiceWorker` does nothing in
  the desktop app now, and `src-tauri/src/shell-init.js`, injected by `lib.rs` before any
  page script, removes a worker left by an older version: it stops the cached page before it runs (so it cannot take the
  file the user double-clicked), removes the worker and its caches, and reloads. It has to live in the shell: the cached
  page is old code that cannot repair itself. Tests: `tests/e2e/desktop-stale-interface.spec.ts` in a browser, and
  `scripts/desktop-upgrade-test.mjs` with real installers on Windows (Release and Desktop workflows). macOS and Linux have
  the same check without a debugger, `scripts/desktop-upgrade-test-unix.mjs`, which reads the version off the screen.
- A strict Content-Security-Policy ships in `index.html` (no `unsafe-eval`, no inline scripts; PDF.js runs with
  `isEvalSupported: false`). `tests/e2e/csp.spec.ts` fails on any violation.
- Windows host: bound to `127.0.0.1`, per-run token on every API call, `Host`/`Origin` checks, no CORS headers,
  serves only `dist/`, only `.pdf` files. `desktop-host/tests/host-security.sh` attacks it like a hostile website.

## Tests: what to write where

| You changed…                                                                                                       | Add a test in…                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| a pure function (geometry, text layout, fingerprint, page remapping, engine byte functions)                        | `tests/unit/` (Vitest, no browser)                                                                                                                  |
| anything that needs a canvas, the DOM, IndexedDB in a real browser, or the saved file's pixels                     | `tests/e2e/` (Playwright; `helpers.ts` builds PDFs in memory and fakes the save picker)                                                             |
| a new button, menu entry or dialog                                                                                 | nothing: `npm run test:controls` finds it, presses it in Arabic and English, fails if it does nothing, and writes what it did to `controls-report/` |
| what only the real desktop program can show (system dialogs, printing, keyboard layouts, closing, links, dropping) | `scripts/desktop-functions-test.mjs` (Desktop workflow, on Windows and Linux)                                                                       |
| the Windows host                                                                                                   | `desktop-host/tests/host-security.sh`                                                                                                               |

Habits that have paid off: write the failing test first and confirm it fails for the right reason; when a test
guards a bug, break the code on purpose once to see it fail; never assert on a measurement you did not check is
non-zero. e2e tests run against the **built** `dist/` (`npm run build` first) and use the Arabic UI labels.

## Known debts

- `App.tsx` still owns the document state (tabs, bytes, annotations, form fields) and the large handlers (open,
  save, page operations, annotations). Interface state (language, menus, dialogs, view options, toast) already
  lives in `src/state/uiStore.ts` (Zustand); the history manager is done; saving, page operations and keyboard
  shortcuts, thumbnails, recent files, zoom and annotation / form / undo-redo actions are hooks in `src/hooks/`. Opening files, tabs and the active document's state live in `useDocumentSession` (it also owns the thumbnails, recent files, zoom and search hooks); search is `useSearch`. `components/WorkspaceMain.tsx` is the main area (page organizer / tools / reader) and `components/ModalsHost.tsx` holds every dialog; both read interface state from the UI store and take the hooks' results as props.
- Edits are flattened at save time; live, editable PDF annotations are not supported.
- `window.confirm` is still used for confirmations (a custom dialog is planned).

## Update — Phases 3–4 (Namat Studio)

- **Dialogs:** all confirmations go through `ConfirmDialogHost` (no `window.confirm`); every modal has `role="dialog"`, `aria-modal`, focus trap and Escape to close.
- **Text layer:** `PdfTextLayer` renders the PDF.js text layer (selection + live search highlights).
- **Text of a page:** a PDF holds text in the order it was drawn, Arabic often letter by letter. `pageText.ts` (`readPageText`) puts the pieces of a page in reading order and finds the spaces from their places on the page; search (`searchText.ts`), the search marks (`searchMarks.ts`) and copying (`textSelection.ts`) all use that one text. The marks are boxes laid out with the measures of the PDF, because the text layer is set in another font. While text is selected with the mouse, both ends of the selection come from those measures too (`textPlace.ts`): browsers go by the word that is exactly under the pointer, and a quick movement would lose letters. `scripts/pdfjs-worker.mjs` corrects one place in the PDF.js worker (the letters of lam-alef) and stops the build when a new PDF.js version changed there; the result is `src/generated/`, which is not in Git.
- **Context menus:** `useContextMenus` + `ContextMenu` replace the browser menu on pages, thumbnails and tabs.
- **Save formats:** the default save keeps annotations editable (`editablePdf.ts`, `/NamatEdits` catalog marker, recognized by the small `editsMarker.ts`); "Flatten & Export" burns them in.
- **Password-protected PDFs:** `PasswordModal` + `useDocumentSession` keep the password in memory only. Work happens on unlocked bytes (`openUnlocked` in `pdfWriter.ts`, also for files that only restrict changes: their content is locked with an empty password). Saving the document itself locks it again with the same password; copies and exports are unlocked. Uses `@cantoo/pdf-lib` (maintained fork, ADR 0001).
- **Nothing left behind:** pdf-lib writes every object it ever read, also those that nothing points to. Everything that changes a document is written with `saveWithoutLeftovers` (`editablePdf.ts`), so deleted content is really gone and files do not grow.
- **Accessibility:** axe (WCAG 2.1 AA) e2e check on the welcome screen (light/dark) and the workspace.

## Update — Phases 5–6 (Tauri v2 Desktop & Quality Gates)

- **Native Desktop Shell (`src-tauri/`, ADR 0002):** Tauri v2 wraps the built `dist/` bundle with a strict CSP, least-privilege capabilities (`capabilities/default.json`), `.pdf` file association, window-state persistence, single-instance forwarding, a path allowlist (only files the user picked, dropped, double-clicked or opened before can be read or written), and atomic size-verified writes. One file per subject: `files.rs`, `printing.rs`, `closing.rs`, `links.rs`, `updates.rs`, `editing.rs` (Linux only: Ctrl+C and its like by the place of the key, which WebKitGTK looks up by the letter). On Linux the window fills the screen instead of the page (`src/services/fullscreen.ts`), because WebKitGTK 2.50 crashes on the latter.
- **Platform boundary (`src/platform/tauri.ts`):** `TauriPlatform` (`kind: 'tauri'`) invokes Rust IPC commands directly via `window.__TAURI_INTERNALS__.invoke`, keeping the initial web JS bundle budget untouched. File contents travel as raw bytes, with paths in headers. What a browser does around a page and a window has to do itself is `platform.desktop` (`DesktopShell`): asking before it closes over unsaved work, links, dropped files, reopening a recent file from the disk. `useDesktopShell` and `useCloseActions` use it. `getPlatform()` resolves `tauri` → `desktop-host` → `browser`.
- **Printing:** a browser prints the finished PDF in a window of its own, and macOS prints it with PDFKit (`print_pdf`). On Windows and Linux `services/pagePictures.ts` draws the finished pages as pictures. WebView2 can only print the window, so there they are laid out in `#print-pages`, each on a sheet of its own size, and everything else is hidden on paper. On Linux they go to the print dialog of GTK (`print_pictures`), because WebKitGTK gives every sheet the same size.
- **Shortcuts:** `services/shortcuts.ts` decides on the typed character, or on the place of the key (`event.code`) when the keyboard types no Latin letters. In the desktop app it also swallows the keys that the web view would act on.
- **One document job at a time:** opening, switching and closing tabs, page operations and undo run in a queue (`enqueue` in `useDocumentSession.ts`), and each commits its whole result at once, so the next one never starts from a half-changed document.
- **CI & Coverage:** `vitest.config.ts` enforces v8 coverage thresholds on `src/services/` and `src/state/` via `npm run test:coverage`; `.github/workflows/ci.yml` runs `format:check`, `lint`, `test:coverage`, `build`, `check:bundle`, `host-security`, and Playwright e2e; `.github/workflows/release.yml` adds a Tauri v2 cross-platform `desktop-build` matrix with automatic code signing when secrets are configured.
