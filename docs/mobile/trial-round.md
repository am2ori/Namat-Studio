# A round on 3102eb9

Chromium with the stand-in for the phone, synthetic touches; not a device or emulator. What `review.md` lists as known
is left out.

## Faults

### 1. Another document and back: the place within the page is gone

1. Phone 360 × 800. Open `garden-report.pdf`, then `booking.pdf` (from `mobile/store-pictures/documents/en/`).
2. Go to the report, scroll down 250 px, wait, switch to the booking, switch back.

Expected: the same lines on the screen. Seen: the view stands at the top of a page (scrolled 250, back at 500; 150,
back at 0; 1200, back at 1000). Enlarged, the sideways place is lost too. How often: **every time** the view was not
at the top of a page (16 of 34 returns in a run of switching, in four set-ups; all returns to the long report). Zoom,
answers, marks and "Unsaved changes" came back right. Opening "Pages" and closing it keeps the place. 67608aa does
the same. Picture, before and after: `trial-pictures/round-place-lost.png`.

### 2. Largest text, 320 × 568: marking leaves no room for the page

1. System text at its largest (root 32 px), 320 × 568. Open any document, "Comment" or "Fill & sign".

Expected: enough of the page to mark on. Seen: 48 px of page (155 px while only reading); the tools take the rest. At
320 × 640 and 360 × 640 it is 120 px.
Picture: `trial-pictures/round-page-no-room.png`.

### 3. Selected text: the words of the bar run into each other

1. Phone 360 or 412 wide, normal text size, either language. Select some text on a page.

Expected: four readable labels. Seen: they overlap, and the outer ones are cut at the screen's edges.
Picture: `trial-pictures/round-selection-labels.png`.

### 4. A found word stays marked after search is closed

1. Open a document, search for a word it holds, close the search.

Expected: a clean page. Seen: the current find stays marked in pink. It is not saved in the file.
Picture: `trial-pictures/round-search-mark-stays.png`.

### 5. Largest text, 320 wide: words cut in the top bar

Seen: "Select..." instead of "Selected: 1" (the number is what one needs), "Editi...", and in Arabic "المحدد..." and
"الصفحـ...". Picture: `trial-pictures/round-heads-cut.png`.

### Small

- Pages taken out of an Arabic-named file are called "…-extracted.pdf", with the English word.
- Largest text, 320 wide, no file yet: the text of the start screen scrolls but cannot be reached with a keyboard
  (the project's own `checkScreen` fails on it).

## Without a fault

- **Password:** cancel, wrong word, right word, mark, save, share (both stay locked, the password opens them), opening
  again from the list, merging into another file (asked; cancel and wrong word change nothing). Extract and merge say
  that the new file has no password.
- **Bad files:** empty, a picture or web page named .pdf, noise, cut short: each is refused by name, nothing is listed,
  open work stays. No room (at each step of saving and of keeping a draft), refused, failed, cancelled: told, the work
  stays unsaved, and a later save writes it. Original gone: the kept copy opens and says so. Unreadable: told.
- **Arabic:** search finds with and without hamza and diacritics, ة/ه, ى/ي, both kinds of digits, mixed with Latin;
  "Copy" and "Copy text" give ordinary letters; typed mixed lines look the same in the saved file (poppler, mupdf);
  long Arabic file names are kept in saving, sharing and the list.
- **320 wide, largest text:** every sheet in both languages scrolls, shows that there is more, and has its close button
  (at 320 × 640 all the way through; at 320 × 568 up to the comment tools, where fault 2 stops the walk).

## Not judged

The systems' own pickers and dialogs, a real full storage or a really deleted file (the stand-in only answers as if),
the keyboard, selecting with a finger, and how a device draws text at its largest size.
