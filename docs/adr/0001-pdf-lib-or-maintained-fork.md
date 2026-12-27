# 0001 — Keep `pdf-lib` 1.17.1 for now; the maintained fork is a verified drop-in

Status: Accepted (2026-12)

## Context

All PDF writing (export with annotations, merge, extract, rotate, delete, reorder, forms, metadata) goes
through [`pdf-lib`](https://github.com/Hopding/pdf-lib). Its last release is **1.17.1 (May 2022)**. A
stable, open-source app should not depend on an abandoned library without knowing what the alternative
costs, so we measured it instead of guessing.

## Options

1. **Stay on `pdf-lib` 1.17.1** (MIT).
2. **`@cantoo/pdf-lib`** (MIT), an actively released fork: 2.11.1 published 2026-09-15, 122 releases.
3. `@pdfme/pdf-lib` (MIT): a fork maintained for the pdfme project; its API goal is its own product, so
   it was not trialled.
4. Rewrite the writing layer on another library: far too large for the benefit.

## Evidence

The fork was installed in an isolated copy of the repository under the same import name
(`"pdf-lib": "npm:@cantoo/pdf-lib@2.11.1"` in `package.json`, no source changes) and run against the
whole suite at the commit that closed step 2.5:

| Check | `pdf-lib` 1.17.1 | `@cantoo/pdf-lib` 2.11.1 |
|---|---|---|
| `tsc` type check | passes | passes, no source change needed |
| Vitest | 88 / 88 | 88 / 88 |
| Playwright e2e (41 tests: export, merge, extract, forms, Arabic) | 41 / 41 | 41 / 41 |
| Initial JavaScript (budget 230 KB gzip) | 195.2 KB | 195.2 KB (pdf-lib is lazy-loaded) |
| Lazy `vendor-pdflib` chunk | 440 KB, **181.8 KB gzip** | 594 KB, **255.3 KB gzip** (+73 KB) |
| Runtime dependencies | `pako`, `upng`, `standard-fonts`, `tslib` | `fflate`, `tslib`, `culori`, `node-html-better-parser` (the last two are not needed by this app) |
| `npm audit --omit=dev` (current tree) | 0 vulnerabilities | not re-run on the trial tree |
| Password-protected PDF (AES-256) | `load` needs `ignoreEncryption`; the saved file keeps its `/Encrypt` entry | can open it **with the password** and save a decrypted copy |

Also found while testing: the app has no password prompt today. Opening a password-protected PDF shows
"cannot open the file, make sure it is a valid PDF", which is misleading but not destructive. That is a
feature gap in the app (PDF.js asks for the password; the app does not pass it on), not a library defect.

## Decision

**Stay on `pdf-lib` 1.17.1 for now.** Nothing the app does today is broken by it, the fork would add 73 KB
(gzip) to a chunk users download the first time they edit, and it brings two dependencies we do not use.
Because the fork is a verified drop-in, switching later costs one line, not a migration.

## Consequences

- A security advisory or a bug in `pdf-lib` would have no upstream fix. The mitigations are the test suite
  from phase 0 (which proves a switch is safe) and the alias recipe above.
- `THIRD_PARTY_NOTICES.md` stays as it is (both are MIT).

## When to revisit (switch to `@cantoo/pdf-lib`)

Switch, in a small change that re-runs the whole suite, when **any** of these happens:

- an advisory or a bug in `pdf-lib` that affects exported files and has no workaround;
- we add password-protected PDF support (open with a password, save an unlocked copy) in phase 4;
- `pdf-lib` is formally archived or its npm package is deprecated.

To reproduce the trial: copy the repo, change the `pdf-lib` entry in `package.json` to
`"npm:@cantoo/pdf-lib@2.11.1"`, run `npm install`, `npm run build`, `npm test` and `npx playwright test`.

## Addendum (2026-12 — Phase 4.6)

The second revisit trigger above was met when implementing **Phase 4.6 (password-protected PDFs)**.
`package.json` now uses `"pdf-lib": "npm:@cantoo/pdf-lib@2.11.1"`. `vendor-pdflib` remains lazy-loaded
so the initial JavaScript bundle size is unaffected; encrypted documents opened with a user password are
unlocked in memory. Until 2.2.3 they were written back without the password; since then the document itself is locked again
with the same one.
