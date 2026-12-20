<div align="center">

<img src="public/icon.svg" alt="Namat Studio" width="96" height="96">

# Namat Studio

**A PDF reader and editor that works offline and keeps your files on your computer.**
Arabic and English, right-to-left and left-to-right.

English · [العربية](README.ar.md)

</div>

Namat Studio (ستوديو نمط) opens, annotates, fills, signs and reorganizes PDF files. Nothing is uploaded: reading,
editing, encrypting and saving all happen on your device, and the app works with no internet connection after the
first launch. It is free and open source.

## What it does

- Read PDFs with a search that highlights every match and lists them by page, one-page, continuous and two-page
  views, fit-to-width and fit-to-page zoom, an outline panel, and a slideshow mode (F5).
  Each file remembers how you were viewing it.
- Annotate: highlight, underline, strike through, draw, shapes and arrows, sticky notes, text, stamps, images
  and handwritten signatures.
- Fill in forms, add watermarks and page numbers, and flatten the result when you need a final copy.
- Organize pages: reorder, rotate, delete, duplicate, insert blank pages, merge files, extract a page range.
- Save a copy with a password (AES-256), open password-protected files, and make large files smaller by
  shrinking the images inside them.
- Full undo and redo, including page operations. Saving over the original keeps your annotations editable
  when you open the file again.
- Arabic and English interface, keyboard shortcuts, and accessibility checks against WCAG 2.1 AA.

## Download and install

Get the installer from the [Releases page](https://github.com/am2ori/Namat-Studio/releases/latest).
The app is not code-signed yet, so Windows and macOS will ask for one extra confirmation the first time.
That is expected; the steps below show where to click.

### Windows 10 and 11

1. On the Releases page, under **Assets**, download the file ending in `x64-setup.exe`.
2. Double-click it. If a blue window says **Windows protected your PC**, click **More info**, then **Run anyway**.
3. Follow the installer (Next, Install, Finish). Namat Studio appears in the Start menu.
4. Optional, to open every PDF with it: right-click any PDF, choose **Open with**, **Choose another app**,
   pick Namat Studio and tick **Always**.

Prefer an MSI (for example for a managed PC)? Download the `.msi` file instead.

### macOS

1. Download the file ending in `.dmg`. It runs on both Apple silicon and Intel Macs.
2. Open it and drag **Namat Studio** into the **Applications** folder.
3. The first time, do not double-click. Open Applications, **right-click** Namat Studio, choose **Open**,
   then **Open** again in the dialog.
4. If macOS still blocks it: open **System Settings**, **Privacy & Security**, scroll down to the message
   about Namat Studio and click **Open Anyway**.

After the first launch it opens normally.

### Linux

The release also has an `.AppImage` and a `.deb`. They are built automatically but get less testing than the
Windows build.

### In the browser, no install

Namat Studio also runs as a web app (a PWA). In Chrome or Edge you can install it from the address bar and use it
offline. Safari, Firefox and phones can add it to the home screen, but cannot save over the original file;
they save a new copy instead.

## Your files stay with you

There are no accounts, no analytics and no servers that see your documents. Fonts and PDF.js are bundled with the
app, so it does not call other websites either. Passwords you type for protected files are kept in memory only.
If you find a security problem, please read [SECURITY.md](SECURITY.md) and report it privately.

> **Note for Windows users of version 2.0.0:** that release's launcher let websites open in your browser read files
> on the PC while it was running. It was fixed in 2.1.0, and the native app that replaced it has no local server.
> If you still have 2.0.0, please update.

## Build it yourself

You need [Node.js](https://nodejs.org/) 22 or newer. For the desktop app you also need [Rust](https://rustup.rs/).

```bash
npm install        # also copies the PDF.js data files into public/
npm run dev        # development server
npm run build      # type-check and production build into dist/
npx @tauri-apps/cli@2 build   # desktop installer (needs Rust)
```

Checks that CI runs on every change:

```bash
npm run format:check && npm run lint && npm run typecheck
npm run test:coverage                  # unit tests
npm run build && npm run check:bundle  # build and the 230 KB script budget
npx playwright install chromium        # once
npm run test:e2e                       # end-to-end tests
```

## Project layout

```text
src/            the app (React, TypeScript): components, hooks, services, state, i18n, platform adapters
src-tauri/      the native desktop shell (Tauri v2, Rust)
tests/          unit tests (Vitest) and end-to-end tests (Playwright)
docs/           architecture, releasing, hosting and design decisions
site/           the product web page
desktop-host/   the older Windows launcher, kept while 2.x is supported
scripts/        build and release helpers
```

Start with [docs/architecture.md](docs/architecture.md) to see how the pieces fit. To contribute, read
[CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md), and
[docs/releasing.md](docs/releasing.md) explains how a release is made.

## Author and license

Designed and developed by Umar Ali ([umarali.cc](https://umarali.cc)).

Licensed under the [Apache License 2.0](LICENSE). Libraries and fonts that ship with the app are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
