# Releasing

For maintainers. A release is a tag; everything else is checked and prepared by
[`.github/workflows/release.yml`](../.github/workflows/release.yml), and ends as a **draft** that a person
publishes.

## Steps

1. On `dev`, make sure CI is green.
2. In `CHANGELOG.md` rename `## [Unreleased]` to `## [X.Y.Z]` (add a fresh empty `## [Unreleased]` above it).
3. Set `"version": "X.Y.Z"` in `package.json` (and the lock file: `npm install --package-lock-only`), the same version in
   `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and the `namat-studio` entry of `src-tauri/Cargo.lock`.
4. Check it locally: `node scripts/release-notes.mjs vX.Y.Z` prints the notes, or lists what is missing.
   Run the end-to-end tests with the browser that GitHub's machines use, not only with your own: the one
   `npx playwright install chromium` brings, or another with `PW_CHROMIUM_PATH=<its path> npm run test:e2e`. The tag is made
   before the tests run there, so a test that fails only there takes the number with it: 2.2.7 never came out.
5. Merge to `main`. When the push changes `version` in `package.json`, the Release workflow checks the version and
   the CHANGELOG, creates the tag `vX.Y.Z` itself and builds the draft. (Pushing the tag by hand,
   `git tag vX.Y.Z && git push origin vX.Y.Z`, works too.)
6. The workflow re-runs lint, unit tests, the build, the bundle budget and the end-to-end tests, then creates a
   draft release containing the web build (`.zip`) and a CycloneDX SBOM, with the CHANGELOG section as notes. A tag containing `-` (for example `v3.0.0-rc.1`) is marked as a pre-release.
   The attestations need a public repository: while it is private that step is skipped and the release has no attestations.
7. Wait until the whole workflow is green. On clean Windows, macOS and Linux machines it takes the published release,
   puts the new one over it and checks that the new version is on the screen (on Windows also that the recent files are
   kept). **If one of these steps is red, do not publish**: people who update would not get the new version. The last job
   checks that no installer is missing and that `latest.json` offers exactly these files, then adds `SHA256SUMS.txt` over
   all of them and signed build-provenance attestations. A draft without `SHA256SUMS.txt` is not complete.
8. Read the draft, then press **Publish release**.
9. Publishing starts **Desktop (test build)** once more: it installs the release before this one and updates it with the
   button in the app, from the real update server. If that is red, turn the release back into a draft
   (`gh release edit vX.Y.Z --draft`): the update server then offers the release before it again.

If the workflow stops at its first step, the message says which of tag / `package.json` / `src-tauri` / `CHANGELOG.md`
disagree. Fix it, delete the tag (`git push origin :refs/tags/vX.Y.Z`) and tag again.

To build the release of a tag that already exists without moving it (for example after fixing the workflow):
GitHub > Actions > Release > **Run workflow**, and type the tag. The workflow file comes from the branch you pick
(it must be in `main`); the code that is built and tested is the tag's.

## Verifying a download

```bash
sha256sum -c --ignore-missing SHA256SUMS.txt   # every file of the release; up to 2.2.2 only the web build and the SBOM
gh attestation verify <file> --repo am2ori/Namat-Studio   # only for releases built while the repository was public
```

## Native Desktop Builds & Code Signing (Tauri v2)

`.github/workflows/release.yml` includes a `desktop-build` matrix (`windows-latest`, `macos-latest`, `ubuntu-22.04`) using `tauri-apps/tauri-action` that attaches native installers (`.msi` / `.exe`, `.dmg`, `.AppImage` / `.deb`) directly to the draft release.

- **Without any secrets:** the workflow builds unsigned draft installers (no in-app updates) so releases can be tested immediately.
- **In-app updates:** with the variable `TAURI_UPDATER_PUBKEY` and the secrets `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `scripts/tauri-updater-config.mjs` turns the updater on, the installers get `.sig` files and `latest.json` is attached to the release. Steps for the owner: [`desktop-signing-updates.md`](desktop-signing-updates.md).
- **macOS signing:** the Apple secrets (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`) sign and notarize the macOS build.
- **Windows Authenticode is not set up**: secrets alone do not sign it; it needs a `signCommand` for the chosen signing service (see the same guide).

## Download counts

GitHub counts every download of a release file and does not say by whom. The update tests therefore keep the files they
install (`.github/actions/published-files`), and the Release workflow puts them aside for the tests that follow. What our
own machines still add to a release: one of every file, when the draft is checked, and two of `x64-setup.exe`, when the
button in the app is tried after publishing. A copy that nobody used for a week is gone and is downloaded once more. An
update with the button in the app is a download too, so the numbers are not a number of people.
