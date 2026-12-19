# Benchmark: Namat PDF vs Adobe Acrobat (and what to improve)

Scope: the everyday reader/editor experience on desktop and mobile. Status values are from the code as of v2.1.0.

## 1. Gap analysis

| Area | Acrobat | Namat PDF today | Gap |
| --- | --- | --- | --- |
| Reading speed on big files | Instant page switch, page cache | Prioritized render queue, instant jumps (fixed in this round) | Closed |
| Keyboard | Arrows scroll, PgUp/PgDn page, Home/End, Space, Ctrl+scroll zoom | Left/Right/PgUp/PgDn/Home/End, **Up/Down scroll (added)** | Space / Shift+Space missing |
| Navigation | Bookmarks/outline panel, thumbnails, go-to-page | Thumbnails, page input | **No bookmarks/outline panel** |
| View modes | Single, continuous, two-page, fit width/page, rotate view | Single/continuous, two-page, fit width | Fit page, remember zoom per file |
| Search | Find, case/whole-word, results list | Find with highlight | Results list, match count navigation polish |
| Annotate | Text, highlight, underline, strike, draw, shapes, notes, stamps, sign | Text, highlight, signature, stamp, image | **Underline, strike, freehand draw, shapes, sticky notes** |
| Forms | Fill, auto-detect, flatten | Fill text/checkbox/radio/select, flatten | OK |
| Organize | Reorder, rotate, delete, insert, extract, split, merge | Reorder, rotate, delete, merge | **Extract / split by range** |
| Export | Save, flatten, PNG, compress, protect | Save, save as, flatten, PNG, print, share | **Compress, password-protect** |
| OCR / Edit text / Redact | Yes (paid) | No | Out of scope for a free local app (OCR possible later via WASM) |
| Native feel | Real app | Tauri v2 desktop build, PWA | Ship signed installers, auto-update |
| Recent files / reopen | Home with recents | Welcome screen | Recent files list |

## 2. Roadmap (ordered by value / effort)

### Phase A: quick wins (small, low risk)
1. Space / Shift+Space page-sized scroll.
2. Remember zoom and view mode per file.
3. Fit-page zoom option.
4. Recent files list on the welcome screen (names only; handles on desktop).

### Phase B: reading and navigation
1. Outline/bookmarks panel from the PDF's own outline.
2. Search results list with counts.

### Phase C: annotation parity
1. Underline and strikethrough (reuse highlight pipeline).
2. Freehand draw and basic shapes (rect, ellipse, line, arrow).
3. Sticky note comments.

### Phase D: document tools
1. Extract pages / split by range.
2. Compress (image downscale) and password protect.

### Phase E: distribution
1. Signed Windows/macOS installers and in-app auto-update (Tauri updater).
2. Cloudflare Pages as the permanent web host.

## 3. Principles
Everything stays local (no uploads), RTL-first, bundle under 230 KB gzip initial JS, eslint 0 warnings, tests for every new feature.
