# Namat PDF tried as a person would use it

The phone page (`dist-mobile`) in Chromium with touch and the stand-in for the phone's own part, from `claude/busy-bell-kwfqwb` (`cff7022`). Saved files were judged with qpdf, pdftotext, pdftoppm, mutool, pdfinfo and pdfsig. `src/` was not changed.

Each fault below has a failing test in `tests/mobile/try/` (22 in all), unless it says otherwise. They are left out of the normal run:

```
npx vite build --config vite.mobile.config.ts
npx playwright test -c tests/mobile/try/playwright.config.ts --trace off    # needs qpdf and poppler
```

A test moves out of `try/` once its fault is mended.

"Desktop" says whether the desktop page has the fault too: **run** means seen there, **code** means the same code does it but it was not run there.

## Faults, worst first

| # | How bad | Steps → expected → what came | Where | Desktop | Test |
|---|---|---|---|---|---|
| 1 | Wrong file | Fill a form (text, tick, radio, choice, list), Save or Share. Expected: the answers in the form. Came: **every field is empty** in poppler, mutool and pypdf (`/V` none). Only this app shows them, from its own attached data. | `pdfWriter.ts` `exportPdfBytes`, editable mode: values are drawn as a picture under the widgets; `/V` and appearances are never written | yes, run | `form.spec.ts` |
| 2 | Wrong file | Page whose crop box or media box does not start at 0,0; put a mark in the middle, Save. Crop box: it lands at 0.41,0.60 instead of 0.50,0.50. Media box at 1000,-500: **the mark is not on the page at all**. | `pdfWriter.ts`: the overlay is drawn at `x:0, y:0` with `page.getSize()` | yes, run | `saved-file.spec.ts` |
| 3 | Work lost | Pages → Select → choose page 2 of 4 → press Delete twice quickly (40–150 ms). **Pages 2 and 3 are deleted**; page 3 was never chosen. The message says "Deleted pages: 1". | `PagesScreen.tsx` keeps `chosen` until the first delete is done; `usePageBatch.ts` `remove` runs twice | not there (another screen) | `double-press.spec.ts` |
| 4 | Wrong file | Tablet (both ways) or phone on its side, long file: "go to page" 150, or pick in Outline or in the search result list. The screen shows page 101 (97–119 by size) while the number says 150. "Rotate this page" then **turns page 150, not the page on screen**. Phone upright is fine. | The jump is made while the side sheet narrows the page area; closing it enlarges the pages and the scroll position in pixels stays (`ReaderScreen.tsx`, `ResizeObserver`) | not checked | `jump.spec.ts` |
| 5 | Wrong file | Text box: type a sentence of four lines, Done, Save. The box does not grow: **only two lines are on the page and in the file**, with no warning. | `PdfPageWorkspace.tsx` new text box (height 0.055); `pdfWriter.ts` `drawWrappedTextBlock` clips | yes, run | `text-box.spec.ts` |
| 6 | Wrong file | Open a certificate-signed file, add a mark, Save. **Written over the original without a word**; pdfsig: "Digest Mismatch". | No check for signatures before saving | yes, run | `saved-file.spec.ts` |
| 7 | Wrong file | Save a file that has a password, or make a "Password-protected copy". The result **forbids printing, copying and changing** (qpdf `P=-3904`), although the file opened allowed all. Nobody is told. | `protectPdfBytes` / saving of locked files: no permissions are passed on | yes, run | `saved-file.spec.ts` |
| 8 | Wrong file | In the text sheet press "Done" twice quickly, or "Place signature" twice. The second tap reaches the toolbar underneath and **puts a ✗ on the page**, over the signature. | The sheet closes on the first tap | not there | `double-press.spec.ts` |
| 9 | Wrong file | Type "ألفان وخمسمئة ريال (2,500) لا غير" in a text box on a phone. Screen breaks after "ريال", the file after "(2,500)". | Screen: fixed 4 px padding and a least font of 10 px (`PdfPageWorkspace.tsx`); file: page points | code | `text-box.spec.ts` |
| 10 | Cannot do it | Words typed on a page, stamps' words and filled values are pictures in the file: **pdftotext finds none**, other apps cannot search or copy them. | `pdfWriter.ts` overlay PNG | code | `text-box.spec.ts` |
| 11 | Cannot do it | A page about 5 m wide with one mark: Save → "Error saving PDF file" ("The input is not a PNG file"). The limit of phone web views, iPhone above all, is likely much lower: **not tried**. | Canvas of 2.5 × the page size | yes, run | `saved-file.spec.ts` |
| 12 | Cannot do it (screen reader, keyboard) | Put a stamp or signature on a page. The mark has no role, cannot be focused, and is named "stamp" / "signature" also in Arabic. It cannot be chosen, so not moved or deleted. | `PdfPageWorkspace.tsx`, the `data-annotation-id` element | code | `reach.spec.ts` |
| 13 | Wrong file | "Final flattened copy" (also "Modified copy", protected, smaller, extracted) of a form: **the boxes of fields, unticked boxes, circles and list entries disappear**; only values remain. | `pdfWriter.ts` flattened mode removes widgets without drawing their appearance | code | `small.spec.ts` |
| 14 | Ugly | Search in a long file says "No results" for a second or more, then finds the word. Also the count climbs (91, 388, 457) with no sign that it is still reading. | Search while the text is being read | code | `search.spec.ts` |
| 15 | Ugly (screen reader) | "Form fields": the choices of one radio group are all called "plan · Page 1". | `sheets/reader.tsx` `FormsSheet` | not there | `reach.spec.ts` |
| 16 | Ugly | 200 % text, phone on its side, editing: "Signature" and "Stamp" lie over each other; "Highlight" runs over its button. | `EditBars.tsx` side grid, 152 px wide | not there | `reach.spec.ts` |
| 17 | Ugly | While editing, a document arrives from another app: editing goes on in the **new** document and the top bar says only "Editing", no name. The typed words stay in the first one. | `MobileApp.tsx`, `ReaderScreen.tsx` header | not there | none (a choice to be made) |
| 18 | Ugly | English interface: the date inside a stamp is in Arabic digits ("APPROVED • ٠١/٠١/٢٠٢٧"). | `stamps.ts` passes no locale | code | `small.spec.ts` |
| 19 | Ugly | An empty (0 byte) file: "may have been moved or deleted, or you may not have permission". | message at opening | not checked | `small.spec.ts` |
| 20 | Ugly | Two files of the same name look the same in "Recent files" and in the open documents: nothing tells them apart. | – | not checked | none |

## What went well

- **Contract** (four layouts, both languages, light and dark): three Arabic lines and one English with numbers and a date, signature, save as a copy, share. Arabic joined, in the right order and where it was put (picture of the page); qpdf clean.
- **Forms**: inside the app, values come back on opening again and can be changed.
- **200-page lecture**: search finds Arabic with and without vowel signs, every alef, taa marbuta / haa, yaa / alef maqsura, kashida, both digit forms, any Latin case; highlights, pen and notes are where they were made; outline and text are kept in the saved file.
- **Pages**: merge, turn, move, delete, numbering, Arabic watermark; passwords in Arabic, over 200 characters, with spaces and emoji open with qpdf and in the app, and refuse a wrong one.
- **Five documents**, two with one name: each kept its own marks through switching, a killed page and "save and close".
- **Difficult files**: broken cross references, object streams, linearised, owner password only, AES-128, AES-256, RC4, attachments, layers, Arabic in a font that is not embedded, 1000 pages, turned pages (all four), odd names (long, Arabic, emoji, direction marks, dots) opened and saved. Cut-off files and a picture named `.pdf` are refused with a message.
- **Accidents**: put away while typing or drawing, or killed during a save: the work comes back. Full storage: says so and that the original is untouched. A file changed elsewhere is asked about. Undo and redo through marks and page changes.
- **Turning the device**: every sheet tried stayed open with what was typed or drawn.
- Buttons and sheets in the states tried: 48 px or more and named in both languages.

## Seen, and left to the owner to judge

- A file that opens for everybody but restricts printing or copying is saved with no restriction at all (said in a comment of `openUnlocked`, not to the person).
- An XFA form keeps its XFA part, so a program that shows XFA would not show marks made here. Not tried in such a program.
- "Merge a file" takes PDF files only: photos become pages one by one ("Blank page", then "Image").
- A quick second press on "Blank page", "Duplicate", "Check mark" or "Date" does it twice.
- A saved copy of a file without ".pdf" in its name has none either.

## Not tried

- No phone or tablet: no real pen or palm, on-screen keyboard, notch, long press on iPhone, text selection handles, TalkBack or VoiceOver, system font size (the root size was enlarged instead), real share sheet, printer, memory of a weak phone.
- The native part of Android and iPhone (the stand-in only).
- Test files of other projects: every difficult file was made here.
- A signature from a real signing program (one made with a test certificate).
- The picture choice for a signature, the slideshow, and "nothing told by colour alone" beyond looking at the pictures.
- Not every task in every one of the 16 combinations of language, size, direction and theme: each ran in two to four of them.
