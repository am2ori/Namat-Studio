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
| The icon has a dark and a tinted look, made from `public/icon.svg` by `scripts/icon.mjs`                        | Same mark in all three; the dark one lies on the system's ground, the tinted one is grey for the system to colour                                                                                                                                                                       |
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

## What "About" says of the owner

"About" in the app names the publisher, a copyright line with the year of the build, and an address to write to (a tap
opens the mail app). The repository holds none of them. They are read from `PUBLISHER` and `SUPPORT_EMAIL` when
`npm run build:mobile` runs, the names and the checks that the site uses (`../hosting-site.md`); a wrong value fails the
build, and without them "About" shows the name and the version alone. The year needs no variable. The store gate notes a
build without the two values, and refuses it with `--release`.

**To set (the owner):** on the Mac that makes the archive for the store, both before the build:

```
PUBLISHER='…' SUPPORT_EMAIL='…' npm run build:mobile && (cd mobile && npx cap sync ios)
```

The machine takes them from the repository's variables of the same names (GitHub, Settings, Secrets and variables,
Actions, "Variables"); what it archives is unsigned.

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

- `xcode-27`: one job for unit tests, build, unsigned archive and the store gate (`store/gate.py`); then iPhone 17 Pro Max
  and iPad Pro 11" (iOS 27) in two jobs side by side, with the apps the first job built. The machines are scarce: a job
  may wait, or not get one ("not acquired by Runner of type hosted").
- The first start of a fresh simulator takes five to seven minutes: that is the step before the tests, not the app.
  Starting simulators while the build runs made the build ten times slower (run 53042025541).
- `macos-15`: iOS 17 on an iPhone SE, with the app that Xcode 27 built. Xcode 27 offers no iOS 17 simulator.
- `[probe]` in the message of a commit runs only the tests named in the workflow, on one machine.

## The pickers on the simulators

- iOS 27: another app's folder in "On My iPhone" does not open, not even in the system's own Files app (run 52984861703).
  The tests put their files straight into "On My …"; the one test of another app's folder runs on iOS 17 only.
- iOS 17: the picker remembers the last folder, also after the app is installed anew. The test of another app's folder
  runs last.
- A tap on a file is now and then lost on a slow machine; the test taps again and says so.

## Answers to the questions of the plan

All from run 53087662876 (6ae8b54) unless a line says otherwise: iPhone SE with iOS 17.5, iPhone 17 Pro Max and iPad
Pro 11" with iOS 27.2, all simulators.

| Question                                                                                             | Answer                                                                                                                                                                                                              | Test                                                           |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Start on iOS 17                                                                                      | Starts, with the UIKit start                                                                                                                                                                                        | every test of the iOS 17 job                                   |
| Open in place from "On My …", save into the same file, reopen after the app was ended and save again | Works on all three, on the test page and on the app's own interface                                                                                                                                                 | `testOpenThroughThePicker…` (`DocumentTests`, `RealPageTests`) |
| The same from another app's folder                                                                   | Works on iOS 17. Not possible on the iOS 27 simulators                                                                                                                                                              | `testAnotherAppsFolderOpenSaveInPlaceAndReopen`                |
| A file shared from another app that is not running                                                   | 40 of 40 on iPhone (iOS 27), 20 of 20 on iOS 17 (every run since tries 15 and 8, to stay within the machine's time), 10 of 10 on each of the three. One test of one share failed on both iOS 27 devices, see "Open" | `ColdStartTests`, `testSentFromAnotherApp…`                    |
| Largest file                                                                                         | 300 MB opens and saves byte for byte on all three. Beyond: not tried; a simulator has the Mac's memory                                                                                                              | `testALargeFileOf300MegabytesOpensAndSaves`                    |
| A scan of 150 MB in 30 pages on the app's own interface                                              | First page 1.1 to 1.2 s after picking; the draft is there 1.1 to 2.4 s after Home                                                                                                                                   | `testTheDraftOfALargeFileIsThereSoonAfterHome`                 |
| App ended in the middle of a save                                                                    | The old document stays                                                                                                                                                                                              | `testTheAppEndedInTheMiddleOfASaveLeavesTheOldDocument`        |
| Page ended in the middle of a save                                                                   | The save goes on, the next page knows it as its own                                                                                                                                                                 | `testASaveThatOutlivesItsPageIsConfirmed…`                     |
| Web view process killed                                                                              | The page comes back                                                                                                                                                                                                 | `testThePageComesBackWhenItsProcessIsKilled`                   |
| Web storage emptied                                                                                  | Unsaved work comes back from the app's draft, and "Save" writes it                                                                                                                                                  | `testUnsavedWorkSurvivesAnEmptiedWebStorage`                   |
| Keyboard at the bottom of a page                                                                     | The field stays above the keyboard                                                                                                                                                                                  | `testAFieldAtTheBottomStaysAboveTheKeyboard`                   |
| Printing                                                                                             | The system's print dialog opens and can be cancelled. Nothing was printed                                                                                                                                           | `testShareAndPrintDialogsAndSaveAs`                            |
| Content security policy                                                                              | No change needed                                                                                                                                                                                                    | every test that reads a document                               |
| Backup                                                                                               | `Library/WebKit` and the app's own folders are marked "not in the backup" on all three. Apple calls the mark guidance to the system, not a guarantee                                                                | `storage-report.sh`                                            |
| Pencil and palm                                                                                      | A finger arrives as `pointerType=touch`, `pressure=0`. A simulator has no Pencil and no palm                                                                                                                        | `testPointerEventsOfAFinger`                                   |

## Memory with a 300 MB file

Simulator, resident memory, sampled by the machine: iOS 17.5 (iPhone SE), test page, which draws no PDF and reads the
file whole.

| File   | App, opening / from "save" on | Page, opening / from "save" on |
| ------ | ----------------------------- | ------------------------------ |
| 50 MB  | 290 / 235 MB                  | 319 / 446 MB                   |
| 150 MB | 293 / 225 MB                  | 549 / 557 MB                   |
| 300 MB | 281 / 197 MB                  | 837 / 1044 MB                  |

## Store pictures

`[pictures]` in a commit's message takes them (`scripts/pictures.sh`, `tests/UITests/StorePictures.swift`, which reads
`mobile/store-pictures/scenes.json`): one job for each of iPhone 17 Pro, iPhone 17 Pro Max and a 13-inch iPad, then one
artifact `store-pictures`, checked for size and transparency.

- The signature's strokes are one unbroken path each, made from XCTest's own event classes, which are not public. A chain
  of drags came out dashed. If the classes are missing the scene fails; the agreed other way is to give the strokes to the
  pad as page events.
- Where something lies on the page is asked of the page through a hook of debug builds; presses, taps, drags and the
  picker are real.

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

- **A share that opens the app with nothing in it (iOS 27 simulators), cause unknown.** Seen in full runs three times in
  the last four tries of `testSentFromAnotherAppAtAColdStartAndWhileRunning`, and once in
  `testSentFromAnotherAppTenColdStarts`; in the runs with notes, the app's scene was handed 0 addresses and no activity
  and was not asked to open one afterwards. A probe of that test's way had 24 of 24 arrive (12 on iOS 27, 12 on iOS 17,
  run 53097774968, `ShareProbeTests`; each file with a name of its own, first on a fresh installation). That settles
  neither where it comes from nor that it is gone. The test shares a second time only when the notes show that nothing
  was handed over, and the run says how often (`NAMAT-MISS`, a warning on the run's page).
- **The app cannot tell such a start from any other.** On the iPad (run 53111862874) the launch that brought nothing was
  noted like a tap on the icon: no launch options, a scene with 0 addresses and no activity, and nothing asked
  afterwards. A share that arrives connects the scene with 1 address. So no sentence is shown to the person, who finds
  the app on its start screen. The system's own log of that moment was not kept by the run.
- Once, on the iPad simulator, the app could not be ended after a save (run 53076991485). It did not happen again.
- The last run of every test on the code of 2.2.8 (run 53251716497): iPhone SE, iPhone 17 Pro Max and iPad Pro green,
  the iPad at its third attempt. Before that the simulators failed three times at a start or in the system's picker
  (one app "does not have a process ID", the tests' own second app did not start, "Browse" went away before it was
  pressed), and one test that takes three minutes took 35, so the time ran out. None of it came twice on one device.
- "Open in" from the Files app, signing with a real team, a real device, iCloud, a Pencil: not tried.
