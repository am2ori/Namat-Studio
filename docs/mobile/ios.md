# iPhone and iPad app: hand-over

Code: `mobile/ios/` (project, `scripts/`, `tests/`), `mobile/plugins/document/ios/` and `mobile/plugins/document/Package.swift`,
machine: `.github/workflows/mobile-ios.yml`.

## Decided, and why

| Decision                                                                                                        | Why                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app starts with UIKit (`AppDelegate`, `SceneDelegate`), not with Capacitor's SwiftUI template               | With the new SDK that template links SwiftUICore, which iOS 17 does not have ([Capacitor 8844](https://github.com/ionic-team/capacitor/issues/8844), open). The machine fails when SwiftUICore is linked. Scene life cycle stays; the launch screen is `UILaunchScreen` in `Info.plist` |
| Documents are served on the page's own origin, `capacitor://localhost/_namat_doc/…`                             | The content security policy stays as it is                                                                                                                                                                                                                                              |
| `NamatViewController` gives Capacitor's file handler a subclass of itself (`object_setClass`)                   | Capacitor's handler reads a whole file into memory on the main thread; documents are streamed in 1 MB pieces instead                                                                                                                                                                    |
| The app is 17.4, the Swift packages say 17                                                                      | Capacitor's generated `CapApp-SPM` can only name a whole iOS version                                                                                                                                                                                                                    |
| A save into a document drops what still waits to be given with its ref                                          | A later page must not get the document as it was before the save, and take its own save for unsaved work                                                                                                                                                                                |
| Drafts and kept texts have a queue of their own, apart from the documents'                                      | A page that starts while a save is at work lists what it knows at once, not after the save                                                                                                                                                                                              |
| Every copy is let go of by itself (`release({url})`), an arrived one only after `received({url})`               | A page that ends between the two does not lose the document                                                                                                                                                                                                                             |
| A picture is written anew, only its pixels, turned upright                                                      | The page needs no place, camera or date (the picker says "Location Included")                                                                                                                                                                                                           |
| An arrived document stays until `release` and is given again to a new page                                      | The system may end the page while it reads                                                                                                                                                                                                                                              |
| `Library/WebKit` is left out of the backup, as are the app's own folders                                        | The page keeps signatures in the web view's storage until it moves them to `keep`                                                                                                                                                                                                       |
| `CFBundleVersion` = MAJOR·1000000 + MINOR·1000 + PATCH, plus `.N` from `NAMAT_BUILD`                            | Grows with every version of `package.json` (`scripts/version.mjs`, tested)                                                                                                                                                                                                              |
| One required-reason API, declared: the free space (E174.1), asked before anything is written (200 MB stay free) | `scripts/check-privacy.mjs` fails on an undeclared and on an unused kind, in the app's and Capacitor's sources                                                                                                                                                                          |
| No `UIFileSharingEnabled`, no usage text, no `ITSAppUsesNonExemptEncryption`                                    | Nothing needs the first two. The last one stays out (`docs/mobile-plan.md`): the owner answers Apple's questions at each upload                                                                                                                                                         |

## When Capacitor is updated

1. `npx cap sync ios`, then look at `git diff`: `CapApp-SPM/Package.swift` changes, the plugin's `Package.swift` must not.
2. The new iOS template is **not** taken over: the app keeps its own `AppDelegate` and `SceneDelegate`.
3. `NamatViewController`: check that Capacitor's handler is still `WebViewAssetHandler` for the `capacitor` scheme
   (the app logs it when not, and the tests that read a document fail).
4. Run the machine: SwiftUICore check, privacy check, start on iOS 17, user interface tests.

## Build and test

```
npm ci && npm run build:mobile && (cd mobile && npm ci && npx cap sync ios) && node mobile/ios/scripts/version.mjs
mobile/ios/scripts/archive.sh            # unsigned without NAMAT_APPLE_TEAM_ID
(cd mobile/plugins/document && xcodebuild test -scheme <see xcodebuild -list> -destination …)
node mobile/ios/tests/build-test-page.mjs && build App && (cd mobile/ios/tests && xcodegen generate) && xcodebuild test …
```

The user interface tests put a test page (`tests/page/`) in place of the app's page and use a second app, `FileOwner`,
whose files they open, save into and compare byte for byte.

## Machines

- `xcode-27`: one job for unit tests, build and unsigned archive; then iPhone 17 Pro Max and iPad Pro 11" (iOS 27) in two
  jobs side by side, with the apps the first job built. Each uploads its results when it ends. The machines are scarce: a
  job may wait, or not get one ("not acquired by Runner of type hosted", run 52966748191).
- The first start of a fresh simulator takes about six minutes (boot included): that is the step before the tests, not
  the app.
- `macos-15`: iOS 17 on an iPhone SE, with the app that Xcode 27 built. Xcode 27 offers no iOS 17 simulator
  (`iOS 17.5 is not available for download`, run 52959473772). On `macos-15` the first try to download it ended with
  `Finding content...Unable to connect to simulator`, exit code 70 (run 52966748191): the simulator service is now
  started first (`xcodebuild -runFirstLaunch`, `xcrun simctl list runtimes`).

## The picker on the simulators of iOS 27

Another app's folder in "On My iPhone" does not open there: not by any tap, not in the list view, not in a picker for
several files or one that starts in it, and **not in the system's own Files app** (run 52984861703). It is the machine's
Files, not the app. So the tests put their files straight into "On My …" (the simulator's storage is a folder of the
Mac); the one test of another app's folder runs on iOS 17 only.

## Answers to the questions of the plan

<<<<<<< HEAD

| Question                                                                                             | Answer                                                                                                                                                  | Proof                                                                    |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Start on iOS 17                                                                                      | Starts, with the UIKit start (iOS 17.5 simulator)                                                                                                       | run 52972567546, job "iPhone SE"                                         |
| Open in place from "On My …", save into the same file, after the app was ended reopen and save again | Works, through the system's picker, on iOS 27.2 (iPhone and iPad, test page) and 17.5                                                                   | run 53010769422; run 52972567546                                         |
| The same from another app's folder                                                                   | Works on iOS 17.5. Not tried on iOS 27: see above                                                                                                       | run 52972567546                                                          |
| The same on the app's own interface (open, turn, save, reopen from recent)                           | Passed once on iPhone (iOS 27), tap lost on iPad                                                                                                        | run 53010769422, `RealPageTests`                                         |
| "Share to" from another app, cold and warm, saved into it                                            | Works; 10 cold starts of 10 delivered on each of iPhone and iPad                                                                                        | run 53010769422, `testSentFromAnotherAppTenColdStarts`                   |
| Largest file                                                                                         | 300 MB opens and saves byte for byte on iOS 17.5 (3.6 s to open). Beyond: not tried; a simulator has the Mac's memory                                   | run 52984861703                                                          |
| App ended in the middle of a save                                                                    | The old document stays                                                                                                                                  | run 52972567546, `testTheAppEndedInTheMiddleOfASaveLeavesTheOldDocument` |
| Web view process killed                                                                              | The page comes back                                                                                                                                     | run 52984861703, `testThePageComesBackWhenItsProcessIsKilled`            |
| Keyboard at the bottom of a page                                                                     | The field stays above the keyboard                                                                                                                      | same run, `testAFieldAtTheBottomStaysAboveTheKeyboard`                   |
| Printing                                                                                             | The system's print dialog opens and can be cancelled (test page). Nothing was printed                                                                   | run 52972567546, `testShareAndPrintDialogsAndSaveAs`                     |
| Content security policy                                                                              | No change needed; reading a document works                                                                                                              | run 52966748191                                                          |
| Pencil and palm                                                                                      | A finger arrives as `pointerType=touch`, `pressure=0` (simulator). A simulator has no Pencil and no palm                                                | run 52984861703, `testPointerEventsOfAFinger`                            |
| =======                                                                                              |
| Question                                                                                             | Answer                                                                                                                                                  | Proof                                                                    |
| ------------------------------------------------------------                                         | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------     |
| Start on iOS 17                                                                                      | Starts, with the UIKit start (iOS 17.5 simulator)                                                                                                       | run 52972567546, job "iPhone SE"                                         |
| Opening in place from another app, saving into the same file                                         | Works for "share to" on iPad, iOS 27.2                                                                                                                  | run 52966748191, `testSentFromAnotherAppAtAColdStartAndWhileRunning`     |
| The same through the picker, and again after a restart                                               | Works on iOS 17.5. **Opening through the picker on iOS 27: not proven**: a tap on another app's folder in the picker does not open it (iPhone and iPad) | run 52972567546                                                          |
| Largest file                                                                                         | open                                                                                                                                                    |                                                                          |
| Web view process killed                                                                              | The page comes back                                                                                                                                     | run 52966748191, `testThePageComesBackWhenItsProcessIsKilled`            |
| Keyboard at the bottom of a page                                                                     | The field stays above the keyboard (iPad)                                                                                                               | same run, `testAFieldAtTheBottomStaysAboveTheKeyboard`                   |
| Printing                                                                                             | open                                                                                                                                                    |                                                                          |
| Content security policy                                                                              | No change needed; reading a document works                                                                                                              | same run, the share test reads the document through `fetch`              |
| Pencil and palm                                                                                      | A finger arrives as `pointerType=touch`, `pressure=0`, width 65 (iPad simulator). A simulator has no Pencil and no palm                                 | same run, `testPointerEventsOfAFinger`                                   |

> > > > > > > origin/claude/busy-bell-kwfqwb

## Memory with a 300 MB file, before reading in parts

Simulator, resident memory, sampled by the machine. iOS 17.5 (iPhone SE), run 52984861703 (644fd40), test page, which
draws no PDF. This is the state **before** the page reads large files in parts (memory parts A, B and E), to compare with.

| Process            | Opening | From "save" on                |
| ------------------ | ------- | ----------------------------- |
| App                | 289 MB  | 151 MB, 291 MB after the save |
| Web content (page) | 261 MB  | 838 MB (857 MB after)         |

## For a person with a real device

iCloud (a simulator has no account):

1. Put a PDF into iCloud Drive, then in Files choose "Remove Download" for it.
2. In Namat PDF open it through the picker while online: it must download and open. Change, save, and look at it on
   another device.
3. Close the app, restart the device, open it again from the app's recent files: it must open the same file.
4. Remove the download again, switch on flight mode, open it from recent files: the app must say it cannot be read, and
   nothing may hang for good.

Apple Pencil (needs the interface's drawing screen):

1. Draw with the Pencil while the palm rests on the screen: only the Pencil draws.
2. Write down what the page receives: `pointerType` (expected `pen`), `pressure` between 0 and 1, and whether the palm
   arrives as `touch` pointers.
3. Scroll with one finger while the Pencil is away: the page scrolls and nothing is drawn.

## Open

- Most user interface tests use a test page; `RealPageTests` use the app's own interface.
- Not yet run on a simulator: unsaved work after the web storage is emptied, the reader sideways in Arabic, the
  starting language (queued runs got no Xcode 27 machine).
- "Open in" from the Files app, signing with a real team, a real device: not tried.
