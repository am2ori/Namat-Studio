# Architecture

A map for contributors: what the pieces are, how data flows, and the rules that keep users' files safe.
Decisions that were weighed and settled live in [`docs/adr/`](adr/); the roadmap is in `PLAN.md`.

## The shape of the app

```
 React UI (src/components)         ← shows state, sends "actions"
        │
 App.tsx (shell: state + handlers) ← the one place that owns the open documents (see "Known debts")
        │
   ┌────┴─────────────────────────────┐
   │ src/services   (logic)           │  pdfEngine, annotationGeometry, textLayout, dirtyState,
   │                                  │  recentFilesDb, fileFingerprint, thumbnailQueue, fonts…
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
  `pageNumbers`, `metadata`, plus undo/redo stacks.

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
  host) or `file_<name>_<size>-<SHA-256 prefix>` (`fileFingerprint.ts`), fixed when its tab opens. The app asks the
  browser for persistent storage once per page load.
- No account, no network calls for data: files never leave the device. Fonts (Cairo, Tajawal) are bundled.

## Offline, updates and security

- `public/sw.js` precaches the build. A new version waits in the background; the page offers "Update now" and only
  switches after unsaved work is saved (`serviceWorkerUpdate.ts`, `UpdateBanner`). The previous build's cache is
  kept so a window nobody reloaded still finds its lazy chunks.
- A strict Content-Security-Policy ships in `index.html` (no `unsafe-eval`, no inline scripts; PDF.js runs with
  `isEvalSupported: false`). `tests/e2e/csp.spec.ts` fails on any violation.
- Windows host: bound to `127.0.0.1`, per-run token on every API call, `Host`/`Origin` checks, no CORS headers,
  serves only `dist/`, only `.pdf` files. `desktop-host/tests/host-security.sh` attacks it like a hostile website.

## Tests: what to write where

| You changed… | Add a test in… |
|---|---|
| a pure function (geometry, text layout, fingerprint, page remapping, engine byte functions) | `tests/unit/` (Vitest, no browser) |
| anything that needs a canvas, the DOM, IndexedDB in a real browser, or the saved file's pixels | `tests/e2e/` (Playwright; `helpers.ts` builds PDFs in memory and fakes the save picker) |
| the Windows host | `desktop-host/tests/host-security.sh` |

Habits that have paid off: write the failing test first and confirm it fails for the right reason; when a test
guards a bug, break the code on purpose once to see it fail; never assert on a measurement you did not check is
non-zero. e2e tests run against the **built** `dist/` (`npm run build` first) and use the Arabic UI labels.

## Known debts (tracked in `PLAN.md`)

- Screen state (language, view mode, menus, dialogs, active tool and tab, toast…) now lives in a Zustand store,
  `src/state/uiStore.ts`: read with `useUiStore((s) => s.x)`, change with `setUi.x(value | prev => value)`. The
  setters live outside React, so they never need to be listed as hook dependencies. Language and view mode are
  saved from the store (`startUiPersistence`, started in `main.tsx`).
- The open documents live in `src/state/documentStore.ts`: `tabs` + `activeId`, and what is shown of the active one
  (`pdfDoc`, zoom, thumbnails, search…). "The active document" is just the tab `activeId` points to: read a value
  with `useActiveDoc('annotations')` (or `useDocStore((s) => s.scale)` for view values), change it with
  `setDoc.annotations(value | prev => value)` / `setView.scale(...)`. Edits go straight into the tab, so a tab can
  never be out of date and the unsaved mark follows an edit at once. Opening, switching and closing a tab are each
  ONE `useDocStore.setState(...)`, so the screen never shows a new tab with the old document.
- What the user can do lives in `src/actions/` as plain functions that read the stores when they run (so they
  are called from anywhere and tested without a screen): `pageOperations.ts`, `annotations.ts` (with the pure
  history in `services/history.ts`), `save.ts` (save over, save as, modified copy, print, PNG export; every save
  is rebuilt from the original bytes plus the edits and verified before anything is written), `documents.ts`
  (open a file into a tab, recent files, switch / close tabs, with the unsaved-changes question), `search.ts`,
  `shortcuts.ts` (keyboard shortcuts and Ctrl + wheel zoom; one listener, reading the stores when a key is
  pressed), `app.ts` (fullscreen, install prompt) and `navigation.ts`.
  The "Recent files" list and the tab -> recent-entry map live in `src/state/recentFiles.ts`.
- Things that run for the whole life of the page start from `main.tsx`: `startUiPersistence`, `startWindowEvents`
  (fullscreen, offline, install offer, dark class), `startRecentFilesAutosave` (the open file's "Recent files"
  entry, 1.2 s after the last change) and `listenForExternalFiles`. What has to wait for the screen to be laid out
  or for the page components to stop drawing (fit to width, freeing the old PDF.js document) are React hooks in
  `src/hooks/`.
- Components read the stores themselves where they can (`DocumentTabsBar`, `UpdateBanner`, `ToastPill`,
  `DropOverlay`, `HiddenFileInputs`); the rest still get props from `App.tsx` and are being converted one by one.
  The hidden `<input type=file>` elements register themselves in `src/services/fileChooser.ts`, so "Open" and
  "Insert picture" can be called from anywhere (`chooseFiles()`, `pickImage()`). Next: move those out too, let the child components read the stores directly, and a history manager
  (undo for page operations, merged history for drags).
- Edits are flattened at save time; live, editable PDF annotations are not supported.
- `window.confirm` is still used for confirmations (a custom dialog is planned).
