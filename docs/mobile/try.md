# Namat PDF tried as a person would use it

The phone page (`dist-mobile`) in Chromium with touch and the stand-in for the phone's own part, from `claude/busy-bell-kwfqwb` (`cff7022`, later `16f65f8`). Saved files were judged with qpdf, pdftotext, pdftoppm, mutool, pdfinfo and pdfsig. The trying changed nothing in `src/`; some of the faults were mended afterwards on the same branch.

The faults left open have a failing test in `tests/mobile/try/`, left out of the normal run:

```
npx vite build --config vite.mobile.config.ts
npx playwright test -c tests/mobile/try/playwright.config.ts --trace off    # needs qpdf and poppler
```

## Still open

| How bad    | Steps → expected → what came                                                                                                                                                                                                                                                                                                                                                                                              | Where                                                                                                             | Desktop | Test                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------- | --------------------------- |
| Wrong file | Form on a page with `/Rotate 90`, fields with no turn of their own: fill and Save. Came: **the answers are cut** ("07/04/2026" shows as "07/04/2", also a read-only one), and the app says a short text is too long. Other programs write them along the page, in full.                                                                                                                                                   | writer and page overlay draw along the turned view                                                                | code    | `forms-hard.spec.ts`        |
| Wrong file | Calculated field (product of two others, total 12): fill 5 and 6, Save. **The total stays 12** and nothing is said.                                                                                                                                                                                                                                                                                                       | scripts are not run                                                                                               | code    | `forms-hard.spec.ts`        |
| Wrong file | List that takes several, with two chosen: only one is shown and can be chosen; after a save the page and the final copy **draw only the first**.                                                                                                                                                                                                                                                                          | `pdfEngine.ts`, `FormsSheet`: one value                                                                           | code    | `forms-hard.spec.ts`        |
| Wrong file | One field with two boxes: typing in one leaves the other with the old words on screen; the file has one answer in both.                                                                                                                                                                                                                                                                                                   | a value is kept for each box                                                                                      | code    | `forms-hard.spec.ts`        |
| Work lost  | Fill a form in **2.2.6** and save. In another program add a page in front, or put a file saved here behind it (qpdf). Open it here. Expected: the answers in the boxes. Came: **the boxes are empty** (the words show through them from the page below), and after any change and Save the answers are in neither the boxes nor the attached data; other programs show empty boxes. The app speaks of marks, not answers. | a 2.2.6 file whose pages do not match its data is taken "as seen", and its answers were never in the boxes        | code    | `changed-elsewhere.spec.ts` |
| Wrong file | Type an Arabic line with a Latin word and a number behind it ("ISO 9001", "iPhone 15", "ABC-12"), Save. The page shows it right. Came: **other programs read "9001 ISO" and "12-ABC"**, so a search there finds nothing.                                                                                                                                                                                                  | `visualOrder.ts`: a number after Latin in a right-to-left line, and what stands between them, belong to the Latin | code    | `words-order.spec.ts`       |

## What the app changes that nobody asked it to

Tried with two files that have the things below (`tests/mobile/try/theirs-a.pdf`, `theirs-b.pdf`), a signed copy and a
copy marked as PDF 2.0, each written by the app and compared with what went in. The desktop uses the same writer; only
the phone page was run. Failing tests: `keeps.spec.ts`.

**Open, add a mark, save** and **open, turn, save** keep: PDF version, author and creation date, the XMP record, a custom
info entry, bookmarks, page labels, named destinations, links, layers and which are off, attachments, comments,
highlights, replies and popups, fields with their scripts, tooltips and order of calculation, document scripts, open
action, viewer preferences, page layout and mode, language, output intent, tags, all page boxes, tab order, thumbnails.
They replace **title, subject, keywords, creator and producer** (the title with the file name; being mended). A signed
file is asked about first.

| What the person did | What goes                                                                                                                                                                                                                                                                              | Told? | Would a person miss it                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------- |
| "Extract pages"     | A **layer that is off is shown**. The form is no longer a form (answers become drawing). Bookmarks, page labels, named destinations (links by name go nowhere), attachments, XMP, title, author, dates, custom info, language, tags, viewer settings, document scripts, output intent. | No    | Yes: hidden words appear, the form, the links, the bookmarks    |
| "Merge a file"      | Of the **second file**: a layer that is off is shown; bookmarks, attachments, named destinations (its links by name and to its pages go nowhere), its totals are no longer calculated, tags, document scripts. Page labels run on from the first file.                                 | No    | Yes: hidden words appear, links, bookmarks, attachments, totals |
| "Smaller file"      | **The form is no longer a form**: every field becomes drawing. The panel says "Text and drawings are not touched".                                                                                                                                                                     | No    | Yes: the copy cannot be filled in or changed                    |

## Mended since

The apps as the stores would see them: [review.md](review.md).

- A filled form is no longer blank elsewhere (forms from LibreOffice, reportlab and made by hand, with an XFA part, on an offset page). Tried again on phone and tablet: pypdf reads every answer, poppler and mutool show them, an answer changed by another program is shown and kept, and the final copy keeps the boxes.
- Marks on pages whose boxes do not begin at 0,0; a signed file written over without a word; permissions lost with a password; a page 5 m wide.
- Two pages deleted by a double "Delete"; a ✗ added by a double "Done"; "Duplicate", "Blank page", "Check mark" and "Date" doing it twice.
- Marks moving to other pages after another program changed the pages.
- Marks of the second file erased when two files saved here were put together, in another program or with "Merge a file" (also in 2.2.6). Tried with qpdf (either file first), pypdf and mutool, current and 2.2.6 files on either side, forms in both: nothing drawn is lost.
- Typed words and the words of stamps were pictures only. Tried with pdftotext and mutool on turned and cropped pages: every word lies on its ink, and three saves add no font, picture or stream. (mutool gives Arabic in the order it stands on the page, as it does for a browser's own PDF.)
- Text cut off in a text box and lines breaking differently in the file; "go to page" landing on another page on tablets; "Page by page" and back losing the place.
- Marks could not be reached with a screen reader; search saying "No results" while still reading; choices of one group with one name; tools over each other in large text; editing going on in a document that had just arrived; Arabic digits in an English stamp; an empty file said to be missing; two files of one name looking the same.

## What went well

- **Contract** (four layouts, both languages, light and dark): three Arabic lines and one English with numbers and a date, signature, save as a copy, share. Arabic joined, in the right order and where it was put (picture of the page); qpdf clean.
- **Forms**: inside the app, values come back on opening again and can be changed.
- **Changed elsewhere and opened again**: a comment or a drawing added by another program stays.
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
- A saved copy of a file without ".pdf" in its name has none either.

## Not tried

- No phone or tablet: no real pen or palm, on-screen keyboard, notch, long press on iPhone, text selection handles, TalkBack or VoiceOver, system font size (the root size was enlarged instead), real share sheet, printer, memory of a weak phone.
- The native part of Android and iPhone (the stand-in only).
- Test files of other projects: every difficult file was made here.
- A signature from a real signing program (one made with a test certificate).
- The picture choice for a signature, the slideshow, and "nothing told by colour alone" beyond looking at the pictures.
- Not every task in every one of the 16 combinations of language, size, direction and theme: each ran in two to four of them.
