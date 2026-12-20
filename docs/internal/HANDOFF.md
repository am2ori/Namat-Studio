# Handoff: Namat Studio (ستوديو نمط)

Written for the next agent (or person) who picks this project up. Read this first, then `PLAN.md`
(the Arabic roadmap, phases 0-6) and `docs/architecture.md`.

## 0. Latest session summary (read this first)

Branch `claude/busy-bell-kwfqwb`, everything pushed (see `git log` for the last commit). Checks (verified): format, lint (0 warnings),
typecheck, 243 unit tests (25 files), 98 e2e tests, bundle 222.2 KB gzip (budget 230 KB).

**Done in the latest session**
- Reader smoothness: prioritized page render queue, instant programmatic jumps, no scale thrashing, memoized pages,
  badge reads `7 / 20`, Tools drawer buttons stay inside the card, calmer "native feel" toolbar.
- Keyboard: Up/Down arrows scroll, Space / Shift+Space scroll a screen (`src/services/shortcuts.ts`).
- Outline (bookmarks) panel in the pages sidebar (`src/services/outline.ts`, `src/components/OutlinePanel.tsx`).
- Underline / strikethrough for selected text (`markStyle` on a `highlight` annotation; saved as `/Underline` and `/StrikeOut`).
- Tools drawer card: extract pages by typed range (`src/services/pageRange.ts`) and password-protected copy
  (`protectPdfBytes`, AES-256) in `src/components/DocumentToolsCard.tsx`.
- Roadmap and Acrobat comparison: `docs/internal/benchmark-acrobat.md` (status column shows what is done / open).
- Fit-page zoom (`fitScaleForPage` in `src/hooks/useViewport.ts`; button in the bottom bar, View menu, right-click menu)
  and a remembered view per file (`src/services/viewPrefs.ts`, applied in `useDocumentSession.applyFileView`).
- Search results list (`src/components/SearchBar.tsx`, `src/services/searchSummary.ts`); `findSearchMatches` now returns the
  exact position of each hit inside its snippet (`snippetHighlight`).
- Compress PDF (`src/services/compressPdf.ts` pure logic with an injected `Rasterizer`, `src/platform/imageRaster.ts` browser
  implementation, card in `DocumentToolsCard`, action `useSaveActions.handleExportCompressedPdf`). Three levels; only
  plain JPEG / plain 8-bit RGB-grey pictures are touched; saves `<name>-compressed.pdf`, never the original.
- In-app updates for the Tauri desktop app (`src-tauri/src/lib.rs` commands, `src/state/desktopUpdateStore.ts`,
  `DesktopUpdateBanner`, Updates section in About; the Windows packaging with a throwaway key was verified in CI, run
  50613734507: both installers get a `.sig`). Dormant until the build config has `plugins.updater` (public key +
  endpoints): the pipeline step that writes it (`scripts/tauri-updater-config.mjs`) is the next task (PLAN 7.7).
- Hosting guide for Cloudflare Pages (`docs/hosting-cloudflare.md`) + `_headers` guard test; verified with the official
  local emulator (`wrangler pages dev dist`).
- Docs corrected: stale "in progress" markers in `PLAN.md`, counts in this file, merged `CHANGELOG.md` headings.

**Open items (next steps, in order)** (the numbered phase-7 list in `PLAN.md` tracks the same work)
1. Native desktop: the Windows installer was rebuilt from commit `5bfd523` (workflow run 50582224360, artifact
   `namat-studio-windows`, use the `nsis/*.exe`, kept until 2027-03-20); not installed on a real Windows machine yet.
   Re-run: Actions -> "Desktop (Windows test build)" -> Run workflow on this branch (or `gh api -X POST
   repos/am2ori/UTS-Studio/actions/workflows/desktop-windows.yml/dispatches -f ref=<branch>`). macOS/Linux builds exist in
   `release.yml`. Signed installers + auto-update still open.
2. Permanent web hosting on Cloudflare Pages (owner chose it): the repo side is ready (`docs/hosting-cloudflare.md`,
   `public/_headers` guarded by `tests/unit/hostingHeaders.test.ts`). Still open and owner-only: connect the repo in the
   Cloudflare dashboard (build `npm run build`, output `dist`, `NODE_VERSION=22`, branch `claude/busy-bell-kwfqwb`),
   then a custom subdomain via CNAME to `<project>.pages.dev`.
3. Optional: free `.cloud.run` name for the Cloud Run test deployment (owner has not chosen one; do not map without asking).

**Deployments**
- Test web build on Google Cloud Run (service `namat-studio`, region `europe-west3`, revision `namat-studio-00003-74j`):
  https://namat-studio-6sm6i764ia-ey.a.run.app . Redeploy with `gcloud alpha run deploy` (source upload, Node 22 base
  image, `--max=1 --no-cpu-boost`) after `npm run build`. `.firebaserc` is gitignored; never commit it.
- Playwright in this VM needs `PW_CHROMIUM_PATH` pointing at the installed headless shell.

## 1. What the project is

**Namat Studio (ستوديو نمط)** — Product #1: **Namat PDF (نمط PDF)**. A bilingual (Arabic / English)
offline-first PDF reader and editor: React 18 + TypeScript + Vite + PDF.js (render) + `@cantoo/pdf-lib`
(write/decrypt) + Zustand + Tailwind. Runs as a PWA, inside the legacy Windows desktop host, or as a
native Tauri v2 desktop app (`src-tauri/`). The repository is `am2ori/UTS-Studio`.

## 2. Rules from the owner (do not break these)

- **Do not open pull requests** and **do not publish the `v2.1.0` release**. The GitHub release `v2.1.0` is a
  *draft*. Only the owner publishes it, by asking explicitly.
- Work on the branch **`claude/busy-bell-kwfqwb`** and push only there, unless the owner names another branch.
- **One small step = one commit**, with format + lint + typecheck + unit tests/coverage + build + bundle check +
  e2e all green *before* pushing. After every step update `PLAN.md` and `CHANGELOG.md` (and `docs/architecture.md`
  when the structure changes).
- The owner writes Arabic (Gulf dialect). Reply to them in Arabic, directly, without padding. When something is
  unclear, ask rather than assume.
- Do not put the owner's personal details (name, email) in commits, issues or any external request.
- Decisions taken: #1 `Apache-2.0`, #2 standard `/Annots` + embedded JSON editable save + Flatten & Export,
  #3 Zustand, #4 `@cantoo/pdf-lib`, #5 Tauri v2 (ADR 0002). Decision #6 (code signing): update signing works once the
  owner adds the minisign key (see `docs/desktop-signing-updates.md`); macOS signing is wired to the `APPLE_*` secrets;
  Windows Authenticode is NOT wired (needs a `signCommand`, waiting for the owner's choice of signing service).

## 3. Current state (all engineering phases 0–6 complete)

Branch `claude/busy-bell-kwfqwb`, all pushed. Verified: `prettier --check` clean, `eslint` clean (0 warnings),
`tsc -b` clean, **166 unit tests** (18 files) with v8 coverage thresholds passing, **83 e2e tests** passing
(including Mobile PWA Share/Tools sheet, 360° QA & privacy audit, WCAG 2.1 AA axe in Arabic & English light/dark + modals, password PDFs + page ops/extract, editable save, flatten, visual regression, 300-page performance), initial JS
bundle **215.8 KB gzip** (budget 230 KB, `npm run check:bundle`).

| Phase / item | State |
| --- | --- |
| Brand identity & full rebrand (`ستوديو نمط` / `Namat Studio`) | Done (`ca2fbad`) |
| 0.1–0.6 Security hardening, LICENSE (Apache-2.0), CI, Prettier | Done |
| 1.1–1.3 Zustand UI store, HistoryManager, `App.tsx` < 350 lines (299 lines) | Done (`38fd3c0`, `d6a522c`) |
| 2.1–2.6 Editable save format, Flatten & Export, visual regression & 300p tests | Done (`de316e2`) |
| 3.1–3.6 IndexedDB v2 + storage pill, windowed canvas, idle text indexing, code splitting, safe SW | Done (`857f3f1`) |
| 4.1–4.4 Text layer, live search highlights, inspector drawer, context menus, presentation parity | Done (`857f3f1`) |
| 4.5–4.6 WCAG 2.1 AA focus traps + axe tests, password-protected PDFs via `@cantoo/pdf-lib` | Done (`5a74828`) |
| 5.1–5.3 Tauri v2 native desktop app (`src-tauri/`, `TauriPlatform`, icons, ADR 0002) | Done (`7d0d71f`) |
| 6.1–6.3 Vitest v8 coverage gates, CI + Tauri desktop `release.yml`, updated docs | Done |

### Owner-only remaining tasks (GitHub UI / paid certificates)
- Enable GitHub Private Vulnerability Reporting in repo Settings → Security.
- Configure branch protection on `main`.
- Create `good first issue` labels / roadmap milestones in GitHub Issues.
- Review and publish the `v2.1.0` draft release when ready.
- Owner: generate the update key and add it to GitHub (`docs/desktop-signing-updates.md` section 1); choose a Windows signing
  option (section 3); add Apple Developer secrets for macOS signing, before `v3.0.0`.

### How `src/` is organised now

- `src/state/uiStore.ts` (Zustand) & `src/state/history.ts` (generic immutable undo/redo `History<S>`).
- `src/hooks/`: `useAppActions`, `useDocumentSession`, `useAnnotationActions`, `usePageOperations`, `useSaveActions`, `useKeyboardShortcuts`, `useContextMenus`, `useFocusTrap`, `useThumbnails`, `useRecentFiles`, `useViewport`, `useSearch`.
- `src/services/`: pure, unit-tested logic (`editablePdf.ts`, `pdfEngine.ts`, `shortcuts.ts`, `toolHints.ts`, `dirtyState.ts`, `annotationGeometry.ts`, `recentFilesDb.ts`, `fileFingerprint.ts`, `thumbnailQueue.ts`, `textLayout.ts`).
- `src/components/`: `WorkspaceMain`, `ModalsHost`, `ConfirmDialogHost`, `ContextMenu`, `PdfTextLayer`, `PasswordModal`, toolbars, banners. `src/App.tsx` is 299 lines.
- `src/platform/`: `PlatformAdapter` boundary (`TauriPlatform` -> `DesktopHostPlatform` -> `BrowserPlatform`).
- `src-tauri/`: Tauri v2 native desktop app (Rust backend, `tauri.conf.json`, least-privilege `capabilities/default.json`, generated icons).

## 4. Commands

```bash
npm ci                      # also syncs the PDF.js assets (postinstall)
npm run format:check        # Prettier check
npm run lint                # eslint, must stay at 0 warnings
npm run typecheck           # tsc -b
npm run test:coverage       # unit tests + v8 coverage thresholds
npm run build               # tsc -b && vite build
npm run check:bundle        # initial JS must stay under the 230 KB gzip budget
PW_CHROMIUM_PATH=<path to the headless shell> npx playwright test --trace off --reporter=line --workers=4
# in the cloud VM: PW_CHROMIUM_PATH=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell
```

- The e2e suite runs against the **built** `dist/` served by `vite preview`: run `npm run build` first, or the
  web server times out ("Timed out waiting 60000ms from config.webServer").
- `PW_CHROMIUM_PATH` points at the pre-installed Chromium headless shell of the cloud container (path above; the
  version folder can change); on another machine drop it and use `npx playwright install chromium`.
- e2e tests use the **Arabic UI labels**. Helpers are in `tests/e2e/helpers.ts` (`makeSamplePdf`, `openPdf`).

## 5. Gotchas learned the hard way

- `react-hooks/exhaustive-deps` is enforced. Setters and refs *returned from custom hooks* must be listed in
  dependency arrays; module-level imports (e.g. `showToast`) must not be. Replace one dependency array at a time
  and re-run lint: a broad find/replace once hit the wrong `useCallback`.
- Every save rebuilds from `pdfBytes` plus the current edits. Never write exported bytes back into `pdfBytes`.
- Undo of page operations works by reloading old bytes through `reloadCurrentTabBytes` (returns `Promise<boolean>`).
- Dragging an annotation in e2e: a selected text annotation enters edit mode and does not drag. Click an empty area
  of the page first to deselect, and drag the `div.group.absolute` container, not the text node.
- New tests get a **mutation check**: break the code, confirm the test fails, restore it.
- Keep each extraction behaviour-preserving: run the e2e suite before and after.

## 6. Next steps

See the **Open items** list in section 0 (it is the only list kept up to date). Engineering phases 0-6 of `PLAN.md` are
all complete; what is left is the Acrobat-parity roadmap in `docs/internal/benchmark-acrobat.md` and the distribution work.

## 7. Things only the owner can do

Enable GitHub private vulnerability reporting, protect `main`, create the `good first issue` labels, and publish
the `v2.1.0` draft release. CI only runs on `dev`, `main` and pull requests, so there is no CI run for the feature
branch; the checks in section 4 are the gate. The remote also has a `dev` branch with Dependabot PRs that nobody
has reviewed yet.
