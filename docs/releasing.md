# Releasing

For maintainers. A release is a tag; everything else is checked and prepared by
[`.github/workflows/release.yml`](../.github/workflows/release.yml), and ends as a **draft** that a person
publishes.

## Steps

1. On `dev`, make sure CI is green.
2. In `CHANGELOG.md` rename `## [Unreleased]` to `## [X.Y.Z]` (add a fresh empty `## [Unreleased]` above it).
3. Set `"version": "X.Y.Z"` in `package.json` (and the lock file: `npm install --package-lock-only`), the same version in
   `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and the `namat-studio` entry of `src-tauri/Cargo.lock`, and add an
   entry for `X.Y.Z` at the top of `CHANGELOG` in `src/version.ts` (the changelog shown inside the app, Arabic and English).
4. Check it locally: `node scripts/release-notes.mjs vX.Y.Z` prints the notes, or lists what is missing.
5. Merge to `main`. When the push changes `version` in `package.json`, the Release workflow checks the version,
   CHANGELOG and in-app changelog, creates the tag `vX.Y.Z` itself and builds the draft. (Pushing the tag by hand,
   `git tag vX.Y.Z && git push origin vX.Y.Z`, works too.)
6. The workflow re-runs lint, unit tests, the build, the bundle budget and the end-to-end tests, then creates a
   draft release containing the web build (`.zip`), `SHA256SUMS.txt`, a CycloneDX SBOM and signed build-provenance
   attestations, with the CHANGELOG section as notes. A tag containing `-` (for example `v3.0.0-rc.1`) is marked as a pre-release.
   The attestations need a public repository: while it is private that step is skipped and the release has no attestations.
7. Wait until the whole workflow is green. Its Windows job installs the published release on a clean machine, updates it
   with the new installer and checks that the window shows the new version with the recent files kept. **If that step is
   red, do not publish**: people who update would not get the new version.
8. Read the draft, then press **Publish release**.

If the workflow stops at its first step, the message says which of tag / `package.json` / `src-tauri` / `CHANGELOG.md` /
`src/version.ts` disagree. Fix it, delete the tag (`git push origin :refs/tags/vX.Y.Z`) and tag again.

To build the release of a tag that already exists without moving it (for example after fixing the workflow):
GitHub > Actions > Release > **Run workflow**, and type the tag. The workflow file comes from the branch you pick
(it must be in `main`); the code that is built and tested is the tag's.

## Verifying a download

```bash
sha256sum -c SHA256SUMS.txt
gh attestation verify namat-studio-web-X.Y.Z.zip --repo am2ori/Namat-Studio   # only for releases built while the repository was public
```

## Native Desktop Builds & Code Signing (Tauri v2)

`.github/workflows/release.yml` includes a `desktop-build` matrix (`windows-latest`, `macos-latest`, `ubuntu-22.04`) using `tauri-apps/tauri-action` that attaches native installers (`.msi` / `.exe`, `.dmg`, `.AppImage` / `.deb`) directly to the draft release.

- **Without any secrets:** the workflow builds unsigned draft installers (no in-app updates) so releases can be tested immediately.
- **In-app updates:** with the variable `TAURI_UPDATER_PUBKEY` and the secrets `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `scripts/tauri-updater-config.mjs` turns the updater on, the installers get `.sig` files and `latest.json` is attached to the release. Steps for the owner: [`desktop-signing-updates.md`](desktop-signing-updates.md).
- **macOS signing:** the Apple secrets (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`) sign and notarize the macOS build.
- **Windows Authenticode is not set up**: secrets alone do not sign it; it needs a `signCommand` for the chosen signing service (see the same guide).
