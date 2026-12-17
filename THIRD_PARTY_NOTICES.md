# Third-party notices

UTS PDF Studio is built on the open-source components below. Each keeps its own license; the
full texts ship inside the packages (`node_modules/<package>/LICENSE`) and, for the PDF.js
assets that are copied into the app (`public/pdfjs/`), next to the copied files.

| Component | Version | License | Used for |
| :-- | :-- | :-- | :-- |
| [PDF.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | 4.10.x | Apache-2.0 | Rendering pages, text and forms |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | 1.17.1 | MIT | Editing, merging and saving PDFs |
| [React](https://react.dev) / React DOM | 18.3.x | MIT | User interface |
| [Lucide](https://lucide.dev) (`lucide-react`) | 0.469.x | ISC | Icons |

## Assets copied from PDF.js into the app

- **CMap files** (`public/pdfjs/cmaps/`): © Adobe Systems Incorporated, BSD-3-Clause style license
  (`LICENSE` in `pdfjs-dist/cmaps/`).
- **Standard fonts** (`public/pdfjs/standard_fonts/`): Liberation fonts (SIL Open Font License 1.1,
  `LICENSE_LIBERATION`) and Foxit fonts (BSD-style license, `LICENSE_FOXIT`).

## Fonts

The interface currently loads **Cairo** and **Tajawal** (SIL Open Font License 1.1) from Google
Fonts. When they are bundled with the app (see PLAN.md, phase 1.4) their `OFL.txt` files must be
shipped alongside them.

## Build and test tooling (not shipped to users)

Vite, TypeScript, Tailwind CSS, PostCSS, ESLint, Playwright and their dependencies, each under their
own permissive licenses.

If you notice a missing or incorrect entry, please open an issue.
