# Last walk before the stores

The phone page in Chromium with touch and the stand-in for the phone's own part, not a device or emulator. Walked at
4140308: 360×740, 430×932, 834×1194 and 1194×834, Arabic and English; large letters on 320×568, 320×640 and 360×640.
Saved files were judged with qpdf, pdftotext, pdftoppm (poppler) and, for one file, PDFium. Nothing in `src/` was
changed by the walk. What the earlier documents list as known is left out.

The failing tests are in `tests/mobile/try/walk-*.spec.ts`:

```
npm run build:mobile
npx playwright test -c tests/mobile/try/playwright.config.ts walk- --trace off     # needs poppler
```

## Mended while the walk was on (9c2d6df)

Their tests pass there. Tried again in both languages: the question (also with the document still open), the pad after
"Type name" and "Picture", typed names, a stamp of one very long word, the watermark turned and not turned on a wide
page, and the previews on 320×568 with the largest letters. All whole.

- "Remove from the list" threw unsaved changes away without asking (`walk-remove-unsaved`).
  ![](trial-pictures/last-remove-unsaved.png)
- A long typed signature was cut off at both ends (`walk-typed-name-cut`). ![](trial-pictures/last-typed-signature.png)
- English interface: page numbers were written in Arabic (`walk-page-numbers-english`).
- The drawn signature could not be placed after looking at "Type name" (`walk-pad-tab`).

## Open: loses work or writes a wrong file

**1. "Rotate this page" turns a page that is not on the screen.** 360×740, four pages: pinch small, pinch large on a lower
page, do not scroll. Only page 2 is seen, the page number says "1 / 4", and More, "Rotate this page" turns page 1, which
is saved so. The message does say "Rotated page 1". Every time; also seen on a tablet. From reading the code: after a
zoom the place is held and the current page is not followed until someone scrolls. Test `walk-chip-after-pinch`.
![](trial-pictures/last-rotate-wrong-page.png)

## Open: stops or misleads

**2. The place is lost after opening another file.** 420 pages, at page 200: open another file, go back through the title
menu. The view is on page 133–158 while the number says 200. About 3 in 10 by hand on 834×1194, 1194×834 and 932×430,
never in 10 on 430×932; the test hits it every run. Switching between files already open was fine.
Test `walk-place-after-opening`.

**3. Largest letters, 320×568, Arabic: search finds a word one cannot see.** The five buttons of the reading bar stay
under the search row, 44 px of page are left and the found word is not in them. Every time.
Test `walk-search-no-room`. ![](trial-pictures/last-search-no-room.png)

**4. A highlight cannot keep a highlight colour after "Change colour".** The button goes through the four ink colours:
the first press turns a yellow highlight into a grey-black bar over the words, and yellow, green, pink and blue do not
come back (only "Undo"). Every time. Test `walk-highlight-colour`.

## Open: looks wrong

- A slanting highlight is a large oval in poppler (the reader of most Linux systems). The stroke on the page is right;
  poppler adds an appearance of its own because the annotation's is empty. PDFium shows it right. Every time.
  Test `walk-highlight-oval`. ![](trial-pictures/last-highlight-oval.png)
- A note on a page as narrow as a till receipt (226 pt): its title "Important Note" breaks in two and is cut at the top;
  in the file it runs a little over the note. Every time. Test `walk-note-title-narrow`.
- "Page as picture" in Arabic names the file "…-page-1.png". Test `walk-page-picture-name`.
- Largest letters, merging right after saving: the "Saved into…" message lies over the password question for a few
  seconds (seen, not repeated).

## Wording and taste (no test)

- An empty text box says "Click to type..." on a touch screen (`PdfPageWorkspace.tsx`).
- Arabic: the restored-file and clear-list messages call the app "البرنامج", elsewhere it is "التطبيق". The questions
  before deleting are headed only "Confirm", with a "Confirm" button; the clear-list sentence in English has no full
  stop.
- "Copy text" heads the choice between this page and all pages with "View".
- The lock of "read-only" is a faint picture that cannot be pressed; on night paper it is hard to see. The greyed
  buttons do not say why.
- A tall empty field of another program's form shows "Type here..." in very large letters.
- With four kept signatures on 360×740 the pad is below the fold.
- The Arabic ready stamps print an English second line.
- Arabic: the tool is "تظليل", the same action on selected text is "تمييز".
- A photographed signature keeps its paper: a white box hides the text under it.

## Held

- Comment and fill & sign tools: placed, chosen, moved, deleted, undone, redone and saved in both languages.
- Signature pad: a dot, smooth fast lines, a second finger draws nothing, a pen wins, an empty pad cannot be placed,
  closing mid-line and opening again, colours between lines, kept signatures.
- Wide pages: fit width, fit page, two pages, pinch to the end of the zoom and turning the device leave nothing to push
  sideways. The place is kept through panels, the Pages screen, turning unzoomed and switching between open files.
- Small pictures follow marks, answers, turns, moves, deleting and undo. The search mark goes with the search.
  Extracted pages are named in the language of the interface.
- Long notes and text boxes wrap as on the screen; text longer than the page is warned of; four-digit page numbers fit.
- Search finds Arabic with and without vowel marks; go to page; exports and copies leave "Unsaved changes" alone;
  "back" closes one layer at a time, from every depth tried.
- Forms, page actions, merge, extract, document details, protected copy, passwords, a damaged file, 420 pages.
- On tablets a page moved by finger and a merged file with a password (warned of) are saved in the right order.
- On 360×740 the place is kept through comment, fill & sign, Pages, search, night paper, lock and the slideshow.
- Settings, privacy, support, licences: complete in both languages; no other system is named.

## As a store reviewer

No button without an effect and no text about another platform was seen, apart from "Click" above. The privacy and
support addresses were not opened; what [review.md](review.md) says about them stands.

## Not tried

No phone or tablet: no real fingers, pen, keyboard, notch, share sheet, printer or screen reader. The walk itself was at
4140308; at 9c2d6df only the mended things, their neighbours and the items not reached before were tried.
