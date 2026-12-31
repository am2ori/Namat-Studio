# Third-party notices

Namat Studio (ستوديو نمط) is built on the open-source components below. Each keeps its own license; the
full texts ship inside the packages (`node_modules/<package>/LICENSE`) and, for the PDF.js
assets that are copied into the app (`public/pdfjs/`), next to the copied files.

| Component                                                                                    | Version | License           | Used for                                     |
| :------------------------------------------------------------------------------------------- | :------ | :---------------- | :------------------------------------------- |
| [PDF.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`)                                   | 4.10.x  | Apache-2.0        | Rendering pages, text layer and forms        |
| [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) (maintained fork of `pdf-lib`) | 2.11.x  | MIT               | Editing, decrypting, merging and saving PDFs |
| [React](https://react.dev) / React DOM                                                       | 18.3.x  | MIT               | User interface                               |
| [Lucide](https://lucide.dev) (`lucide-react`)                                                | 0.469.x | ISC               | Icons                                        |
| [Zustand](https://github.com/pmndrs/zustand)                                                 | 5.1.x   | MIT               | UI state store                               |
| [Tauri v2](https://github.com/tauri-apps/tauri) (`src-tauri/`, desktop builds)               | 2.x     | Apache-2.0 OR MIT | Native Windows, macOS & Linux desktop shell  |

## PDF.js is used with changes

The worker of PDF.js (`build/pdf.worker.min.mjs`) is changed in one place while the app is built: the letters of one Arabic
glyph keep their order when text is read. The change is `scripts/pdfjs-worker.mjs`, and the built file says so at its top.

In the Android and iPhone/iPad apps one line more is changed while the page is built (`vite.mobile.config.ts`): the file
input of PDF.js's stamp editor, which the app does not use, is made a hidden field.

## Assets copied from PDF.js into the app

- **CMap files** (`public/pdfjs/cmaps/`): © Adobe Systems Incorporated, BSD-3-Clause style license
  (`LICENSE` in `pdfjs-dist/cmaps/`).
- **Standard fonts** (`public/pdfjs/standard_fonts/`): Liberation fonts (SIL Open Font License 1.1,
  `LICENSE_LIBERATION`) and Foxit fonts (BSD-style license, `LICENSE_FOXIT`).

## Fonts

**Cairo** (© 2009 The Cairo Project Authors) and **Tajawal** (license file attributed to Google Inc.) are
bundled with the app from the `@fontsource-variable/cairo` and `@fontsource/tajawal` packages (Arabic and
Latin subsets only, see `src/fonts.css`). Both are licensed under the **SIL Open Font License 1.1**. The
license texts ship with the app in `public/licenses/` (served at `/licenses/`). No fonts are loaded from
the network.

## Build and test tooling (not shipped to users)

Vite, TypeScript, Tailwind CSS, PostCSS, ESLint, Prettier, Vitest, Playwright, axe-core and their
dependencies, each under their own permissive licenses.

If you notice a missing or incorrect entry, please open an issue.
