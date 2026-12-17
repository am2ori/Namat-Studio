# Handoff: continuing UTS PDF Studio

Written for the next agent (or person) who picks this project up. Read this first, then `PLAN.md`
(the Arabic roadmap, phases 0-6) and `docs/architecture.md`.

## 1. What the project is

A bilingual (Arabic / English) offline PDF reader and editor: React 18 + TypeScript + Vite + PDF.js (render) +
pdf-lib (write) + Zustand + Tailwind. Runs as a PWA and inside a Windows desktop host. The repository is
`am2ori/UTS-Studio`.

## 2. Rules from the owner (do not break these)

- **Do not open pull requests** and **do not publish the `v2.1.0` release**. The GitHub release `v2.1.0` is a
  *draft* (assets: `SHA256SUMS.txt`, `uts-pdf-studio-2.1.0.sbom.cdx.json`, `uts-pdf-studio-web-2.1.0.zip`). Only
  the owner publishes it, by asking explicitly. Note: the tag `v2.1.0` points at `4c4241b`, while the draft's
  assets were built by a manual `workflow_dispatch` run of `release.yml` on `main@73e3800`.
- Work on the branch **`claude/busy-bell-kwfqwb`** and push only there, unless the owner names another branch.
- **One small step = one commit**, with lint + typecheck + unit tests + build + bundle check + e2e all green
  *before* pushing. After every step update `PLAN.md` and `CHANGELOG.md` (and `docs/architecture.md` when the
  structure changes). Chain doc-edit scripts with `&&` before `git commit`, so a failed edit cannot ship a commit
  without its docs (this happened once: `ed68096` was fixed by `05d4acf`).
- The owner writes Arabic (Gulf dialect). Reply to them in Arabic, directly, without padding. When something is
  unclear, ask rather than assume.
- Do not put the owner's personal details (name, email) in commits, issues or any external request.
- Decision #1 (license) was taken by the previous agent: **Apache-2.0**, as the plan recommended. The owner can
  still change it. Decisions #2 (save format) and #6 (code signing) are listed in `PLAN.md` under
  "قرارات مطلوبة قبل التنفيذ".

## 3. State at handoff

Branch `claude/busy-bell-kwfqwb`, all pushed. Verified at the last code commit: `eslint` clean (0 warnings
policy), `tsc -b` clean, **135 unit tests** (14 files), **57 e2e tests**, initial JS bundle about **201 KB gzip**
(budget 230 KB, `npm run check:bundle`).

| Phase / item | State |
| --- | --- |
| LICENSE (Apache-2.0) | Done (`7369f46`) |
| 1.2 Zustand UI store (`src/state/uiStore.ts`) | Done (`ba54a5d`) |
| HistoryManager: undo/redo for page ops, form fields, annotation gestures (`src/state/history.ts`) | Done (`b4c7d11`) |
| 1.3 Shrink `App.tsx` | **In progress: 3,339 -> 478 lines; target < 350** |
| 2.2 Editable save format, 2.6 visual regression tests | Not started |
| Phase 4 (text layer, search highlight, context menu, a11y, password PDFs) | Not started |
| Phases 5-6 (native wrapper, release automation, coverage thresholds) | Not started |

Commits of this series (oldest first): `7369f46` LICENSE, `b4c7d11` history, `ba54a5d` Zustand,
`ed68096` + `05d4acf` save / page-ops / shortcuts hooks, `4632ed5` thumbnails / recent files / viewport hooks,
`bb3da20` annotation actions, `b462eff` document session + search, then the `WorkspaceMain` / `ModalsHost`
commit and this file.

### How `src/` is organised now

- `src/state/uiStore.ts` (Zustand: language, menus, dialogs, view options, toasts, install prompt),
  `src/state/history.ts` (generic immutable undo/redo `History<S>`; snapshots share references; limits 60 entries
  and 200 MB of distinct PDF byte arrays; key-based coalescing within 900 ms for drags / typing).
- `src/hooks/`: `useDocumentSession` (tabs + the active document's live state; internally uses `useThumbnails`,
  `useRecentFiles`, `useViewport`, `useSearch`), `useAnnotationActions` (annotations, form fields, undo/redo),
  `usePageOperations`, `useSaveActions`, `useKeyboardShortcuts`.
- `src/services/`: pure, unit-tested logic (`shortcuts.ts` resolver, `toolHints.ts`, `dirtyState.ts`,
  `annotationGeometry.ts`, `pdfEngine.ts`, `recentFilesDb.ts`, ...).
- `src/components/`: `WorkspaceMain` (page organizer / tools / reader), `ModalsHost` (all dialogs, lazy-loaded),
  toolbars, banners, etc. `src/App.tsx` only wires hooks to components.
- `src/platform/`: the `PlatformAdapter` boundary (browser vs. desktop host); the future native wrapper plugs in
  here.

## 4. Commands

```bash
npm ci                      # also syncs the PDF.js assets (postinstall)
npm run lint                # eslint, must stay at 0 warnings
npm run typecheck           # tsc -b
npx vitest run              # unit tests (tests/unit/*.test.ts, node environment)
npm run build               # tsc -b && vite build
npm run check:bundle        # initial JS must stay under the 230 KB gzip budget
PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off --reporter=line
```

- The e2e suite runs against the **built** `dist/` served by `vite preview`: run `npm run build` first, or the
  web server times out ("Timed out waiting 60000ms from config.webServer").
- `PW_CHROMIUM_PATH` points at the pre-installed Chromium of the cloud container; on another machine drop it and
  use `npx playwright install chromium`.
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

## 6. Next steps, in priority order

1. **Finish 1.3 (App.tsx < 350 lines).** Remaining weight is the two `actions` objects passed to `AppMenuBar` and
   `WorkspaceToolbar`, the `useKeyboardShortcuts` `run` switch, and the store selector block. Suggested: a
   `useAppActions` hook that builds the menu / toolbar action objects, and move the shortcut `run` switch next to
   `resolveShortcut`. Then run Prettier once over the repo as its own commit (it was deferred until the split).
2. **Phase 2 leftovers.**
   - 2.2: editable save format (standard PDF annotations plus embedded JSON, per decision #2).
   - 2.6: visual regression tests; also add password-protected and rotated fixture PDFs, and move the 300-page
     performance fixture into `tests/fixtures/`.
3. **Phase 4** (see `PLAN.md` 4.1-4.6): text layer selection / copy / highlight; search highlight with a counter
   and Enter / Shift+Enter; context menu, inspector drawer, hide the PWA-install item on desktop; presentation mode
   showing every annotation type; accessibility (aria-labels, focus trap, axe-core in e2e); password-protected
   PDFs (needs `@cantoo/pdf-lib` per `docs/adr/0001-pdf-lib-or-maintained-fork.md` to save an unlocked copy). Also
   use `requestIdleCallback` for text indexing and replace `window.confirm` with a custom dialog.
4. **Phases 5-6**: write an ADR comparing Tauri v2 and Electron, scaffold the native wrapper behind
   `PlatformAdapter`, add coverage thresholds, add the desktop release workflow. Code signing needs the owner's
   credentials and decision #6, so stop and ask before that part.

## 7. Things only the owner can do

Enable GitHub private vulnerability reporting, protect `main`, create the `good first issue` labels, and publish
the `v2.1.0` draft release. CI only runs on `dev`, `main` and pull requests, so there is no CI run for the feature
branch; the checks in section 4 are the gate. The remote also has a `dev` branch with Dependabot PRs that nobody
has reviewed yet.
