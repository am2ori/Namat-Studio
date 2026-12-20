# Benchmark: Namat PDF vs Adobe Acrobat (and what to improve)

Scope: the everyday reader/editor experience on desktop and mobile. Status values follow the working branch (they are updated with every step), not only the v2.1.0 tag.

## 1. Gap analysis

| Area | Acrobat | Namat PDF now | Status |
| --- | --- | --- | --- |
| Reading speed on big files | Instant page switch | Prioritized render queue, instant jumps | Done |
| Keyboard | Arrows, PgUp/PgDn, Home/End, Space | All of these, including Up/Down and Space / Shift+Space | Done |
| Navigation | Bookmarks panel, thumbnails, go-to-page | Thumbnails, page input, **outline panel (new)** | Done |
| View modes | Single, continuous, two-page, fit width, fit page | Single, continuous, two-page, fit width, **fit page (new)**; each file remembers its view | Done |
| Search | Find with highlights, results panel | Find with highlights, next/previous, **results list with counts (new)** | Done |
| Annotate | Text, highlight, underline, strike, draw, shapes, notes, stamps, sign | Text, highlight, **underline and strikethrough (new)**, pen, rectangle, circle, arrow, sticky note, whiteout, stamp, signature, image | Done |
| Forms | Fill, flatten | Fill text/checkbox/radio/select, flatten | Done |
| Organize | Reorder, rotate, delete, insert, extract, merge | All of these, plus **extract by typed page range (new)** | Done |
| Export | Save, flatten, PNG, print, password | Save, save as, flatten, PNG, print, share, **password-protected copy, AES-256 (new)**, **compressed copy, image downscale (new)** | Done |
| Recent files | Home with recents | Recent files on the welcome screen | Done |
| Native feel | Real app | Tauri v2 desktop build (Windows test build via Actions), PWA, **in-app update check and installer (code ready, needs the release key)** | Signed installers: open; auto-update: waiting for the key |
| OCR, edit existing text, redact | Yes (paid) | No | Out of scope for now |

## 2. Roadmap (ordered by value / effort)

### Phase A: quick wins (small, low risk) — done
1. Space / Shift+Space page-sized scroll. (done)
2. Remember zoom and view mode per file. (done)
3. Fit-page zoom option. (done)
4. Recent files list on the welcome screen (names only; handles on desktop). (done)

### Phase B: reading and navigation — done
1. Outline/bookmarks panel from the PDF's own outline. (done)
2. Search results list with counts. (done)

### Phase C: annotation parity
1. Underline and strikethrough (reuse highlight pipeline).
2. Freehand draw and basic shapes (rect, ellipse, line, arrow).
3. Sticky note comments.

### Phase D: document tools
1. Extract pages / split by range.
2. Compress (image downscale) and password protect. (done)

### Phase E: distribution
1. Signed Windows/macOS installers and in-app auto-update (Tauri updater).
2. Cloudflare Pages as the permanent web host. (repo side done: `docs/hosting-cloudflare.md`; connecting the repo is the owner's step)

## 3. Principles
Everything stays local (no uploads), RTL-first, bundle under 230 KB gzip initial JS, eslint 0 warnings, tests for every new feature.
