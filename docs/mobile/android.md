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
In the newest commit's message "[measure]" adds the measuring jobs, "[emulators]" the newer web view on Android 10
and 11, "[newweb]" runs only those two. A green job proves nothing: read the job summary.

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
Run artifacts are deleted after 7 days, so the figures are written out here. 53016133215 (4ab8b6f) used every device:
Android 10, 11, 15 (phone, tablet) and 17 (16 KB); the one failure was the HEIC photo on Android 10. 53019446119
(c683513) is the measurement, on Android 15 emulators.

| Question | Answer | Proof |
| --- | --- | --- |
| INTERNET permission | Not needed, and not there. Only AndroidX's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | gate and `aapt2 dump permissions`, job build |
| Who lets us overwrite | "Downloads" of the Files app: yes. Its "Recent" list (media provider): no on Android 11 and later, yes on Android 10. A provider that says read-only, one that refuses, one whose permission is for a moment: no, the original stays | 53016133215, `DocumentsTest`; logcat `write access …: granted=… writable=…` |
| Release build, 16 KB, 64 bit | No native libraries at all; the shrunk build passes on Android 10, 15 and 17 | 53016133215, release run "OK (24 tests)" |
| Old web view | Message with a store button; nothing of the app loads | 53016133215, Android 10 job |
| Killed in the middle of a save | Original restored at next start. While a provider hangs inside a write the system may refuse to start the app again until that write returns | 53016133215 |
| App ended under the picker | The chosen document opens | 53016133215 |
| Page process ended | The app comes back to its start screen; documents sent meanwhile wait; unsaved edits come back | 53016133215 |
| Printing | Works through the system dialog, to PDF. No real printer tried | 53016133215 |
| Keyboard over a field at the bottom | Not covered: the field moved from y 1684 to 1220 and stays above the bars and the keyboard (screen 2400). Android 15 phone only | 53019446119, `keyboard-after.png` |
| Largest file | 150 MB fits with 2, 3 and 4 GB (3 of 3 opened and saved). 300 MB: only with 4 GB (3 of 3; 1 of 3 with 2 and with 3 GB). 500 MB: not fit (0, 0 and 2 of 3). In every failure the system ended the page's process and the original was untouched | 53019446119, `measure.txt` |
| Memory, 50 MB | app 82 to 101 MB; page 186 to 239 MB open, 342 to 433 MB while saving | the same |
| Memory, 300 pages (1 MB) | app 83 to 89 MB; page 145 to 202 MB open, up to 216 MB while saving | the same |
| Memory, 150 MB and larger | page while saving: 150 MB 848 to 1047 MB; 300 MB 1.6 to 1.9 GB; 500 MB about 3 GB | the same |
| Keeping a draft of changed pages | 50 MB: 4.4 to 5.6 s, page +40 to 55 MB. 150 MB: 12.9 to 16.6 s, page +155 MB. 3 of 3 at both sizes on all three | the same, "draft of …" lines |

Google's memory limits (from 2027-02-15) have not been held against these figures: **open**.

## Not tried
- Real devices. A signed upload.
- A HEIC photo on Android 10 with a current web view since the picker's "Images" fallback (15c9f14).
- Since the measurement: the app beginning in the phone's language, one phone in Arabic, the per-app language, and a
  picked document kept until the page has it (2ee0d0a).
- Keyboard on a tablet and on Android 10, 11 and 17.

## What the copies cost on the disk

The page reads a document from a copy in the app's storage. Each copy is a whole file: one for an open document, one
more after each save until the page releases the older one, and those that undo stands on. A save over a file of size O
with new content of size N holds, at its worst moment, the stage (N), the journal's two contents (O and N) and the new
copy (N): about 3N + O beside the copies that were there. Before a copy, a stage, a save, a share or a print is begun,
the device must have room for it and 200 MB more, else `NO_SPACE` and nothing is written (`Copies.requireRoom`). A source
that does not say its size is stopped when the room runs out. What was just saved or recovered is copied regardless.

## Open
- "Recent files" drops the oldest of 16 entries only among those without unsaved edits; with 16 unsaved ones it grows.
- A picture chosen when the system ends the app is lost; the person picks again (agreed).
- A save whose page is ended while the system's "save here" picker is open: the file is written and shown, but the old
  page's document stays marked unsaved.
