# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/)
and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.2.8] - 2027-01-02

### Added

- The words of typed text, notes and stamps, and in a final copy those of filled form fields, can be searched and copied
  in the saved file: they lie under their picture as text that is not painted.

### Changed

- The sample form is in the language of the interface, asks for harmless things and names no other program.
- An Arabic ready stamp has the same in English below it ("CONFIDENTIAL", "REVIEWED" instead of "TOP SECRET",
  "VERIFIED"); an English one says it once. An own stamp without a second line stays without one.

### Fixed

- "Merge a file" asks for the password of a file that has one. It says when its pages come into a file without a
  password, when a signature of an added file no longer holds, and which file is damaged.
- "Extract pages" keeps the order the pages were typed in; "5-3" is 5, 4, 3.
- A long message stays as long as it takes to read, and of two told at once neither is lost.
- Copies and extracted pages made from a file with a password say that they have none. The question for the password no
  longer claims that a save takes it off: the saved file keeps it.
- A new stamp, signature, picture, tick or date no longer lands exactly on the mark before it, hiding it: it stands a
  little lower and to the side.
- "Merge a file" and "Extract pages" take along what belongs to the pages. A layer that is switched off stays off, so its
  words are not shown. Links and bookmarks lead to their pages, and page numbers stay as printed. Form fields of an added
  file are fields of the whole form, with a new name where one was taken, and its attachments come too; what its
  signature shows stays on the page, without a signature that no longer holds. Extracted pages keep their form, language
  and reading direction, and leave the pictures and words of the other pages behind.
- A save leaves the title, author, subject, keywords and program of a document as its maker wrote them, and changes only
  what was changed under "Document properties". Before, it wrote the file's name as the title and the author of this app
  as the author over them, into every document. What earlier versions put there is taken out at the next save.
- The lighter copy, the copy with a password and the modified copy of a form can still be filled in. Before, its fields
  were turned into drawing without a word; that is now left to the final copy. A copy of a signed file shows the
  signature and no longer carries it as a broken one.
- A circle that is wider than high is the same shape on the screen as in the file, and the line of circles and boxes lies
  inside them in both. On the screen it was a bar with round ends; in the file the line stood half outside.
- The hint in an empty field, text box or note stands on the right in the Arabic interface.
- "Fit width" after zooming with the mouse or the fingers keeps the top of the page where it was.
- The small pictures of the pages show marks, signatures and the answers of a form, and are dark with a dark page.
- The thin edge of a page shows on all four sides.
- Back in a document that is still open, the same lines are on the screen, not the top of its page.
- "Fit page" with two pages side by side shows the whole of both, also where one is higher than the other.
- After "Fit width" the pages cannot be slid sideways by the old size of a page that is out of sight.
- Page numbers can be "Page 1 of 5" as well, and switched on in the English interface they are. Before, English pages got
  them in Arabic words.
- A found word is not marked any more once the search is closed.
- After zooming with the mouse or the fingers to another page, "Rotate this page" turns the page that is seen. Before, it
  turned the one that was seen before the zoom.
- The place where a document was read is still there after another file was opened.
- A highlight that is not level looks the same in Firefox and the readers of Linux. They drew an oval over it.
- A signature is drawn as the hand makes it: a tap or a click is a dot, a fast line is a curve without corners, and the
  palm of the hand is not drawn along. Before, a tap drew nothing and still let an empty signature be placed.
- A long typed signature, a long text on one's own stamp and a long watermark are whole: their letters get smaller, or they
  take two lines. Before, both ends were cut off. The typed signature is shown as it will be placed.
- The title of a narrow note stays on its one line, inside the note.
- A key pressed the moment the slideshow appears is not undone.
- A look at "Type name" or the picture leaves what was drawn as a signature.
- Removing a file with unsaved changes from the recent files asks first.
- Extracted pages get a name in the language of the interface.
- Totals and other fields that a form calculates with the standard sum, product, average, smallest and largest are
  worked out as the form is filled, with its decimals and separators. No script of a file is run. Where a form calculates
  in any other way, the app says so once and lets those fields be filled by hand. Before, they kept their old values.
- A list of a form that takes several answers shows all that are chosen and lets them be changed; they are saved, drawn
  and printed. Before, one was shown and the others were left out of what was drawn.
- A form field with several boxes takes one answer: what is typed in one shows in the others at once, and the list of
  fields has it once.
- A form field on a turned page takes its answer whole, written along the page as other programs write it. Before, it was
  cut to a few tiny letters and the app said the text was too long.
- Marks stay with their pages when another program removes, adds, sorts, copies or turns pages of a file saved here.
  Before, they came back by page number, onto the wrong pages. Files of older versions are known by their marks and form
  fields; where that cannot tell which page was which, the marks stay as they are seen, and the app says so.
- Marks of a file saved here are no longer lost when it is added to another file. Before, they were on the pages at
  first and gone once the merged file was opened and saved again. Merged in this app, they now come along and can be
  changed, with the form answers; put together by another program, they stay on their pages as they are, and the app
  says so.
- A save at the very moment a signature, stamp or picture comes onto the page holds it. Before, on a busy computer, the
  file could be written without it; the document then still stood as not saved.
- In a browser, closing the page at that moment asks about the unsaved change, too.
- "Duplicate", "Blank page", "Check mark", "Cross mark" and "Date" pressed twice by habit add one, not two.
- The date inside a stamp is written in the digits of the language of the interface. In English it was in Arabic
  digits.
- Search in a long document no longer says that there is nothing before every page was read. While it reads, it says
  that it is searching and that the count is not final.
- A mark on a page can be reached with a screen reader and with the keyboard. It has a name (what it is, its page and
  its words). Enter or Space chooses it; then the arrows move it (with Shift in larger steps), Delete takes it away
  and Escape lets go. A mark that only has the focus is not changed. On a computer this is in "Edit & Sign".
- Before a file signed with a certificate is saved over, the app asks, and offers to save a copy first.
- A file with a password that is saved keeps what it allowed (printing, copying, changing), and the protected copy
  allows everything: its password is only for opening. Before, both came out forbidding all of it.
- Large pages can be saved with marks, and no picture comes out empty on iPhone and Safari: no drawing surface is
  larger than they allow. Only the parts of a page that have something on them are drawn, which also makes saved files
  smaller and saving faster.
- Marks, page numbers, the watermark and form answers are saved where they are seen on the screen also when a page's
  crop box or media box does not begin at its corner. Before, they could land in the wrong place or off the page.
- A filled form keeps its answers in its fields. Before, they were only a picture on the page and the app's own data:
  programs that read forms got nothing, and a box with a background looked empty in other viewers. Arabic reads back
  letter for letter, the frames and backgrounds of the boxes stay in final, printed and shared copies, and an answer
  changed in another program is shown when the file comes back. Numbers in one-letter boxes of a right-to-left value
  are no longer reversed.
- Typed text is no longer cut off. A text box or note grows to hold what is typed, and moves up at the lower edge of the
  page; in a form field the letters get smaller until the text fits. The screen and the saved, printed or shared file
  break the lines at the same words at every zoom. When a text is longer than a page, or than its field even in small
  letters, the app says so. Text that was hidden in documents saved before shows again.
- A picture, signature or stamp put on a page keeps its shape in the saved, printed and shared file. It was right on the
  screen, but the file had it stretched to fill its frame: an upright photo came out much too wide. Files saved before
  are put right when they are opened and saved again, unless the edits were made permanent.
- Signatures made from large photos could silently fail to be kept for next time. They are now kept at a smaller size,
  and if there is no room a message says so.
- Opening a large file takes much less memory on Windows and in Chrome or Edge: the copy kept for "Recent files" stays
  outside the page.
- When the kept copy of a recent file cannot be read, the app says so and leaves the entry in the list, with its unsaved
  edits. Before, it took the file from the disk without a word.
- Zooming in a long document keeps the page that is being read. One step of zoom on page 80 used to show page 74, because
  only the scroll position was kept. The same goes for "Fit width", a panel that opens beside the page, a smaller window
  and a turned tablet, where "Go to page 150" could show page 101. Zooming with Control and the wheel, or with two
  fingers, keeps the place under the mouse or between the fingers.
- A button pressed twice by habit no longer changes a page that nobody chose. A double click on "Delete page" took the
  next page too, "Move" went there and back, and a page pressed while another one was still being deleted was taken by its
  old number. The second press on a button that closed its dialog or menu no longer reaches what lies below.
- Zooming with two fingers no longer stops halfway when the fingers rest on text.
- A quick stroke or box drawn while the computer is busy is kept whole. Its end could be missing, or all of it.
- The storage note beside "Recent files" has enough contrast to be read easily.
- In Chrome on Linux, typed text and form answers no longer stick out of their boxes when the page is made smaller.
- The short messages show their tick once, not twice, and Arabic ones give counted words their right form ("صفحتان",
  "5 صفحات", "11 صفحة").
- A new picture, signature, stamp, tick or date lands in the part of the page that is on the screen, and the box of a new
  picture has the picture's shape. It keeps that shape when it is made larger or smaller.

## [2.2.6] - 2026-12-31

### Fixed

- A photo put on a page, or used as a signature, no longer carries the place where it was taken, the date or the camera
  into the saved PDF. Anyone who received such a PDF could read them. Files saved before lose them when they are opened
  and saved again, and so do signatures kept from before. Very large pictures are made smaller, and a picture that cannot
  be read gives a message.
- A file with unsaved edits stays in "Recent files". It left the list, with its edits, after 16 other files were opened.
- Undo works in files larger than 200 MB. There it was never offered, neither for marks nor for a deleted page.
- Searching just after a long document was opened could find nothing until another letter was typed, although the word
  was there.

## [2.2.5] - 2026-12-28

### Fixed

- Search finds Arabic words in files that were made with Chrome, Word, InDesign and others. Many of these files hold a word
  as single letters, or in letter shapes of their own, and searching them gave no result. Words with lam-alef («الإيجار»,
  «الأولويات», «الاختراع») were not found even in ordinary files.
- Numbers are found in Arabic and in Latin digits, whichever way they are typed, and a phrase is found when it goes on in the
  next line.
- The search mark lies on the word itself. In Arabic files it was often beside it, or only on a part of it.
- Copied Arabic text reads as it does on the page. It came out with letters reversed, words joined or in the wrong order.
- Selecting text with a quick movement of the mouse takes the first and the last letters of the line. They were often lost.
- On a page that is turned, text can be selected where it stands, and search marks are on the words.

## [2.2.4] - 2026-12-28

### Added

- Ctrl+N creates a new blank document (desktop app). F3 and Ctrl+G go to the next search result, with Shift to the
  previous one.
- Desktop app: PDF files can be dropped on the window. Other files are refused with an explanation.
- Desktop app: work that was not saved when the app or the computer stopped comes back when the file is opened again.
- Links inside a document work: web and mail addresses open in the browser or mail program, and links to another page of
  the document (a table of contents, for example) go there. Pointing at a link shows where it leads.
- Pressing the middle mouse button on a tab closes it.

### Fixed

- Keyboard shortcuts work on an Arabic keyboard, and on every other one that does not type Latin letters. Ctrl with a
  letter did nothing there, and neither did B, L and P in the slideshow. Latin keyboards that place the letters elsewhere
  (French, German, Dvorak) keep their own places.
- Desktop app, printing: the document is printed, with its edits, each page at its own size. The printer used to get a
  picture of the app's window on Windows, and nothing at all on Linux. On Linux, wide pages are turned to fit the paper.
- Desktop app, closing the window with unsaved changes: the app asks whether to save them. They were lost without a word.
  Closing a tab offers to save as well, and changes that were let go no longer come back from «Recent files».
- Desktop app: links open in the user's own browser or mail program. They did nothing.
- Desktop app: Ctrl+R, F5 on the start page, F3 and other keys of the web view underneath no longer reload the app, open a
  second search bar or lose unsaved work. Its right-click menu ("Refresh", "Print" of the interface) is gone too.
- While the start page is shown over an open file, shortcuts no longer save, print or close the hidden file. A dialog keeps
  them away from the document behind it.
- Desktop app on Linux and macOS: the window no longer freezes while an "open" or "save" dialog is open.
- Desktop app: a file from «Recent files» opens from its place on the disk, so it is up to date and Ctrl+S saves back to it.
  It used to open a stored copy and ask for a new name. If the file was moved, the app says so and opens its copy.
- Desktop app: opening a file that is already open shows its tab instead of a second one, and a file opens again after its
  tab was closed.
- Desktop app: when the original file cannot be written (open in another program, read-only) the app says so before it asks
  for another place.
- Desktop app: big files open and save much faster.
- «Save page as picture» makes a real PNG that includes the edits. It was a JPEG of the unedited page under a wrong name.
  In the desktop app it asks where to put the picture; it used to land in an unknown folder, or nowhere.
- Ctrl+Z works right after adding a text, check mark or date, while the cursor is still in it.
- Messages about something that failed look like a warning and stay longer. They had the green check mark of success.
- Highlighting, underlining or striking out several lines marks all of them. Only the last one stayed.
- Pressing Ctrl+W twice quickly closes two files (the second one was ignored). A shortcut that is held down a moment too long
  runs once: it no longer creates, saves or closes several times.
- Fast clicks on tabs or page operations (rotate, move, delete) no longer mix up documents or pages.
- «Copy text» says so when copying did not work, and no longer claims that it did.
- One Escape leaves the slideshow in fullscreen (it took two), a click goes to the next slide with the laser pointer on, and
  its zoom buttons are in Arabic.
- The same file can be merged twice in a row, and selected pages no longer point to other pages after a page was moved or
  deleted.
- Desktop app: a failed update no longer says in «About» that looking for one failed, and «Try again» without a connection
  keeps saying so instead of disappearing.
- Selecting text on a page with the mouse no longer jumps to the next line, or lets go of the text, when the pointer passes
  the end of the line. A quick movement takes the last letters too.
- Files that open for everybody but restrict changes (many bank and government PDFs): moving or extracting their pages, and
  merging them, gave blank pages, and saving that wrote them over the file. Merging a file that needs a password says so.
- A file that is opened with a password keeps it when it is saved. It was written without one, and nothing said so.
- A file saved here no longer grows each time it is opened and saved again, and no longer holds what was taken out of it:
  deleted pages, notes and signatures stayed inside, where other programs could find them. Extracted pages no longer carry
  the pages that they link to.
- Forms: after a page was moved or duplicated, some answers came back in another field when the file was opened again, and
  the chosen button of a group was lost. Moving a page also keeps the form, the bookmarks and the links of the document.
- Desktop app, a file that another program changed meanwhile: Ctrl+S asks before it writes over the newer file.
- Desktop app: after "save and close", or saving and going to another tab at once, the next start could bring back an older
  draft in place of the saved file. Changes made right before going to another tab are kept safe too.
- Desktop app: a file saved under another name and the original no longer share one entry in «Recent files», where the
  unsaved work of one could replace that of the other.
- A page operation or an undo that waits for a large file to open no longer hits that file. Undo right after a page operation
  takes back exactly that one.
- A small correction inside a long note counts as a change. The tab closed without asking, and it was lost.
- The tools are all in sight at every window width. On a common laptop screen «Image», the shapes, undo and redo were cut off
  at the end of the bar, with nothing to show that there was more. They now get a row of their own when they do not fit.
- A window made narrow (half of the screen, for example) no longer ends up behind the page list. The list steps aside, and
  comes back when there is room.
- With many files open, the tab of the file on the screen is in sight, and the mouse wheel moves the row of tabs.
- Slideshow on a small screen: «End show» and the other buttons at the end of the bar are no longer cut off.
- Copies with a password: names and languages inside them stayed readable without it, and came out garbled with it.
- Desktop app on Linux: copy, cut, paste, select all and undo work in every text box with an Arabic keyboard.
- Desktop app, first start: the whole window is on the screen, in its middle. On a laptop its lower part, with the page
  numbers and the zoom, was behind the task bar.
- Desktop app on Ubuntu 22.04 (WebKitGTK 2.50): full screen and the slideshow no longer end the app.
- Desktop app: closed in full screen, the window has its old size at the next start. It started as large as the screen.
- Desktop app on Linux and macOS: a read-only file is left alone, and the app asks for another place.
- Files under «Recent files» can be reached and opened with the keyboard.
- Buttons that are switched on (tool, view, colour) and the fields under «Tools & Save» tell screen readers what they are.

### Changed

- «About» shows the installed version and whether there is a newer one, without the history of older versions.
- «Clear recent files» asks first: copies and edits that are kept inside the app go with it.
- Desktop app, «About»: an update that was found is now installed right there, with one «Update now» button and the
  progress in the same place. «Show update» only closed the window and pointed to a banner in the corner, so it looked as
  if nothing happened. The banner steps aside while «About» is open.

## [2.2.3] - 2026-12-27

### Fixed

- Windows desktop app: after an in-app update the window kept showing the previous version. The update itself was
  installed, but the app also ran a part meant for the web version only (a service worker), and that part kept answering
  with its old copy of the interface. The desktop app no longer has a service worker, and a computer that is stuck repairs
  itself the first time this version starts. Recent files and settings stay as they are, and a PDF opened by double-click
  still opens.
- Windows desktop app: on a computer that runs a web server of its own (port 80, for example IIS) the same part left the
  window empty from the second start on, with or without an update. Fixed too. An empty window has no update button, so
  install this version from the downloads page there.
- «About» no longer says "you are running the latest release" without having asked: it says so only after the update server
  confirmed it, and otherwise just names the installed version.

### Changed

- Releases: the new version is now put over the published one on clean Windows, macOS and Linux machines, and the build
  fails unless the new version is then on the screen (`scripts/desktop-upgrade-test*.mjs`). After publishing, the button in
  the app is tested against the real update server.
- `SHA256SUMS.txt` now covers every file of a release, installers included. It used to list only the web build and the
  SBOM. It is written last, after a check that no installer is missing and that the update feed offers exactly these files.

## [2.2.2] - 2026-12-21

### Fixed

- Selecting text no longer paints an opaque rose block with garbled glyphs over Arabic pages (the app-wide selection colour is now a plain CSS rule and the text layer's highlight can no longer be overridden).
- The pages sidebar can be navigated with the keyboard: Up/Down (or Left/Right), Home and End move between pages.

- The «ستوديو نمط» name in the top bar now opens the start page (with the recent files) even while a file is open; a tab takes you back. «About» keeps its own menu button.
- A trackpad pinch zooms smoothly: zoom follows the size of the gesture instead of a fixed step, and small steps are no longer rounded away.
- «About» dialog: the dark header stays fixed, only the scroll area scrolls (inside the rounded corners), older releases are collapsed, and the dialog is shorter.

### Changed

- Dependabot: version-update pull requests are off (they kept failing their own checks); security updates still arrive. CI end-to-end tests retry once
  on a shared runner, so a timing hiccup no longer fails a build.
- Product page: says the mobile version (Android and iPhone) is coming soon, replacing the web-app answer in the FAQ.

## [2.2.1] - 2026-12-20

### Fixed

- macOS release build: the Apple signing variables are only passed when the certificate secret exists (empty ones made the
  bundler try to sign and fail). Re-running a release for the same tag now reuses its draft.
- The English-mode accessibility test scanned while colours were still transitioning between light and dark and reported
  a contrast failure that was not real; it now waits for the transitions to finish.
- Product page share image: the title and logo stay whole in square and 2:1 previews.

### Changed

- Release workflow: a push to `main` that raises the version in `package.json` now creates the tag (after the version, CHANGELOG and
  in-app changelog checks pass) and builds the draft release, so a release no longer needs a hand-pushed tag.

## [2.2.0] - 2026-12-20

### Added

- Product page: a small bilingual static site in `site/` (Arabic and English, no JavaScript, strict CSP) with picture-based
  install steps for Windows and macOS, favicon set, share images, structured data (app, website, FAQ), sitemap,
  `robots.txt`, `llms.txt`, and `docs/hosting-site.md` for putting it on its own subdomain. `scripts/build-site.mjs` fills
  the real address in at build time, so no domain is stored in the repository.
- README rewritten in English and Arabic (`README.ar.md`) with clear Windows / macOS / Linux install steps.
- Desktop releases: `scripts/tauri-updater-config.mjs` and the Release / Windows test workflows turn on in-app updates (signed
  update packages and `latest.json`) when the owner has set the update key; steps in `docs/desktop-signing-updates.md`. The
  Windows test build has an `updater_dry_run` option that checks the packaging with a throwaway key.
- Desktop app: in-app updates. A banner offers a newer signed version ("Version X is ready to install") with a progress bar, and
  About has an Updates section with "Check for updates" and a switch for the automatic check (once a day on start, on by
  default; only the version number is requested, never your files). Installing is blocked while any document has unsaved
  changes, because the app restarts. The updater is off in builds that carry no update key (web, test builds): they make no
  request at all.
- Hosting: `docs/hosting-cloudflare.md` (permanent Cloudflare Pages setup: build, output, Node 22, production branch,
  custom subdomain, rollback, checks) and a unit test that guards `public/_headers` (host limits, same CSP as the
  build, no-store for `sw.js` / `version.json`).
- Tools: **Compress file** card (High quality / Balanced / Smallest). Shrinks large pictures and re-encodes them as JPEG,
  then saves a separate `-compressed.pdf` copy (your edits are merged in; the original is untouched; nothing leaves the
  device). Only plain JPEG and plain 8-bit RGB/grey pictures are touched; masks, transparency, CMYK, 16-bit, small
  pictures and photos stored with an EXIF rotation are left alone, and a picture is only replaced when it gets at least
  10% lighter. When there is nothing heavy to shrink, the app says so and writes no file.
- Search: a results list ("Results list" button in the search bar) with every hit grouped by page, its surrounding text
  with the word marked, and a count ("12 results on 3 pages", with correct Arabic plurals). Clicking a result jumps
  to it; "Show more" loads long lists in steps of 200.
- Zoom: a "Fit whole page" option (bottom bar button, View menu, page right-click menu) that shows the entire
  page, width and height, and follows the window size.
- Every file remembers how it was shown (one page / continuous / two pages, and fit width / fit page / your own zoom)
  and gets it back when reopened from Recent files and when switching tabs. Removing a file from Recent files, or
  clearing the list, also forgets its view. Stored only in this browser's local storage.
- Keyboard: Up/Down arrows scroll the document; Space and Shift+Space scroll a screen.
- Outline (bookmarks) panel in the pages sidebar for PDFs that have one.
- Underline and strikethrough for selected text (right-click menu); saved as standard PDF annotations.
- Tools: extract pages by typed range (`1-3, 5, 8-`) and save a password-protected (AES-256) copy.
- Manual Windows desktop test build workflow (`desktop-windows.yml`) that uploads an installer artifact.
- **Editable save format vs. Flatten & Export (Phase 2.2):** `Ctrl+S` (Save) and Save As now embed standard PDF `/Annots` (`Square`, `Circle`, `Line` with arrows, `Ink`, `Highlight`, `Text`, `FreeText`) plus a schema-versioned `namat-studio-edits.v1.json` attachment and tagged `/NamatOverlay` streams, so reopening the file on any device restores all annotations, form field values, watermarks, and page numbers without duplicating visuals. A dedicated **Flatten & Export Final PDF** (`تصدير نسخة مسطّحة نهائية`) option burns everything permanently for official sharing and printing.
- **Visual regression, 300-page benchmark & fixtures (Phase 2.6):** added `tests/e2e/editable-save.spec.ts`, `tests/e2e/visual-regression.spec.ts`, `tests/e2e/performance-300p.spec.ts`, and `scripts/generate-fixtures.mjs` (`tests/fixtures/`).
- **Selectable text layer & live search highlights (Phases 4.1–4.2):** mounted PDF.js `TextLayer` (`src/components/PdfTextLayer.tsx`) while reading/selecting without blocking form fields or annotations; search now yields every occurrence per page, highlights matches inline (`namat-search-mark` / active match), displays a live counter (`X من Y`), and supports `Enter` / `Shift+Enter` / `Escape` navigation; background text extraction yields to idle (`requestIdleCallback` fallback) for smoother long-document scrolling (Phase 3.3).
- **Desktop UX polish (Phases 3.1, 4.3–4.4):** **Tools & Save** now opens as a docked live-preview inspector drawer alongside the PDF so watermarks and page numbers preview in real time; added custom right-click context menus (`src/components/ContextMenu.tsx`, `src/hooks/useContextMenus.ts`) for PDF pages (copy, highlight selection, add text/note, zoom, rotate), thumbnails (jump, rotate, duplicate, insert blank, delete), and tabs (close, close others); replaced native `window.confirm` with a styled, focus-trapped `ConfirmDialogHost`; hid PWA install prompts outside the browser; added a subtle local storage usage pill (`navigator.storage.estimate()`) on the Welcome screen; upgraded Presentation Mode to render all annotation types (shapes, arrows, ink, highlights, whiteout, notes, text, graphics), watermarks, and page numbers, and to preserve pre-existing fullscreen state on exit.
- **Accessibility — WCAG 2.1 AA (Phase 4.5):** added `useFocusTrap` (Tab cycling, `Escape` dismiss, focus restore) and `role="dialog"` / `aria-modal="true"` / `aria-labelledby` to `AboutVersionModal`, `InstallAppModal`, `PageTextModal`, `SignatureModal`, `StampModal`, `ConfirmDialogHost`, and `PasswordModal`; fixed ARIA landmark/tab nesting in `AppMenuBar` (`<nav>`) and `DocumentTabsBar` (sibling `role="tab"` and close button), improved `StatusBar` contrast, made the scrollable `<main>` viewport keyboard-focusable, and added `tests/e2e/accessibility.spec.ts` powered by `@axe-core/playwright`.
- **Password-protected PDFs (Phase 4.6):** switched `pdf-lib` alias to `@cantoo/pdf-lib@2.11.1` per `docs/adr/0001-pdf-lib-or-maintained-fork.md` (stays lazy-loaded, no impact on initial JS budget), added bilingual `PasswordModal` (show/hide toggle, wrong-password feedback, passwords kept strictly in RAM and never written to Recent Files), prompt on PDF.js `PasswordException`, and save decrypted/unlocked copies automatically when saving (`tests/e2e/password-pdf.spec.ts`, `tests/fixtures/password-protected.pdf`).
- **Native Desktop App — Tauri v2 (Phase 5):** documented choice in `docs/adr/0002-tauri-v2-vs-electron.md`, implemented `TauriPlatform` (`src/platform/tauri.ts`, `kind: 'tauri'`, zero bundle impact via `window.__TAURI_INTERNALS__.invoke`) with unit tests, scaffolded `src-tauri/` (`Cargo.toml`, `tauri.conf.json`, least-privilege `capabilities/default.json`, Rust backend with mutex-guarded `.pdf` allowlist, atomic size-verified writes, native open/save dialogs, single-instance `.pdf` forwarding, and window state), and extended `scripts/generate-icons.mjs` to generate `src-tauri/icons/`.
- **Coverage Gates & Cross-Platform Release CI (Phase 6):** installed `@vitest/coverage-v8`, added `npm run test:coverage` with regression thresholds on `src/services/` and `src/state/`, wired `format:check` and `test:coverage` into `.github/workflows/ci.yml`, and upgraded `.github/workflows/release.yml` with a `desktop-build` matrix (`windows-latest`, `macos-latest`, `ubuntu-22.04`) via `tauri-apps/tauri-action` with macOS signing/notarization when the Apple secrets are configured (Windows installers are unsigned; see `docs/desktop-signing-updates.md`).
- **Mobile PWA Experience & Store-Ready Architecture:** extended `PlatformAdapter` (`kind: 'mobile-native'`, `canShareFiles()`, `shareFile()`) so future App Store / Google Play wrappers (Capacitor or Tauri Mobile) plug in with zero UI rewrites; added native iOS/Android PDF Share Sheet integration (`Web Share API Level 2` — WhatsApp, Mail, AirDrop, "Save to Files") in the toolbar, File menu, and Tools sheet; added smooth two-finger vector `Pinch-to-Zoom` (`pinchScale` in `useViewport.ts`), iOS `viewport-fit=cover` + `safe-area-inset-*` padding, full-screen mobile Tools sheet with Back button, standalone PWA install-prompt auto-hide (`isStandalonePwa()`), CDN security/caching `public/_headers`, manual GitHub Pages deploy workflow (`.github/workflows/deploy-pages.yml`), and `docs/mobile.md` (`tests/e2e/mobile-pwa.spec.ts`).
- Keyboard: Ctrl+F opens the search bar with the cursor in it; Ctrl+P prints the edited document; Ctrl+= / Ctrl+- /
  Ctrl+0 zoom and fit the width; Ctrl+Tab / Ctrl+W switch and close files; Ctrl+Shift+Z redoes.
- Undo / redo now covers page operations (rotate, delete, duplicate, move, insert blank, merge), form field
  values, and dragging / resizing / typing in annotations (one step per gesture, not per mouse move). Undo and
  redo buttons also appear in the Pages tab. Undoing every change clears the "unsaved" dot.
- `LICENSE` (Apache-2.0) and the `license` field in `package.json`: the source is now legally open source.

### Changed

- Internal working notes (plan, handoff, benchmark, old launchers) are no longer part of the repository.
- Desktop: `src-tauri/Cargo.lock` is now committed, so the native builds use the same Rust dependency versions every time.
- **Visual identity & rebrand to ستوديو نمط (Namat Studio):** imported `docs/brand/` assets, replaced the app icon with the outlined vector **Namat PDF** icon (`public/icon.svg`, regenerated `.ico`, PWA PNGs, and Apple touch icon), applied the shared Studio surface palette (`#FAF9F6` / `#FFFFFF` light, `#0B0C0F` / `#14161D` dark, `#111318` chrome ink, Signature Crimson `#E11D48` and Studio Emerald `#059669`), and updated branding across the UI, manifest, service worker (`namat-studio-*`), PDF metadata, launchers (`Namat-Studio-Mac.command`), docs, and release workflow (with automatic fallback for legacy `uts_pdf_*` settings).
- Internal: extracted `useAppActions` (menu actions, toolbar actions, shortcut dispatcher), shrinking `src/App.tsx` to **299 lines** (down from 3,339; Phase 1.3 complete), and added Prettier formatting (`npm run format` / `npm run format:check`).
- The arrow keys now follow the reading direction: in the English interface the right arrow goes to the next
  page (in Arabic it is still the left arrow).
- Internal: interface state (language, menus, dialogs, view options) moved from `App.tsx` into a small
  Zustand store; no change in behaviour.
- Internal: annotation, form-field and undo/redo actions moved from `App.tsx` into the
  `useAnnotationActions` hook, the open documents / tabs / search into `useDocumentSession` and `useSearch`, and the
  main work area and all dialogs into the `WorkspaceMain` and `ModalsHost` components
  (`App.tsx` ends at 299 lines, down from 3,339); no change in behaviour.

### Fixed

- Search result text was cut at the wrong place in Arabic text with diacritics or letter variants (alef forms, teh
  marbuta); the matched word is now cut out exactly as written in the file.
- Smoother page navigation on large files (prioritized render queue), page badge reads `7 / 20`, and the Tools drawer buttons no longer overflow.
- Switching back to another document tab now restores the exact page you left it on instead of jumping to the top.
- Adding a blank page at the end of a document now opens that newly inserted page instead of clamping to the previous page count.
- **QA & 360° Team Audit fixes:**
  - **Privacy & Security:** password-protected PDFs no longer render plaintext page thumbnails or store decrypted bytes/edits in `Recent Files` IndexedDB after page mutations — reopening from Recent Files always prompts for the password.
  - **PDF Engine:** page operations (`loadDocForPageOp`) and `handleExtractPages` now pass the active password cleanly and add defensive error handling for merge failures.
  - **Tauri v2 Desktop & DevOps:** `handleTriggerOpenFilePicker` and `useSaveActions` now preserve and update `desktopFilePath` (`fullPath`) across native Open and Save As dialogs; Web/Tauri CSP now permits Tauri's `ipc:` / `http://ipc.localhost` bridge while blocking all external hosts; `scripts/generate-icons.mjs` now builds Apple Retina `src-tauri/icons/icon.icns` (`16..1024px`) for macOS `.dmg`/`.app` releases.
  - **Brand, Accessibility & Docs:** outlined «نمط» wordmark paths across all 5 `docs/brand/namat-studio/*.svg` assets; fixed WCAG 2.1 AA contrast across toolbar, modals (`AboutVersionModal`), `PageOrganizerView`, and `PresentationModeModal`; added bilingual `aria-label`/`title` to shape buttons; updated `README.md` and `THIRD_PARTY_NOTICES.md`.

## [2.1.0] - 2026-12-17

### Security

- Windows desktop host: any website open in another browser tab could read any file on the PC and
  overwrite `.pdf` files while the app was running. The host now requires a per-run token, checks
  `Host`/`Origin`, sends no CORS headers, serves only files inside `dist/`, accepts only `.pdf`
  files, and overwrites only files that were opened through it (atomically).
- PDF.js runs with `isEvalSupported: false`.
- Updated Vite to a patched version.

### Changed

- The README now says honestly where each platform stands (Windows host, desktop Chrome/Edge, macOS launcher, other browsers as a PWA that downloads the edited copy) and how to run the tests. Every `any` in the code and tests was replaced with a real type, and ESLint now rejects new ones.
- App updates no longer switch the open page underneath you: a banner offers "Update now" (disabled
  while there are unsaved changes) and only that page reloads. The previous version's files are kept
  so other open windows keep working until they are reloaded.
- Faster start-up: the JavaScript needed to open a file is about half the size (388 KB → 191 KB
  compressed). The PDF editing library and the dialogs (signature, stamp, presentation, page text,
  page organizer, tools) are downloaded the first time they are used, and still work offline.
- Long documents stay light: only pages near the viewport are drawn and the others free their memory
  (a 300-page file used ~1 GB after scrolling through it, now a few MB). Sidebar thumbnails are drawn
  when they come into view instead of all at once, and the text index for search is built in the
  background in small steps.
- "Recent files" no longer reads every stored PDF when the start screen opens, and turning pages no
  longer rewrites the whole PDF in the browser database (existing recent files are migrated
  automatically).

### Fixed

- The offline cache was never renamed between versions (the version number was injected into a comment
  instead of the code), so old files piled up. Caches now follow the build, the build fails if the
  injection ever breaks again, and a half-downloaded update can no longer be activated.
- Rotating, deleting or reordering pages, switching tabs and closing a file now release the previous
  document from memory instead of keeping every old copy alive until the tab is closed; the print
  preview's temporary link is released too.
- Saving over the original more than once no longer stamps the watermark, page numbers and form
  values on top of themselves, and no longer discards annotations and undo history.
- A plain browser no longer polls a non-existent desktop host API every second.
- Arrows can point in any direction (they were always drawn left to right whatever you dragged), and
  the arrow on screen and in the saved PDF now look the same.
- Moving, resizing or duplicating a pen stroke, highlighter stroke or arrow moves the drawing itself;
  before, only its selection box moved and the drawing stayed where it was (a duplicate sat exactly on
  top of the original). Rotating a page also turns arrows saved by older versions correctly.
- Text boxes and sticky notes now wrap, align and clip in the saved PDF exactly as on screen: long text
  used to run out of its box as a single line, English notes were always right-aligned, and Arabic
  text direction was decided by any Arabic letter instead of the first letter.
- Merging a PDF that contains a form now brings its fields along: they were lost, so the merged
  pages showed empty, unfillable boxes. Extracting pages now keeps the annotations, filled form
  fields, watermark and page numbers on those pages; before, the extracted file had the bare pages.
- "Recent files": two different PDFs with the same name (`scan.pdf`, `document.pdf`...) no longer
  overwrite each other in the list, and opening the same file again no longer adds a duplicate. Each
  file is identified by a fingerprint of its content (or its path in the desktop app), and renaming it
  with "Save as" keeps the same entry. The app also asks the browser once not to evict the stored
  files when disk space runs low.
- Pages turned 90° or 270° (scanned documents, or after using "Rotate") saved their edits turned
  upside down and on the opposite side of the page: a rectangle at the top-left landed at the
  bottom-right. Annotations, form values, watermark and page numbers now land where they were drawn on
  all four orientations.
- Extracted pages are now a new document: page numbers and the watermark run from 1 to the new page
  count ("1 / 3") instead of keeping the old numbers ("5 / 20").
- A sticky note showed "Note" as its header on screen but the saved PDF printed its stored title
  ("Important Note"); both now show the same title.
- On laptop-sized windows (up to ~1,450 px wide) the first editing tools (Select, Pan, Text…) were
  cut off by the mode buttons and could not be clicked or scrolled to; the tool strip now scrolls
  from its edge when it overflows.

### Added

- Release automation: pushing a version tag builds, tests and checks the web version and prepares a draft
  release with a zip, SHA-256 sums, a software bill of materials (SBOM) and a signed build-provenance
  attestation, using the notes from this file (see `docs/releasing.md`).
- Safer saving: before anything is written, the new PDF is re-opened and checked (valid header, end
  marker, same page count). If it is not sound, nothing is saved and the original is left alone. After
  writing in place the file size is read back, and a mismatch is reported as an error instead of
  "saved". The Windows host also refuses a PDF that is missing its end marker and checks the temporary
  file's size before it replaces your file.
- Unsaved-changes guard: a dot on tabs with unsaved work, a confirmation before closing such a tab,
  and the browser's "leave site?" warning when closing the window.
- Arabic fonts (Cairo, Tajawal) are bundled with the app instead of loaded from Google Fonts; the app
  makes no third-party requests and a strict Content-Security-Policy blocks them.
- End-to-end tests (Playwright) and a security test for the desktop host, both run in CI.
- ESLint, Dependabot, CodeQL.
- `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `THIRD_PARTY_NOTICES.md`, issue and
  pull request templates.

## [2.0.0]

- Initial public release.
