# Android and iPhone/iPad: the whole road

Status: **being built** since 2026-12-31. The owner said to begin; the open points of section 9 come back before phase 7.
How the parts fit together: [`mobile-work.md`](mobile-work.md).
Store rules were read on 2026-12-31 from the official pages linked here; every rule is read again before submitting
(phase 8), because both stores change them.

Nobody can promise that a human reviewer never refuses an app. What this plan does: every known reason for a refusal has
one row in section 4, with the proof that closes it, and nothing is submitted while a row is open. Section 7 holds what
happened to other developers; those are reports, not rules.

## 1. Decisions

| Question | Decision | Why |
| --- | --- | --- |
| How it is built | The existing app inside a native app made with **Capacitor 9**, plus **our own native document part** in Kotlin and Swift | Keeps every function and test we have (about 20,000 lines). A rewrite in Kotlin and Swift would build and test all of it twice again. Tauri has no mobile printing, and a web view that dies on Android takes the whole app with it ([wry 1901](https://github.com/tauri-apps/wry/issues/1901)) |
| Desktop | Stays on Tauri, untouched | It works and is tested |
| Files | Opened where they are and saved back into the same file when the sender allows it, otherwise as a copy, and the app says which | Ready-made pickers only hand over copies, so this is our own native part |
| Name | **نمط PDF** and **Namat PDF** | On 2026-12-31 no app with this name was found on Google Play; several are called "Namat" alone, so "PDF" always stays in the name. Apple's search did not answer: to be checked there by hand, and in trademark registers |
| Price, countries | Free, no ads, no donations. Everywhere except France and mainland China in the first version | Those two ask for papers of their own. Both can be added later |
| Lowest Android | **Android 10**, with web view 119 or newer | [94 %](https://composables.com/android-distribution-chart) of the devices, and the oldest system whose web view still gets security updates: Chrome and web view [ended Android 8 and 9](https://groups.google.com/a/chromium.org/g/chromium-dev/c/vEZz0721rUY) in 2025. The app says so on an older web view and never stays blank |
| Lowest iPhone, iPad | **17.4** | PDF.js as we ship it needs `Promise.withResolvers` and `AbortSignal.any` |
| Built with | Xcode 27 and the iOS 27 SDK, Android target API 37 | Apple asks for that SDK from April 2027, Google for API 36 today |
| Devices | Phones **and** tablets from the first version | Apple reviews on iPad too (2.4.1); Android 16 ignores fixed orientations on large screens |
| Functions | All of the desktop app, except: installing the web app, the app's own updater, anything about other systems | Store rules, section 4 |
| Data | Nothing leaves the device. No accounts, analytics, ads, donation links or remote code | "Data not collected" stays true, and most policies then do not apply |
| Identifier | `studio.namat.pdf` on both | Same as the desktop app. It can never be changed after the first upload |

Settled only by a trial (phase 1): which apps allow saving into the file they sent; opening in place from iCloud after a
restart; the largest file a phone with little memory manages; reading parts of a file on Android; what is left after the
system killed the web view, or the app while the file picker was open ([Capacitor 8592](https://github.com/ionic-team/capacitor/issues/8592));
the Arabic keyboard at the bottom of a page; Apple Pencil with the palm resting; printing; and whether Capacitor 9 starts on
iOS 17 ([one unconfirmed report](https://github.com/ionic-team/capacitor/issues/8844) says it does not; way back: Capacitor 8.5 or later).

## 2. Phases

A phase ends with its **gate**: a proof somebody else can look at (a log, a picture, a green run), not a statement.

| | Phase | Contents | Gate |
| --- | --- | --- | --- |
| 0 | Accounts and names | Section 9. Name searched in both stores and in trademark registers, then reserved. Support address, privacy page address | Names reserved, access keys stored as GitHub secrets |
| 1 | Trials | A bare app on both systems that answers the open questions of section 1. Thrown away afterwards | One line and one log or picture for each question; section 1 corrected if something turned out differently |
| 2 | Foundation | `mobile/` with both projects; a mobile build of the interface without the desktop and web-app parts; builds and tests on GitHub's machines; the **store gate** (section 5) | A signed test build of both, made by a machine; store gate green |
| 3 | Documents | The native part: open, "open with", save, save as, share, receive, print; drafts and signatures in the app's own files, not in the web view's storage | Every way in and out of a file tried on both systems; app killed in the middle of an edit, nothing lost |
| 4 | Phone interface | See section 3 | Every control reachable and used, phone and tablet, upright and sideways, Arabic and English |
| 5 | Use like a person | The every-control test on emulator and simulator; large, damaged, protected, rotated and Arabic files; no network; little memory; update over an older version. Then real devices | All green, and the owner's own devices without a fault |
| 6 | Store material | Privacy page, support page, texts, pictures taken from the real build, answers to every form, notes for the reviewer; all in Arabic and English | Each answer has a line that says why it is true |
| 7 | Test with people | TestFlight; Google's closed test where the account needs it: at least 12 people for 14 days without a gap (we ask 20) | Their reports answered and fixed |
| 8 | Submitting | A session that built nothing checks section 4 against the final builds and today's rules. The owner says yes. Both stores on the same day | Every row of section 4 closed; accepted |
| 9 | Afterwards | Crash and memory numbers of both consoles, answers to reviews, duties with a date (section 6) | – |

Phases 3 and 4 run side by side. Material of phase 6 starts during phase 4, its pictures only after phase 5.

## 3. The phone interface

Measured on 2026-12-31 with the present app at 412×839 and 375×667: files open, all functions answer, but the words of the
top menu lie on top of each other, all 41 controls of the open document are smaller than 40 pixels, and seven or eight are
only reached by pushing a row sideways. So this is a design of its own, on the same functions:

- Everything that is pressed is at least 48×48 dp / 44×44 pt. Main actions within reach of the thumb.
- Safe areas, notch, keyboard, both directions of reading, large system font, dark mode, rotation without losing an edit.
- Android's back gesture closes what is open, step by step, and never throws work away.
- Finger scrolls, pen draws; palm on the screen changes nothing. Hardware keyboard keeps its shortcuts.
- TalkBack and VoiceOver can use every function.
- It must not cost the desktop anything: loaded only on phones and tablets, own size budget (the desktop's first load is
  at 228.7 of 230 KB).

## 4. What gets an app refused, and what closes it

"Gate" = checked by a machine at every commit (section 5).

| Rule | In this app today | Closed by |
| --- | --- | --- |
| Apple [2.3.10](https://developer.apple.com/app-store/review/guidelines/): no names of other mobile systems | **Would be refused:** `AboutVersionModal.tsx` names Windows, macOS, Android and iOS; `InstallAppModal.tsx` explains installing on Android; the welcome text says "desktop suite" | Not in the mobile build. Gate searches the finished packages |
| Apple 2.5.2, Google [Device and network abuse](https://support.google.com/googleplay/android-developer/answer/9888379): no updating itself, no code from outside | **Would be refused:** updater and service worker | Not in the mobile build. Gate |
| Apple 4.2: more than a repackaged website; Google: enough use, no crash | Interface looks like a computer program on a phone | Phases 3 and 4; the notes for the reviewer show open with, save in place, share, print, offline |
| Apple 5.1.1, Google [User data](https://support.google.com/googleplay/android-developer/answer/10144311): privacy policy in the store **and** in the app, also when nothing is collected | Missing; the text about the update server would be wrong on phones | Own page in both languages, linked in About. Gate opens the address |
| Apple 1.5: a support page with a real way to write to us | Missing | Support page with an address |
| Apple 2.1, Google pre-launch report and vitals: crashes, dead buttons, blank window | Unknown for large files | Phases 1 and 5; message on an old web view |
| Google [memory limits](https://support.google.com/googleplay/android-developer/answer/19029379) from 2027-02-15 | The whole file is held several times | Phase 1 measures, phase 3 fixes, phase 5 repeats. Within the limits, see `mobile/android.md`, "Large files" |
| Google [all-files access](https://support.google.com/googleplay/android-developer/answer/10467955): not allowed for choosing files | – | Only the system's own pickers. Gate: list of permissions is empty except those agreed here |
| Apple 2.5.15: Files and iCloud when choosing | – | System document picker |
| Apple 2.4.1, Android 16: tablets, any orientation, resizable | – | Phase 4 |
| Apple privacy manifest, Capacitor is on [the list](https://developer.apple.com/support/third-party-SDK-requirements/); scene life cycle; launch screen | – | Phase 2. Gate |
| Google: target API, App Bundle, 64 bit, [16 KB pages](https://developer.android.com/guide/practices/page-sizes), edge to edge | – | Phase 2. Gate |
| Google Data safety, Apple App Privacy: must match what the app does | Nothing is sent | Traffic of the finished app recorded in phase 5: none |
| Encryption ([Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption)): PDF passwords use AES of our own library | – | France needs a declaration, so the first version leaves France out. `ITSAppUsesNonExemptEncryption` is left out on purpose: Apple then [asks at every upload](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption), and the owner answers truthfully that the app has standard AES of its own beside the system's, and that it is not offered in France. A fixed "NO" would claim an exemption nobody has confirmed for us. Apple also [mentions](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations) a yearly report to the US government for some apps: open, to be settled before the first upload. US rules: public source code with standard encryption needs no notice ([15 CFR 742.15(b)](https://www.ecfr.gov/current/title-15/section-742.15)), so the repository stays public; the finished app is checked again in phase 6 |
| False or unprovable claims | "Official stamps" | "Ready stamps", no emblems of authorities; signature is called a drawn signature, never "certified"; whiteout is called covering, never removing |
| Names, pictures and fonts of others | Fonts are OFL, libraries MIT, ISC, Apache | List of licences inside the app; own sample documents with invented people; own icon |
| Apple 3.1.1: payment outside the store | None | No donation or purchase link, also not on the page the About dialog leads to |
| Metadata: no prices, ranking words, other brands, emoji | – | Texts in `mobile/listing.md`, checked against the limits of both stores by a unit test |
| Author in the app, seller in the store and copyright line must fit together | To be compared with the accounts | Phase 0 |
| Google: closed test too thin (new personal accounts) | – | 20 people, a list of things to try, reports answered |
| Google: name or address differs between documents, payment profile and account | – | Phase 0, before paying |

Does not apply, as long as section 1 stays true: account deletion, sign-in with Apple, user content, purchases, ads, AI
content, families policy (audience 13 and older), foreground services, location, tracking question.

## 5. The store gate

A script that opens the finished `.aab` and `.ipa`, not the source, and fails the run when it finds: words about other
systems; the updater, a service worker or an address the app loads code from; a permission that is not agreed here; a
wrong target or lowest version; a library without 64 bit or 16 KB pages; a missing privacy manifest, launch screen or
scene entry; text in only one language; a missing licence; a dead address of the privacy or support page. It is tested
with packages that hold each fault on purpose.

## 6. Dates that bind

| Date | Duty |
| --- | --- |
| 2027-01-12 | Apple: new answers on age rating |
| 2027-02-01 | Google: trader or not, for every account; 16 KB pages for every update |
| 2027-02-15 | Google: memory limits; DEX code of more than 10 MB must be shrunk (ours: 0.9 MB) |
| 2027, day not announced | Android: developers verified worldwide, also for files installed outside the store |
| 2027-04 | Apple: iOS 27 SDK; pictures for iPhone Duo |
| Every year | Apple membership; Google raises the target API in August |

Waiting that no work shortens: company number (D-U-N-S) up to 30 days, account checks some days, Google's closed test 14
days plus up to 7 for the answer, first review of each store up to a week or more.

## 7. What happened to others

Searched on 2026-12-31. Forums mostly show people with problems, so nothing here says how often it happens.

| Report | What we do |
| --- | --- |
| Developer accounts at Apple closed for "fraudulent conduct"; [one owner](https://news.ycombinator.com/item?id=47232860) had let an AI tool fill in the forms and suspects that. Never confirmed | **No machine and no AI ever operates the websites of the two stores.** The owner types, from prepared texts. Machines only use the documented upload interfaces |
| [An account closed](https://news.ycombinator.com/item?id=47713756) while being changed from person to company | Type of account settled before anything is uploaded, not changed in the middle |
| New accounts get a list of questions first: recording from a real device, devices tested, purpose, audience, services, differences between countries | All of it in the notes for the reviewer at the **first** submission |
| First reviews that took one to several weeks, also for testers from outside in TestFlight | No date is promised; testers from inside do not need that review; a waiting submission is not withdrawn and sent again |
| Capacitor apps refused as "not different enough from web browsing" although native functions had been added | Nothing loaded from the network, no browser look; the notes list what works in flight mode and what other PDF apps lack |
| Faults only seen by the reviewer, on an iPad | Release build tried on a real iPad, above all text fields and opening files |
| Refused again after an answer in general words | Answer point by point with the place in the app; ask which element is meant; one appeal; Apple's appointment with App Review |
| The EU question whether one is a trader: a free app without purchases was accepted as "not a trader" and no address was shown | The owner decides; every purchase or tip later changes the answer |
| Google Play refuses the first upload over its interface | First upload by hand |
| Google Play accounts closed as ["associated"](https://support.google.com/googleplay/android-developer/thread/451690157) with another closed account, some within a week. Suspected: shared computer, network, card, or once having been a member of someone else's account | Before an account is opened or used: does the owner have, or did they ever have access to, another one? Own device, card and network, no VPN |
| Publishing refused [although 12 people had tested for 14 days](https://support.google.com/googleplay/android-developer/thread/481992307), with no exact reason. Accepted ones had 15 to 20 people who really used the app, wrote to the developer and got updates | People we know, no testers for sale. A list of things to try, a log of every report and what was done, two or three updates in the 14 days, precise answers. One refusal is planned for in the time |
| Changing a personal Play account into a company's: smooth for one, for another all apps vanished. Company numbers refused because name or address differed by one word | Type chosen before opening; papers compared letter by letter first |
| A crash only on Google's test devices; an app refused for all-files access | Google's pre-launch report free of faults before anyone else gets the app; system file picker only |
| First reviews at Google from one day to over two weeks | Nothing in the listing is changed while it waits |

What Arabic-speaking users write about PDF apps on Google Play (496 reviews of 2025 and 2026, counted roughly), most
frequent first: advertising; praise for being easy; functions that suddenly cost money; Arabic letters reversed or
separated; work lost while saving; account or network demanded; slow or failed opening and sharing. So: without
ads and offline are said in the long description, never in the name, icon, pictures or short description, and the price
nowhere, the stores show it
([Google](https://support.google.com/googleplay/android-developer/answer/9866151) does not want price words there); Arabic typed, saved and read again **in other apps** is a gate of phase 5; a
save never damages the original and says where the file went; opening takes one step.

## 8. How the work is divided

One session leads, the others build. Builders run on Sonnet.

- **Lead:** keeps this file, writes each task with its proof, reads every change, runs the suites again, merges, reports to
  the owner. Builds nothing itself that nobody else would check.
- **Builders**, at most three at the same time, each with a session and a branch of its own:

| Part | Branch | Phases |
| --- | --- | --- |
| Android: trials, project, document part, `mobileNative.ts`, machine | `claude/mobile-android` | 1, 2, 3 |
| iPhone and iPad: trials, project, document part, machine | `claude/mobile-ios` | 1, 2, 3 |
| Interface for phones and tablets | `claude/mobile-interface` | 4 |
| Store gate | later | 2 |
| Drafts, tests like a person | later | 3, 5 |
| Privacy and support pages, texts, pictures, answers | later | 6 |
| Independent check before submitting: reads and tries only | later | 8 |

- A builder is done when its proof is there, the desktop's own suites are green, and it wrote down what it could not try.
  The next builder gets that note.
- The lead merges the branches of the builders into the working branch. `main` gets it only with the owner's yes. Nobody but the owner publishes,
  submits, accepts an agreement or answers a legal question, and no session ever asks for a password in the chat.
- Keys live only in GitHub secrets. One exception: `mobile/android/app/trial.keystore` is public on purpose. It signs only
  the trial builds, so that a newer one installs over the older, and the store gate refuses a release signed with it. No name, address or phone number of the owner in the repository: it is public.

## 9. Open with the owner

Answers about the owner and the accounts are never written here: this repository is public.

1. Google Play: settled, a new **organisation** account, so the closed test of phase 7 is not demanded; a smaller one is
   done all the same. Needs, in this order: a D-U-N-S number, a verified website of the organisation, its registration
   document and the ID of somebody who represents it, the same name and address letter by letter in all of them. Address,
   phone and e-mail become public. The seller differs from the one at Apple: the privacy page names both.
2. Support address shown to the public. **Without it neither store accepts the app.**
3. Address of the product's page: the privacy and support pages become part of it, in both languages.
4. An iPhone, better also an iPad, for the real test. Android is there.
5. Five to ten people for the smaller test.
6. Later, step by step with instructions: App Store Connect key, Google service account, signing keys as GitHub secrets.
