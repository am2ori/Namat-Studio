# Namat PDF tried as a person would use it

The phone page (`dist-mobile`) in Chromium with touch and the stand-in for the phone's own part, from `claude/busy-bell-kwfqwb` (`cff7022`, later `16f65f8`). Saved files were judged with qpdf, pdftotext, pdftoppm, mutool, pdfinfo and pdfsig. The trying changed nothing in `src/`; some of the faults were mended afterwards on the same branch.

The tests in `tests/mobile/try/` need tools that are not part of the project and are left out of the normal run:

```
npx vite build --config vite.mobile.config.ts
npx playwright test -c tests/mobile/try/playwright.config.ts --trace off    # needs qpdf and poppler
```

## What the app changes that nobody asked it to

Tried with two files that have the things below (`tests/shared/theirs-a.pdf`, `theirs-b.pdf`), a signed copy and a
copy marked as PDF 2.0, each written by the app and compared with what went in. The desktop uses the same writer; only
the phone page was run.

**Open, add a mark, save** and **open, turn, save** keep: PDF version, author and creation date, the XMP record, a custom
info entry, bookmarks, page labels, named destinations, links, layers and which are off, attachments, comments,
highlights, replies and popups, fields with their scripts, tooltips and order of calculation, document scripts, open
action, viewer preferences, page layout and mode, language, output intent, tags, all page boxes, tab order, thumbnails.
Title, subject, keywords and creator stay, and only the producer is written. A signed file is asked about first.

**"Extract pages"** and **"Merge a file"** keep layers and which are off, links and bookmarks (a link that went by a name
now points at its page), page labels and form fields; a merged file also keeps the second file's attachments. Still left
behind: from extracted pages the attachments, XMP, dates, custom info, tags, viewer settings (but the reading direction),
document scripts and output intent; from the second file of a merge its tags and document scripts. A signature of the second file stays
as what it shows. Extracted pages list only the pictures and fonts they name; a page whose content cannot be read keeps
the whole list.

## Files of 2.2.6 in the new version

Made by the writer of the tag `v2.2.6`: every kind of mark, watermark and page numbers, a filled form, a password, and a
file of another program with a mark and a changed field. Each opened, marked and saved three times over: every mark comes
back and can be changed, every answer is there (and now shows in other programs too), the password stays, and from the
first save to the third only the new check mark is added (same fonts, pictures, streams and attachments). The same three
saves of `theirs-a.pdf` lose nothing but the name of the producer. Pictures that 2.2.6 drew stretched to their box are
now drawn as its screen showed them.

Tried besides, files of 2.2.6 changed in the new version: every mark deleted leaves a clean page (watermark and page
numbers too when switched off), answers changed, emptied, unticked and chosen again are what the file then says, and a
file with our marks keeps everything visible in its "Smaller file" copy, where marks are drawing and no longer marks.
"Merge a file" with a second file that has a watermark or page numbers keeps its marks as drawing.

## The computer page against 2.2.6

Both built and served (the tag in a folder of its own), used with mouse and keyboard, mostly in English: forms and their
Tab order, a text box, page buttons pressed quickly, merge with undo and redo, document properties, passwords, a signed
file, search, two files of one name, 600 pages. Two things were worse and are mended: keys after Tab moved and removed a mark while reading, and the hint of a tall empty
field read "Type" alone.

Then the rest, beside 2.2.6: what is handed to the printer (a filled form, a file with every mark, one with a watermark
and page numbers), the ways of saving one by one, a note typed, stamp, signature and picture placed and dragged, copy
text, the slideshow, and the round again in Arabic. Nothing worse; the printed form now keeps its boxes and its second
line. To judge: a new stamp, signature and picture all land in the middle of what is on the screen, so one covers the
last until it is dragged away. Extract and "Merge a file" are left: they are being rebuilt.

## Last look at passwords, order and signatures (`35fc873`)

Phone (360 px) and computer, both languages. Held: one and several files that ask, wrong password, Cancel and Escape
(nothing is merged), a damaged second file, an owner's password alone (not asked), a file locked by this app with its
marks, a locked document still locked after saving; typed order with Arabic digits, comma and overlaps; the word about no
password on extracted pages, modified, final and lighter copy and nowhere else; long messages whole, gone after 6 s; a
day's round on the computer. Wrong, worst first:

| How bad       | Steps → came                                                                                                                                                                                   | Test                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Shown, unsaid | Open a file without a password, "Merge a file" with one that has one. The dialog says "Saving the file keeps its password"; after saving, **the pages open without any**, and nothing says so. | `locked-merge.spec.ts` |
| Not seen      | Phone: open a file with a password, add a signed file. The word about its signature is replaced at once by "the app does not keep your changes".                                               | `locked-merge.spec.ts` |
| Looks wrong   | Phone, Arabic, "Smaller file": the line under the button reads "MB → 746 KB (88%) 5.8".                                                                                                        |                        |
| Small         | A damaged file among several: "Could not merge file" does not say which. Extract "5-3, 2" gives page 2 alone without a word (as in 2.2.6).                                                     |                        |

## Mended since

The apps as the stores would see them: [review.md](review.md).

- A filled form is no longer blank elsewhere (forms from LibreOffice, reportlab and made by hand, with an XFA part, on an offset page). Tried again on phone and tablet: pypdf reads every answer, poppler and mutool show them, an answer changed by another program is shown and kept, and the final copy keeps the boxes.
- Answers cut on turned pages, calculated totals, lists that take several answers, one field with several boxes; the
  answers of a 2.2.6 file whose pages another program changed; "Smaller file" and the protected copy turning the form
  into drawing.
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
