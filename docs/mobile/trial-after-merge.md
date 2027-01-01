# Trial after the interface merge (67608aa)

Done in Chromium with the stand-in for the phone, not on a device or emulator. Sizes: 360 × 800, 412 × 915,
1280 × 800, 800 × 1280; Arabic and English, light and dark; the seven store scenes also at their own sizes. The
keyboard was imitated by making the window lower, two fingers by synthetic touches.

## Faults

### 1. One wide page makes every page tiny (new with this merge)

1. Open a document of three pages, A4, 2384 × 842 pt, A4, on a phone 360 wide.

Expected: the A4 pages are readable, as before (339 px wide). Seen: 83 px, unreadable; only the wide page fills the
width. "Fit width" and zooming out by hand do not help. "Page by page" shows them large.
Picture, before and after the merge: `trial-pictures/wide-page-before-after.png`. (Before, the wide page hung over
the side; the others fitted.)

### 2. "Fit width" after zooming out by hand leaves the top of the page (also before this merge)

1. On a phone 360 wide open a document of A4 pages; do not scroll.
2. Bring two fingers together a little.
3. More, "Fit width".

Expected: the top of page 1 stays at the top. Seen: the view is 139 px further down (scroll position 0 → 139).
Picture, opened and after step 3: `trial-pictures/fit-width-jumps.png`.

### 3. Small pictures stay blank after turning pages, on a tablet (also before this merge)

1. At 1280 × 800 or 800 × 1280 open `mobile/store-pictures/documents/en/garden-report.pdf` (12 pages).
2. Pages, Select, choose pages 2 and 3, "Turn right", wait.

Expected: every card shows its page. Seen: three or four cards that were not turned stay white (which ones differs
from run to run), still after 8 seconds. Leaving the grid and opening it again brings them back. Not seen on phones.
Picture: `trial-pictures/blank-thumbnails.png`.

### 4. Smaller: "Two pages" does not use the width

1. On a phone 360 wide open an A4 document; More, "Two pages", "Fit width".

Expected: the pair fills the width. Seen: 130 px a page with 42 px left free on each side; on a tablet upright about
a third of the width stays free. Nothing hangs over.
Picture: `trial-pictures/two-pages-margins.png`.

## Without a fault

- The seven store scenes, both languages, five sizes.
- The words under the file's name: "No changes" when opened, "Saved" only after a save, unchanged by sharing,
  "No changes" when opened again.
- Messages: one that a bottom panel would cover waits and appears when the panel is closed (360 × 640, Arabic); an
  answer to a press inside a panel is shown at once; none lay over a panel's head or close button.
- Keyboard on phones: the page did not move, the field stayed in view, the bars below left and came back.
- The round: open, type in the form (both languages), sign, note, undo and redo, turn pages and undo, search, save,
  share, open again from the recent files.
- Fit with only wide pages, mixed pages and two pages, turning the phone, opening again: nothing hung over the side.
- No error in the page in any run.

## Not judged

- Grey scroll bars: this browser draws none in either case.
- Whether the tablet's keyboard brings the focused field into view: that needs a device or emulator.
