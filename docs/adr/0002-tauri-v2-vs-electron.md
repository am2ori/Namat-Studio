# 0002 — Choose Tauri v2 over Electron for the Native Desktop App

Status: Accepted (2026-12) · Phase 5 of `docs/internal/PLAN.md`

## Context

In v2.x, desktop users on Windows ran Namat Studio through a lightweight C# local HTTP host
(`desktop-host/UtsPdfStudioHost.cs`) that launched Edge/Chrome in `--app` mode and exposed a loopback API
for file open/save. While Phase 0 hardened that host with per-session tokens, CORS restrictions, and path
allowlists, the architecture still has fundamental limitations:

1. Requires Chrome or Edge to be installed on the user's machine.
2. Runs a local HTTP server on `127.0.0.1` and polls `/api/pending-files` for Explorer double-clicks.
3. Windows-only (no native macOS `.dmg` or Linux `.AppImage`/`.deb` support).
4. Cannot reliably intercept browser-reserved shortcuts like `Ctrl+W` and `Ctrl+Tab`.

Phase 5 replaces the local HTTP host with a true native desktop shell, plugged into the existing
`PlatformAdapter` abstraction (`src/platform/types.ts`) without changing the React UI.

## Options

1. **Tauri v2** (Rust core + OS native WebView: WebView2 on Windows, WebKit on macOS, WebKitGTK on Linux).
2. **Electron** (Node.js + bundled Chromium).

## Comparison

| Criterion | Tauri v2 | Electron |
|---|---|---|
| Installer / binary size | **~6–10 MB** | ~90–140 MB (bundled Chromium) |
| Idle memory footprint | **~40–70 MB** (shared OS WebView) | ~150–250 MB |
| Security model | Capability-based least-privilege ACL (`capabilities/default.json`), Rust IPC, strict CSP | `contextIsolation` + `sandbox` + preload bridge |
| File system isolation | Explicit Rust mutex allowlist of user-chosen `.pdf` paths; no arbitrary FS access exposed to JS | Must be hand-rolled in main process |
| Local HTTP server needed? | **No** (native IPC via `window.__TAURI_INTERNALS__.invoke`) | **No** (Electron IPC) |
| Cross-platform CI builds | Official `tauri-apps/tauri-action` matrix (Windows/macOS/Linux) | `electron-builder` matrix |
| Frontend bundle impact | **0 KB** when calling `window.__TAURI_INTERNALS__.invoke` directly | 0 KB via preload |
| Rendering consistency | Uses OS WebView (WebView2 on Win10/11 is Chromium-based; macOS uses WebKit) | Identical Chromium everywhere |

## Decision

**Choose Tauri v2.**

- Installer size (~6–10 MB vs ~100+ MB) and memory footprint matter directly for a fast, local-first PDF reader/editor.
- Tauri v2's capability system and Rust backend enforce least privilege by default: the frontend can only read/write `.pdf` paths explicitly approved by the user via a native file dialog or OS file association.
- Release installers are built in GitHub Actions (`windows-latest`, `macos-latest`, `ubuntu-22.04`) via `tauri-apps/tauri-action`, so contributors working on the web UI do not need Rust installed locally.
- The `PlatformAdapter` interface (`src/platform/tauri.ts`) keeps the React codebase completely decoupled from Tauri; if Electron were ever needed later, it would be a single adapter swap.

## Consequences

- `src-tauri/` holds the Rust shell (`Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`, `src/main.rs`, `src/lib.rs`).
- `src/platform/tauri.ts` implements `PlatformAdapter` (`kind: 'tauri'`) using `window.__TAURI_INTERNALS__.invoke`, keeping the web initial bundle budget (< 230 KB gzip) untouched.
- Code signing (Windows Authenticode + Apple Developer notarization) requires paid owner certificates; CI produces unsigned draft installers. macOS signing activates with the Apple secrets; Windows signing still needs a `signCommand` for the chosen service, and update signing needs the owner's minisign key (`docs/desktop-signing-updates.md`).
- Legacy `desktop-host/` remains in the repository during the v2.x → v3.0 transition and is removed/cleaned up by the Tauri installer on upgrade.
