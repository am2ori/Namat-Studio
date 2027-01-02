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
and 11, "[newweb]" runs only those two, "[android17]" adds the Android 17 phone to them. A green job proves nothing: read the job summary.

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
5. GitHub, Actions, "Android app", Run workflow, branch `main`: that run signs the bundle (job `sign`); the artifact
   `android-release` holds it with the mapping file. Pushes to `main` do not start it, so that the environment is not
   made by GitHub itself, without protection, before step 2. The first upload to the Play Console is done by hand.

## What "About" says of the owner

"About" in the app names the publisher, a copyright line with the year of the build, and an address to write to (a tap
opens the mail app). The repository holds none of them. They are read from `PUBLISHER` and `SUPPORT_EMAIL` when
`npm run build:mobile` runs, the names and the checks that the site uses (`../hosting-site.md`); a wrong value fails the
build, and without them "About" shows the name and the version alone. The year needs no variable. The store gate notes a
build without the two values, and refuses it with `--release`.

**To set (the owner):** GitHub, the repository, Settings, Secrets and variables, Actions, tab "Variables": `PUBLISHER`
and `SUPPORT_EMAIL`. Variables, not secrets: both stand in the app for everyone to read, and the job that builds the
bundle cannot see what belongs to the environment `google-play`.

## Decided, and why

- A save keeps the old and new bytes in the app's files until the new content is read back; a cut-off save is undone at
  the next start, or both copies are handed to the person when the file cannot be reached. Behind a pipe the read-back
  waits up to 90 s and never writes over a provider that may still be storing.
- A document that arrives stays on disk until the page calls `release`; it is offered twice at most, then named as
  failed.
- "Can be written" = the system grants writing and, for documents, the provider says it supports it.

- "Open with" keeps the category `BROWSABLE` beside `DEFAULT`. Read and found not to send it: Chrome's "open" of a
  download (`DownloadIntentUtils.createViewIntentForUri`), the Downloads provider's (`OpenHelper.buildViewIntent`), the
  Files app's (`AbstractActionHandler.buildViewIntent`). Mail apps were **not** looked at, and one that sends it would
  no longer be offered the app without it, without a word to anyone. Keeping it costs nothing.
- The launcher icon has a one-colour layer for themed icons (Android 13 and later): the same shapes with their own
  opacities, made by `scripts/generate-icons.mjs`, which also remakes the colour layer byte for byte.
  **Not seen themed on any device.** On the Android 17 emulator the launcher's setting refuses the shell (53102951974).
  Through the system's screens: the icon was put on the home screen from the app list (53105573162), then no "Wallpaper
  & style" entry was found after a long press, so the switch was never reached; why is not known. The test and its job
  were taken out again. Step 22 of `real-phone.md`.

## Answers (section 1 of the plan)

Run artifacts are deleted after 7 days, so the figures are written out here. 53016133215 (4ab8b6f) used every device:
Android 10, 11, 15 (phone, tablet) and 17 (16 KB); the one failure was the HEIC photo on Android 10. 53037151256
(bb3ccf4) and 53057835217 (aa217f4) used them again, the Android 15 phone in Arabic. In the last one the crash during
a save, "Open with" then back, and the worker pass wherever they run. "Back" at the start screen puts the app away,
however it was started, on Android 10, 11, 15 and 17, with the system's own callback from 16 on (53062209179,
53066958644, `goesBackStepByStepThenLeavesAndComesBackAsItWas`).

| Question                            | Answer                                                                                                                                                                                                                               | Proof                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| INTERNET permission                 | Not needed, and not there. Only AndroidX's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`                                                                                                                                            | gate and `aapt2 dump permissions`, job build                                |
| Who lets us overwrite               | "Downloads" of the Files app: yes. Its "Recent" list (media provider): no on Android 11 and later, yes on Android 10. A provider that says read-only, one that refuses, one whose permission is for a moment: no, the original stays | 53016133215, `DocumentsTest`; logcat `write access …: granted=… writable=…` |
| Release build, 16 KB, 64 bit        | No native libraries at all; the shrunk build passes on Android 10, 15 and 17                                                                                                                                                         | 53016133215, release run "OK (24 tests)"                                    |
| Old web view                        | Message with a store button; nothing of the app loads                                                                                                                                                                                | 53016133215, Android 10 job                                                 |
| Killed in the middle of a save      | Original restored at next start. While a provider hangs inside a write the system may refuse to start the app again until that write returns                                                                                         | 53016133215                                                                 |
| App ended under the picker          | The chosen document opens                                                                                                                                                                                                            | 53016133215                                                                 |
| Page process ended                  | The app comes back to its start screen; documents sent meanwhile wait; unsaved edits come back                                                                                                                                       | 53016133215                                                                 |
| Printing                            | Works through the system dialog, to PDF. No real printer tried                                                                                                                                                                       | 53016133215                                                                 |
| Keyboard over a field at the bottom | Not covered: the field moved from y 1684 to 1220 and stays above the bars and the keyboard (screen 2400). Android 15 phone only                                                                                                      | 53019446119, `keyboard-after.png`                                           |
| Page process ended during a save    | The save goes on to its end; the document is whole; reopened, it says it is saved                                                                                                                                                    | 53057835217, `DocumentsTest`                                                |
| Largest file, memory, drafts        | See "Large files" below                                                                                                                                                                                                              | 53057835217, `measure.txt`                                                  |

## The look chosen in the app

The page says its look (`setAppearance`), at the start and at each change. With a web view below 140 the app is kept
clear of the system's bars, and the window behind them takes the page's colour and the icons the opposite one; with a
newer one the page itself reaches under the bars and only the icons are set. The look, the language and the way the pages
are shown are kept by the app too, at once: the web view writes its own storage late, and in run 53112740796 a dark look
chosen just before the app was ended was gone at the next start, on every version with a working web view. At a start the
window takes the kept look before the page is there. The system's own splash stays what it is for every look: the icon on
its dark background.

With three buttons on Android 15 and later, a dark page on a light device has grey buttons (about 1.9 to 1): the system
draws them by the device's look for every app, whatever the window asks (seen the same over another app's dark screen,
53123910765). A person still finds them, dimmer than usual; with gestures, and on earlier versions, they are light.

An emulator image now and then starts its processes with 16 MB of memory (seen in the same run: tests ended for want of
it). Each emulator job looks first, and starts such a device again before any test (`ci/heap.sh`).

## Backup and transfer to another device

The app asks Android to take nothing of it, neither into a cloud backup nor to another device, so the privacy sheet's
sentence about the device's backup is shown on iOS only. Read from the manifest, the rules and Android's documentation;
**no backup or transfer was run on a device**.

- Android 10 and 11: `allowBackup="false"` and `fullBackupContent="false"`. The documentation says this switches backup
  off; it says nothing either way about a transfer between devices on these versions.
- Android 12 and later: `allowBackup="false"` switches off the cloud backup, but some makers' devices still transfer
  apps from one device to the next. That is what `data_extraction_rules.xml` is for: it excludes every domain, the
  device-protected ones too, from `cloud-backup` and from `device-transfer`.
- Android 16 QPR2 adds a transfer to iOS, which an app takes part in by naming its iOS app in the rules
  (`cross-platform-transfer`). This app names none.

## What holds the app's own thread

Every wait of the debug build's main thread over 150 ms was logged with its stacks (53092179871, six emulators, without
the tests' own holds). They are slow machines: about 2000 such waits, 289 over 0.7 s, the longest 2.9 s. 1748 were while
a frame was drawn (software drawing), about 300 in the start of the activity and of the web view. The app's own Kotlin
shows only at the start (`MainActivity.load` reading the web view's version, the plugin's `load`), in single samples
inside longer waits that the web view's start takes. The page's scripts run in another process and do not hold this
thread. A real phone has not been measured.

## Large files

Android 15 emulators with 2, 3 and 4 GB, scans of 2 MB a page. "Now" is run 53057835217 (aa217f4): the page reads the
document in parts, writes it in a worker and hands it over as bytes. "Before" is run 53019446119 (c683513), when the
page held the whole document.

Saved, of the rounds run. The 2 GB emulator stopped answering after its first round, so it has one:

| Size   | 2 GB   | 3 GB   | 4 GB   | before (2 / 3 / 4 GB, of 3) |
| ------ | ------ | ------ | ------ | --------------------------- |
| 50 MB  | 1 of 1 | 3 of 3 | 3 of 3 | 3, 3, 3                     |
| 150 MB | 1 of 1 | 3 of 3 | 3 of 3 | 3, 3, 3                     |
| 300 MB | 1 of 1 | 3 of 3 | 3 of 3 | 1, 1, 3                     |
| 500 MB | 0 of 1 | 2 of 3 | 3 of 3 | 0, 0, 2                     |

Where it failed, the system ended the page's process. On 2 GB that was before the document was touched; on 3 GB it was
during the save, which went on: the document ended **whole and new**. No document was ever neither old nor new.

Memory of the page's process in MB (the app's own stays at 89 to 125), lowest to highest:

| Size   | open, now  | open, before | ten pages leafed through | while saving, now | while saving, before | save takes |
| ------ | ---------- | ------------ | ------------------------ | ----------------- | -------------------- | ---------- |
| 50 MB  | 110 to 169 | 186 to 239   | 142 to 210               | 182 to 294        | 342 to 433           | 3 s        |
| 150 MB | 113 to 194 | 391 to 446   | 151 to 230               | 488 to 630        | 848 to 1047          | 7 to 8 s   |
| 300 MB | 138 to 192 | 702 to 760   | 167 to 241               | 951 to 1114       | 1599 to 1926         | 14 to 16 s |
| 500 MB | 198 to 318 | 1121 to 1180 | 191 to 250               | 1636 to 1701      | 2944 to 3068         | 25 to 30 s |

A save's pieces go to the app as bytes where the web view can carry them: 0.4 to 0.5 s at 150 MB, against 10.4 to
11.0 s as Base64 text on the same device (three rounds each on 3 and 4 GB; the memory peaks differ within the noise).
Text is still the way where that feature is missing. Keeping a draft of an unchanged document: 50 MB 0.3 to 0.4 s
(before 4.4 to 5.6), 150 MB 0.8 to 1.1 s (before 12.9 to 16.6).

**Held against Google's limits** (from 2027-02-15, read 2027-01-01:
[the announcement](https://support.google.com/googleplay/android-developer/answer/19029379),
[the numbers](https://support.google.com/googleplay/android-developer/answer/18852573)). Google counts what is counted
here, the anonymous memory and the swap of all processes of the app, the web view's included, and takes of each day the
value that nine of ten measurements stay under. Devices with less than 3.2 GB are not counted.

| Device | In front, limit | Here at most, saving 300 MB | Here at most, saving 500 MB | Behind another app, limit |
| ------ | --------------- | --------------------------- | --------------------------- | ------------------------- |
| 4 GB   | 2 GB            | 1.2 GB                      | 1.8 GB                      | 1 GB                      |
| 6 GB   | 2.25 GB         | not measured                | not measured                | 1.25 GB                   |
| 8 GB   | 2.25 GB         | not measured                | not measured                | 1.5 GB                    |

An open document of any size tried needs less than 0.5 GB, so the limit for an app behind another is passed only by
somebody who leaves the app in the middle of saving a file of more than about 230 MB (reckoned from 150 and 300), for those seconds. A second limit,
for the pictures an app keeps while it is behind another (200 MB), was not measured: the app itself keeps none, the page
draws in the web view.

From the same day, an app with more than 10 MB of DEX code must be shrunk, optimized and obfuscated to at least 25%.
The release bundle has 0.9 MB (53152571542) and R8 runs on it.

## Not tried

- Real devices. A signed upload.
- A real photo picker on Android 10: that image's picker lists no pictures, so the HEIC test takes the photo from
  "Downloads" there.
- Keyboard on a tablet and on Android 10, 11 and 17.

## What the copies cost on the disk

The page reads a document from a copy in the app's storage. Each copy is a whole file: one for an open document, one
more after each save until the page releases the older one, and those that undo stands on. A save over a file of size O
with new content of size N holds, at its worst moment, the stage (N), the journal's two contents (O and N) and the new
copy (N): about 3N + O beside the copies that were there. Before a copy, a stage, a save, a share or a print is begun,
the device must have room for it and 200 MB more, else `NO_SPACE` and nothing is written (`Copies.requireRoom`). A source
that does not say its size is stopped when the room runs out. What was just saved or recovered is copied regardless.

## Open

- Two failures seen on 2027-01-01 that were the system's, and accepted. Each test had passed on the same app code in
  both builds.
  - Android 11 with a newer web view, release build, `printsToAPdfThroughTheSystemDialog` (run 53189025139): the
    system's files app (`com.google.android.documentsui`) ended with a fatal exception just after "Show roots" was
    pressed in its open dialog. Nothing was printed; our app stood unharmed.
  - The same system, release build, `theBarsFollowTheLookChosenInTheApp` (run 53193021545), gestures, device light,
    after the fourth quick turn: the app was dark and the status bar's icons light, but the gesture line stayed dark for
    7 s. Our reading is that in gesture mode the system chooses that line's colour itself, from what lies under it; this
    has not been proved. Seen again on 2027-01-02 in the debug build, after the first turn (run 53247717244); the
    release build passed there, and every other device of that run was green.
- With web views 145 (Android 17) and 162 (Android 11, newer) the accessibility tree gives the reading area no name
  ("Document pages", set on the page as a region's label): it is there, nameless, as the thing that scrolls. With 124 it
  has the name (run 53184595086). What TalkBack says of it is **not looked at**.
- Android 10's picker may leave a new file out of "Recent": its downloads provider hands out at most 12 files and picks
  them before they are sorted by date (AOSP `DownloadStorageProvider.queryRecentDocuments`, android10-release). The
  file is in "Downloads". Seen once, on a folder the debug run had filled with about 23 files; with the folder emptied
  first the release run passes (53066958644), which fits but does not prove it.
- The signature sheet on the Android 15 tablet: after "Type name", and after it was opened again with a saved
  signature, the accessibility tree the test read stayed as the sheet was before, while the picture showed the new one.
  Emptying the test's cache brought the name box (53066958644), so the web view had the right tree when asked anew.
  Whether TalkBack is left with the old one too is **not looked at**.
- Three presses did nothing, cause **unknown**. All in the release build on a slow emulator, each the first press of its
  run of the app, all in paths that had passed before: "Save" on Android 11 with a newer web view (53072356685), "More"
  on the Android 15 tablet (53077841231), and "Save" of a read-only document on Android 10 with a newer web view
  (53084246499). The first came 0.7 s before a vibration, as a long press would; one job of 303 presses is all that says
  so, and the tablet job has vibrations after presses that worked. Looked at and not it:
  - the app's own guard against a second press: it needs a press before it;
  - the app's thread held up under the finger: held 1.5 s from the touch, and already held when the touch came, the press
    still acted on every emulator (53087483778, 53092179871, `aPressMadeWhileTheAppIsBusyStillActs`);
  - the page alone, with the processor slowed: 24 saves of 24 (the lead).
- In run 53112740796 `aPressMadeWhileTheAppIsBusyStillActs` failed once (Android 15, phone, Arabic): the press made
  while the app was held did nothing, and the system's "Pixel Launcher isn't responding" stood over the app a moment
  later. That is another program's window over ours; whether it is what took the press is not shown. Log and pictures
  were kept; the three releases' presses above had no such window noted.
- "Recent files" drops the oldest of 16 entries only among those without unsaved edits; with 16 unsaved ones it grows.
- A picture chosen when the system ends the app is lost; the person picks again (agreed).
- A save whose page is ended while the system's "save here" picker is open: the file is written and shown, but the old
  page's document stays marked unsaved.
