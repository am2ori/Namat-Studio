# Interface of the phone and tablet apps

Code: `src/mobile/`. Start: `src/mobile/main.tsx`, built by `vite.mobile.config.ts` into `dist-mobile/`.

```
npm run dev:mobile          # in a browser; there is no native part and the browser's fallback is used
npm run mobile:pictures     # pictures of the main screens in controls-report/mobile/ (not in git)
npm run test:mobile         # builds, runs check:mobile-page, then tests/mobile/ (about 2 minutes)
npm run check:mobile-page   # after build:mobile: no file input and none of the words in dist-mobile/
```

## What was decided, and why

- **Same functions, own surroundings.** The hooks of the desktop do all the work. The pages are the desktop's
  `PdfPageWorkspace`; its optional `touch` property changes how it behaves under fingers. The slideshow is the desktop's
  too, with its own row of controls (`dock`). Left out, both behave as before.
- **Fingers and pens** (`useGestures.ts`): the listeners sit on the reading area and keep events from the page layers.
  A pen draws; once one was seen, a finger only scrolls. Without one, one finger draws and two scroll or zoom. Text and
  notes are placed when the finger is lifted, so that scrolling places nothing. While reading, marks cannot be moved.
- **Wide or narrow** is decided by the window alone (`useLayout.ts`): at least 700 by 500 gets the page pictures at the
  side and sheets as a column beside the page.
- **Going back** (`back.ts`): one list of what is open. It is given to `getPlatform().mobile` (`onBack`,
  `setCanGoBack`); Escape does the same with a keyboard. Going back to the files never closes a document.
- **Pictures** come from `mobile.pickImage`; PDF files, also those merged in, from `openFiles`. File fields exist only in
  the development server (`import.meta.env.DEV`).
- Several chosen pages are turned, copied or deleted in one undo step (`usePageBatch.ts`).
- A phone on its side (lower than 480, wider than high) has the tools beside the page, and a sheet takes their place
  beside it.
- Signatures go into the app's own files (`MobileShell.keep`, one key each and one for their order, `signatureStore.ts`; `signatureList.ts` writes nothing before the kept ones were read); those in the web
  view's storage are moved once.
- "Recent files" keeps no copy of a file that can be opened again by its reference (`contentInFile`), except while
  changed pages are not saved. Such an entry stays when its file cannot be reached just now.
  Its unsaved marks then have no content to stand on, so the draft mirror must send the bytes of **every** document with
  unsaved edits, also where the entry keeps none (`MirroredEntry.bytes` is the content on the screen).
- A document is read from the app's own copy in parts (`services/nativeCopy.ts`, `rangeTransport.ts`); the whole is read
  only to change pages, save, share, print or export, and when the file holds edits of this app. A copy is released when
  no tab, undo step or saved state stands on it. Over 20 MB the text of the pages is read only when search or "copy text"
  asks for it, because reading it also reads the pictures of a scan.
  Android answers a request for a part with everything up to the end of the file, so `readPart` takes the part from the
  stream and stops the rest. Never take in the whole answer: a scan of 150 MB then used over 3 GB and did not open.
  **Known limit:** after a search on a large scan, the whole file is in the PDF.js worker until the document is closed
  or changed.
- Recent files are kept as blobs in Chromium only (`keepsBlobs`): in WebKit a kept blob can become unreadable. To be
  lifted per engine after writing 50 and 300 MB, restarting and reading back.
- Pictures are drawn anew before use (`services/cleanPicture.ts`, also on the desktop).
- The page number fades in the continuous view while nothing scrolls; a keyboard and a screen reader still reach it.
- Once a pen was seen, the tool's settings offer "Draw with the finger".
- The only addresses are the product's privacy and support pages (`links.ts`). The pages are in `site/`; whether they
  answer at those addresses is for the store gate to check, not tried here. Nobody
  is named as author: `src/version.ts` leaves author and website out of this build.
- PDF.js has a file input in a tool the app does not use; `vite.mobile.config.ts` makes it a hidden field and fails the
  build if PDF.js changes there.
- A sheet ignores a click whose press did not begin on it: the tap that opens it would otherwise press something in it.
- While a document is on its way (`services/opening.ts`) the start shows a card with its name and the reader says
  "Opening…" under the title: from `documentComing`, a pending `takeWaiting` or `reopen`, and the page's own opening.
  Only after 300 ms (1000 while there is no name, as at every start), read out once, without a percentage. A save
  that is running is said before it.
- Saving says where the file went from the `SaveResult` of the platform (`overwrite`, `picker` with its name,
  `download`). The Android and iPhone adapters should return the same.
- Appearance follows the system until chosen, and is kept in `localStorage` (`namat_mobile_theme`).

## What the tests prove

`layout.spec.ts`: every screen and sheet at 360x640, 390x844, 844x390, 768x1024, 1280x800 and 360x640 with a 200 %
font, Arabic and English: controls at least 48x48 with 8 between, none outside the width or over another, nothing to
push sideways, no words cut off, axe (WCAG 2.1 AA and best practices) without findings. Dark: files, reader, "more".
Not measured: what lies on the page itself (form fields, links, marks) is as large as the document made it; fields can
also be filled from "Form fields". File names are shortened in the top bar and shown whole elsewhere.

`look.spec.ts` holds single rules of the look. `functions.spec.ts` uses every function and checks the result (saved files are read back). `gestures.spec.ts` uses real
touch events. `words.spec.ts` looks for names of other systems in our own part of the build;
`scripts/check-mobile-page.mjs` is the wider check of the whole page.

## Memory and time of large files

The page process in desktop Chromium, not a phone (MB, empty page of about 115 included; noise scans, median of three
runs, `e4f358d` against the state before reading in parts):

| File  | Held after opening | Peak opening | Peak saving | Peak turning a page | Seconds to open |
| ----- | ------------------ | ------------ | ----------- | ------------------- | --------------- |
| 50 MB | 350 → 267          | 374 → 291    | 641 → 640   | 719 → 659           | 0.9 → 0.9       |
| 150   | 554 → 300          | 582 → 478    | 1121 → 898  | 1321 → 903          | 2.4 → 1.3       |
| 300   | 863 → 337          | 907 → 687    | 1864 → 1646 | 2621 → 1967         | 4.2 → 1.9       |

With the PDF writer in a worker of its own (phones only, `services/writerHost.ts`), ended after each job, the peaks fall
again (medians, same files): saving 626 → 497, 922 → 771 and 1639 → 1259 MB; turning a page 675 → 609, 1297 → 1015 and
2267 → 1661 MB. The time to save is as before. A job whose arrays are under 20 MB together stays in the page (`WORKER_FROM`), and so
does one whose worker says nothing for 10 seconds (`READY_WITHIN_MS`). All these figures are desktop Chromium with the
stand-in: they say nothing about Android's answers to a `Range` request, whether a module worker starts in the system web
views, or WebKit.

"Smaller file" on the 50 MB scan (to 20 MB, medians of three runs), with its pictures shrunk in the page (`e87b652`)
and in the worker: peak 459 → 484 MB, 4.4 s both times. The worker does not lower the peak of this job at this size;
what it does is keep the job out of the page. Larger files were not measured.

Saving takes a little longer (300 MB: 18.8 → 19.9 s), because the file is read for it. On a phone each part goes through
the app, so the time to open has to be measured there. These figures did not show the fault with
Android's long answers either: only the measurement on devices counts for the limits.

## Words in the file

Typed text, notes and stamps are pictures in the saved file; their words lie under them as text that is not painted
(`services/hiddenText.ts`), and in a final copy the words of filled fields too. Not the watermark or page numbers: a
search for one of their words would find every page. A cover ("whiteout") hides what lies under it from the eye only:
text under it stays in the file. PDF.js and poppler give right-to-left lines as typed; MuPDF prints them reversed, as
it does with other PDFs.

## Large files

Reading has no limit. What writes the whole file anew may fail on a large one, so the person is told once, at the first
change, that saving may not succeed (`mobile/useLargeFileNotice.ts`). Nothing is refused. The limits
(`services/sizeLimit.ts`) go by the memory the native side reports (`deviceMemory`), rounded to the nearest GB:

| Memory of the device | Large from |
| -------------------- | ---------- |
| up to 2 GB           | 100 MB     |
| 3 GB                 | 200 MB     |
| 4 GB                 | 300 MB     |
| 6 GB and more        | 500 MB     |
| not said             | 150 MB     |

Measured peaks of the page's process while saving, Android emulators, three rounds: 50 MB up to 294 MB, 150 MB 630,
300 MB 1114, 500 MB 1701. 300 MB was saved with 2, 3 and 4 GB; 500 MB was ended with 2 GB, and once in three rounds
with 3 GB. iPhone simulator: 300 MB saved, peak 1197 MB. The limits are set lower, as real phones run other apps too.
No real device was measured.

## Open, and not tried

- "Back", links, the picture picker and the kept signatures go through `MobileShell` (`mobileNative.ts`). Here they are
  tried against the stand-in; the apps' own tests try them against the real native parts.
- **Nothing was run on a phone or tablet**, only in Chromium with touch. Above all: a real pen and palm, the on-screen
  keyboard (`--kb` in `useLayout.ts`), safe areas and notches, long press on iPhone, text selection with its handles,
  screen readers (TalkBack, VoiceOver), and the system's large font (the test enlarges the root size instead).
- The 200 % test enlarges what is measured in `rem`. A web view that enlarges text alone may behave differently.
- Under fingers a pinch starts to count after two fingers moved apart by 24 px while a drawing tool is chosen.
- The picture and word checks do not look into libraries or licence texts: PDF.js names "Windows" three times. That is
  for the store gate.
- The tests run the shipped page against a stand-in for the native part (`tests/mobile/native-stand-in.mjs`), through
  `mobileNative.ts`. `native.spec.ts` holds what only a phone can do or get wrong. The real native part is not exercised
  here.
