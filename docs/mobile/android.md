# Android part: hand-over

Unfinished. What is written as proven has a run or a file; everything else says "open".

## Where

- App: `mobile/android/app`. Native file part: `mobile/plugins/document/android`. Page side: `src/platform/mobileNative.ts`.
- Test-only: `mobile/android/testsender` (another app, with providers that misbehave), `mobile/android/e2e` (UiAutomator,
  its own process), `mobile/android/ci` (scripts). Machine: `.github/workflows/mobile-android.yml`.

## Run it

```
npm ci && npm run build:mobile && (cd mobile && npm ci && npx cap sync android)
cd mobile/android && ./gradlew :app:assembleDebug testDebugUnitTest :app:lintDebug
```

Release: `:app:bundleRelease`. Signed only when `NAMAT_KEYSTORE`, `NAMAT_KEYSTORE_PASSWORD`, `NAMAT_KEY_ALIAS` and
`NAMAT_KEY_PASSWORD` are all set. `versionCode` = (major·10000 + minor·100 + patch)·100 + `NAMAT_BUILD`.
"[measure]" in the newest commit's message adds the measuring jobs. A green job proves nothing: read the job summary.

## Signing for Google Play (the owner, when the account exists)

Do not put the key or its passwords anywhere but the GitHub environment below.

1. On your own computer make the upload key and keep a copy somewhere safe:
   `keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`
2. GitHub, the repository, Settings, Environments, New environment: name it `google-play`.
3. In it, under "Deployment branches and tags", choose "Selected branches and tags" and add only `main`. Add yourself
   under "Required reviewers" if each signing should wait for your yes.
4. In the same environment add the secrets `NAMAT_KEYSTORE_BASE64` (the output of `base64 -w0 upload.jks`, on a Mac
   `base64 -i upload.jks`), `NAMAT_KEYSTORE_PASSWORD`, `NAMAT_KEY_ALIAS` (`upload`) and `NAMAT_KEY_PASSWORD`. Not as
   repository secrets: every branch can read those.
5. The next run of "Android app" on `main` signs the bundle (job `sign`); the artifact `android-release` holds it with
   the mapping file. The first upload to the Play Console is done by hand.

## Decided, and why

- A save keeps the old and new bytes in the app's files until the new content is read back; a cut-off save is undone at
  the next start, or both copies are handed to the person when the file cannot be reached. Behind a pipe the read-back
  waits up to 90 s and never writes over a provider that may still be storing.
- A document that arrives stays on disk until the page calls `release`; it is offered twice at most, then named as
  failed.
- "Can be written" = the system grants writing and, for documents, the provider says it supports it.

## Answers (section 1 of the plan)

Proofs marked "old page" were made with the desktop interface, before the phone interface was merged.

| Question                            | Answer                                                                                                                                                                                                                         | Proof                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| INTERNET permission                 | Not needed, and not there. Only AndroidX's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`                                                                                                                                      | run 52973654024, job build (`aapt2 dump permissions`); app loads and works on all emulators of that run |
| Who lets us overwrite               | "Downloads" of the Files app: yes. Its "Recent" list (media provider, flags without write): no. A provider that says read-only, one that refuses, one whose permission is for a moment: no, the original stays                 | run 52973654024, `DocumentsTest` (old page); logcat lines `write access …`                              |
| Release build, 16 KB, 64 bit        | No native libraries at all; shrunk build used on API 29, 35, 37 (16 KB pages)                                                                                                                                                  | run 52973654024 (old page). The "16 tests" of its release run include skipped ones: 13 ran              |
| Old web view                        | Message with a store button; nothing of the app loads                                                                                                                                                                          | run 52973654024, Android 10 job (web view 74)                                                           |
| Killed in the middle of a save      | Original restored at next start. While a provider hangs inside a write the system may refuse to start the app again until that write returns                                                                                   | run 52973654024                                                                                         |
| App ended under the picker          | The chosen document opens                                                                                                                                                                                                      | run 52973654024 (old page)                                                                              |
| Printing to PDF                     | Works through the system dialog                                                                                                                                                                                                | run 52973654024 (old page)                                                                              |
| Page process ended                  | The app comes back to its start screen with a message; documents sent meanwhile wait. Unsaved edits older than 1.2 s: **open** (test not yet green)                                                                            | run 52973654024 for the first part                                                                      |
| Largest file, 2/3/4 GB              | **Open: measure again on the merged interface.** Indication (old page, run 52970536262): a 300 MB scan took about 1.8 GB in the page's process; with 2 GB the process was ended during the save and the original was untouched |                                                                                                         |
| Memory, 50 MB and 300 pages         | **Open** (same reason)                                                                                                                                                                                                         |                                                                                                         |
| Keyboard over a field at the bottom | **Open**: the measurement tapped the wrong box; corrected, not yet run on the real interface                                                                                                                                   |                                                                                                         |

## Not tried

- On any emulator: photo picker (HEIC), kept texts, back handling, slow cloud provider, the phone interface at all. Their
  tests are in run 52984242966.
- Back on Android 10/11 with the app running: their emulator images have too old a web view. A trial with a newer one is
  in `ci/newer-webview.sh`, not yet run. Otherwise: the owner's device.
- Sharing, checked by the bytes the receiver gets; reopening from recent files on the phone interface.
- Real devices. A signed upload.

## What the copies cost on the disk

The page reads a document from a copy in the app's storage. Each copy is a whole file: one for an open document, one
more after each save until the page releases the older one, and those that undo stands on. A save over a file of size O
with new content of size N holds, at its worst moment, the stage (N), the journal's two contents (O and N) and the new
copy (N): about 3N + O beside the copies that were there. Before a copy, a stage, a save, a share or a print is begun,
the device must have room for it and 200 MB more, else `NO_SPACE` and nothing is written (`Copies.requireRoom`). A source
that does not say its size is stopped when the room runs out. What was just saved or recovered is copied regardless.

## Open

- Drafts: the native functions exist and are tested; the page does not use them. Plan sent to the lead.
- "Recent files" drops the oldest of 16 entries even when it holds unsaved edits (shared code).
- A picture chosen when the system ends the app is lost; the person picks again (agreed).
