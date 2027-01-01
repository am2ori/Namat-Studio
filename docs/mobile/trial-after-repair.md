# Trial of the four repairs (2b0d848)

Chromium with the stand-in for the phone, synthetic touches; not a device or emulator. The four faults of
`trial-after-merge.md`, gone through again with the same steps and files, are all repaired.

## Faults left

### 1. With a wide page in the document, the pages can be pushed sideways after "Fit width"

1. Phone 360 × 800. A document of eight pages: A4, A4, one 1684 × 595 pt, then A4.
2. Scroll to the middle (page 4 or 5), spread two fingers to about twice the size, More, "Fit width".

Expected: nothing to push sideways. Seen: the pages can be slid 56 px to the left, and stay so. The cause seen: the
drawing of page 2, by then off the screen, is still 404 px wide in a box of 339. It goes when that page is scrolled
to again, or the view is changed. A document of A4 pages only does not do it.
Picture, after step 2 and pushed aside: `trial-pictures/repair-slides-sideways.png`.

### 2. A wide page can no longer be zoomed in far (new with this repair)

1. Phone 360 × 800. A4, a plan of 2384 × 1684 pt, A4, continuous view. Spread two fingers as far as it goes on page 2.

Expected: the plan can be enlarged until its writing is readable, as when it is the only page (6198 px wide, 12 pt
text 31 px). Seen: it stops at 1547 px, 12 pt text 7.8 px. "Page by page" does allow 6198 px.

### 3. "Fit page" on two pages of different heights fits only one of them (also before)

1. Tablet 1280 × 800. Pages A4, A3, A4, lying A4, 1684 × 595, A4, A4. More, "Two pages", "Fit page".
2. Press "Next page" once (the same two pages stay).

Expected: both pages whole, and the same size after step 2. Seen: the A3 page runs 250 px below the screen; step 2
makes both smaller and then they fit. The fit goes by the height of the current page alone. Also on a phone lying.
Picture, steps 1 and 2: `trial-pictures/repair-fit-page-pair.png`.

## Without a fault

- A wide page in the continuous view, phone and tablet: box, circle (also moved and resized), pen, cover, typed
  text, signature, highlight of a selected word, note from a long press, form field typed in: where they were put,
  the same after turning the device and in "Page by page", and the same in the saved file read back.
- Search hits, links to and from the wide page, jumping past it and back, pinching with the page half on screen.
- Wide first page, A4 with A3, upright with lying, mostly lying: nothing hangs over on opening.
- "Fit width" and "Fit page" after pinching in and out keep what is at the upper edge; at the very end the view
  can only show the last screenful.
- "Two pages": odd count, upright and lying, phone and tablet (apart from fault 3).
- Small pictures of 12 and 200 pages, jumping about, turning, moving, duplicating, deleting, undo, redo: none
  blank, and they agree with the saved file.

## Not judged

Selecting a word with a real finger (the project's own tests select it by script, and so did I), real fingers
pinching, the keyboard over a field on a wide page, and how a device draws any of it.
