# Contributing to Namat Studio (ستوديو نمط)

Thank you for helping. Bug reports, translations, tests and code are all welcome.

## Setup

```bash
npm install          # also copies the PDF.js cmaps and fonts into public/pdfjs
npm run dev          # development server
```

Requires Node.js 22 or newer.

## Before you open a pull request

```bash
npm run lint         # ESLint
npm run build        # type-check + production build
npm run test:e2e     # Playwright end-to-end tests (needs: npx playwright install chromium)
bash desktop-host/tests/host-security.sh   # only if you touched desktop-host/ (needs mono-mcs)
```

CI runs the same checks.

## Ground rules

- **Branches:** work from `dev` and open the pull request against `dev`. `main` only receives
  tagged releases.
- **Small pull requests:** one change at a time, with the app fully working after each one.
- **Tests with fixes:** a bug fix starts with a test that fails because of the bug (see
  `tests/e2e/save-repeat.spec.ts`).
- **Never lose the user's work:** saving must be repeatable and non-destructive, and unsaved
  changes must be guarded.
- **Arabic and English:** every visible string goes through `src/i18n/translations.ts`, and layouts
  must work in both RTL and LTR.
- **Privacy:** no network calls with document content and no analytics.
- **Security:** read [SECURITY.md](SECURITY.md); report vulnerabilities privately.

The roadmap is in [docs/internal/PLAN.md](docs/internal/PLAN.md).
