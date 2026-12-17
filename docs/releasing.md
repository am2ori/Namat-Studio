# Releasing

For maintainers. A release is a tag; everything else is checked and prepared by
[`.github/workflows/release.yml`](../.github/workflows/release.yml), and ends as a **draft** that a person
publishes.

## Steps

1. On `dev`, make sure CI is green.
2. In `CHANGELOG.md` rename `## [Unreleased]` to `## [X.Y.Z]` (add a fresh empty `## [Unreleased]` above it).
3. Set `"version": "X.Y.Z"` in `package.json` (and the lock file: `npm install --package-lock-only`), and add an
   entry for `X.Y.Z` at the top of `CHANGELOG` in `src/version.ts` (the changelog shown inside the app, Arabic and English).
4. Check it locally: `node scripts/release-notes.mjs vX.Y.Z` prints the notes, or lists what is missing.
5. Merge to `main`, then tag that commit and push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
6. The workflow re-runs lint, unit tests, the build, the bundle budget and the end-to-end tests, then creates a
   draft release containing the web build (`.zip`), `SHA256SUMS.txt`, a CycloneDX SBOM and signed build-provenance
   attestations, with the CHANGELOG section as notes. A tag containing `-` (for example `v3.0.0-rc.1`) is marked as a pre-release.
   The attestations need a public repository: while it is private that step is skipped and the release has no attestations.
7. Read the draft, then press **Publish release**.

If the workflow stops at its first step, the message says which of tag / `package.json` / `CHANGELOG.md` /
`src/version.ts` disagree. Fix it, delete the tag (`git push origin :refs/tags/vX.Y.Z`) and tag again.

To build the release of a tag that already exists without moving it (for example after fixing the workflow):
GitHub > Actions > Release > **Run workflow**, and type the tag. The workflow file comes from the branch you pick
(it must be in `main`); the code that is built and tested is the tag's.

## Verifying a download

```bash
sha256sum -c SHA256SUMS.txt
gh attestation verify uts-pdf-studio-web-X.Y.Z.zip --repo am2ori/UTS-Studio   # only for releases built while the repository was public
```

## Not here yet

Signed desktop installers (Windows `.msi`, macOS `.dmg`) and the auto-updater arrive with phase 5 of `PLAN.md`;
they need code-signing certificates and a decision between Tauri and Electron.
