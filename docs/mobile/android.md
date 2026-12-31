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
Android 10, 11, 15 (phone, tablet) and 17 (16 KB); the one failure was the HEIC photo on Android 10. 53037151256
(bb3ccf4) used them again, the Android 15 phone in Arabic: one failure, the share sheet of Android 10 (the test
tapped another app; corrected in ea67b59), and the release build's 27 tests pass on Android 10, 15 and 17.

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
| Largest file, memory, drafts | See "Large files" below | 53037151256, `measure.txt` |

## Large files

Android 15 emulators with 2, 3 and 4 GB, scans of 2 MB a page. "Before" is run 53019446119 (c683513), when the page
held the whole document; "now" is 53037151256 (bb3ccf4), which reads it in parts. A row that the measurement itself
spoiled (it read the file while the app wrote it, and failed with "Failed to allocate") is not counted.

Saved, of the rounds that count:

| Size | 2 GB | 3 GB | 4 GB | before (2 / 3 / 4 GB) |
| --- | --- | --- | --- | --- |
| 50 MB, and 300 pages of text | 3 of 3 | 3 of 3 | 3 of 3 | 3, 3, 3 of 3 |
| 150 MB | 2 of 2 | 3 of 3 | 3 of 3 | 3, 3, 3 of 3 |
| 300 MB | 2 of 3 | 3 of 3 | 3 of 3 | 1, 1, 3 of 3 |
| 500 MB | 2 of 2 | 2 of 3 | 1 of 2 | 0, 0, 2 of 3 |

Where it failed otherwise, the system ended the page's process. Once (4 GB, 500 MB) that was while the document was
being written, and the test cleared the app's data before its save was over: whether it would have ended whole is
**open**.

Memory of the page's process in MB (the app's own stays at 82 to 106), lowest to highest:

| Size | open, now | open, before | ten pages leafed through | while saving, now | while saving, before |
| --- | --- | --- | --- | --- | --- |
| 50 MB | 100 to 169 | 186 to 239 | 136 to 210 | 277 to 379 | 342 to 433 |
| 150 MB | 114 to 183 | 391 to 446 | 143 to 211 | 537 to 669 | 848 to 1047 |
| 300 MB | 130 to 205 | 702 to 760 | 159 to 233 | 990 to 1121 | 1599 to 1926 |
| 500 MB | 145 to 217 | 1121 to 1180 | 191 to 256 | 1549 to 1677 | 2944 to 3068 |

After leafing through, the page settles back to 107 to 206 MB. Keeping a draft of an unchanged document: 50 MB 0.3 to
0.4 s (before 4.4 to 5.6), 150 MB 1.0 to 1.2 s (before 12.9 to 16.6). Saving took 17 to 24 s at 150 MB, 35 to 45 s at
300 MB and 61 to 76 s at 500 MB; these are **upper bounds**, because the measurement read the file meanwhile.

Google's memory limits (from 2027-02-15) have not been held against these figures: **open**.

## Not tried
- Real devices. A signed upload.
- A real photo picker on Android 10: that image's picker lists no pictures, so the HEIC test takes the photo from
  "Downloads" there.
- The release build on Android 11 (the job runs it from af7679e on).
- Since run 53037151256: the binary hand-over of a save (an experiment, ed2ebf0), a save going on while the page's
  process is ended (f74e00a, 16a8e6b), the event `documentComing` (6c34038).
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
