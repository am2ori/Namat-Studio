# Building the phone apps: rules and shared ground

For everybody who builds a part of the Android and iPhone/iPad apps. **Read [`mobile-plan.md`](mobile-plan.md) first**: the
decisions, the store rules (section 4) and what a phase must prove (section 2). This page says how the parts fit together.

## Where things are

| Path                                                                                                                       | What                                                                                                                                 | Who changes it                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `src/platform/nativeDocument.ts`                                                                                           | The agreement between page and native code about files. Read its first comment                                                       | The lead. Needs a change? Say so in your hand-over, with the reason; do not change it yourself |
| `src/platform/mobileNative.ts`                                                                                             | `PlatformAdapter` on top of that agreement, chosen in `src/platform/index.ts` when `__MOBILE__` is true and the native part is there | Android part                                                                                   |
| `src/mobile/`                                                                                                              | Start and interface of the phone apps                                                                                                | Interface part                                                                                 |
| `mobile/web/`, `vite.mobile.config.ts`                                                                                     | Page and build of the phone apps: `npm run build:mobile` writes `dist-mobile/`                                                       | Interface part                                                                                 |
| `mobile/android/`, `mobile/plugins/document/android/`, `.github/workflows/mobile-android.yml`                              | Android app                                                                                                                          | Android part                                                                                   |
| `mobile/ios/`, `mobile/plugins/document/ios/`, `mobile/plugins/document/Package.swift`, `.github/workflows/mobile-ios.yml` | iPhone and iPad app                                                                                                                  | iPhone part                                                                                    |
| `src/components/`, `src/hooks/`, `src/services/`, `src/state/`                                                             | Shared with the desktop and the web app                                                                                              | Anybody, in small steps that leave the desktop as it is                                        |
| `mobile/package.json` and its lock file                                                                                    | Libraries of the native apps                                                                                                         | Anybody, one library at a time, each with a reason in the commit                               |

`__MOBILE__` is a constant of the build. Code behind `if (!__MOBILE__)` is not in the phone apps at all; that is how
everything about other systems, installing the web app and updating itself stays out. In the browser
(`npm run dev:mobile`, `npm run preview:mobile`) there is no native part, and `getPlatform()` falls back to the browser's.

**Files and pictures come through the agreement only.** The finished page has no `<input type="file">` at all: on an iPhone
one that takes pictures offers the camera, which ends an app without a camera permission text, and on Android its answer is
lost when the system ended the app meanwhile. PDF files, also those that are merged in, come from `pick`, pictures from
`pickImage`. Such an input may stand behind `import.meta.env.DEV`, which the build drops. Tests and pictures in the browser
put a stand-in for the native part into the page before it loads (`window.Capacitor.Plugins.NamatDocument`), so they run the
page that ships. `scripts/check-mobile-page.mjs` looks through `dist-mobile/` for this and for words that do not belong there.

The apps need Node 24 (`/opt/node24/bin` in the cloud sessions): `cd mobile && npm ci && npx cap sync android` (or `ios`).

## Rules

1. **Nothing for the stores is guessed.** Section 4 of the plan has the links. If your part touches a rule, read it.
2. **Proof, not statements.** Done means: tests that fail without your change, and a log, a picture or a green run that the
   lead can open. What you could not try is written down as "not tried", never left out.
3. **The desktop and the web app must not change** in how they look, act or load. Before every push: `npm run format:check`,
   `npm run lint`, `npx tsc -b`, `npm test`, `npm run build`, `npm run check:bundle` (230 KB, do not raise it), and
   `npm run test:e2e -- --workers=4 --trace off --reporter=line` when anything outside `mobile/` and `src/mobile/` changed.
4. **Arabic and English, right to left and left to right**, in everything a person sees or a screen reader says.
5. **No permission, no address in the network, no library that sends anything.** A new library needs a licence that fits
   Apache-2.0, and an entry in `THIRD_PARTY_NOTICES.md`.
6. **No workarounds that hide a fault.** No switched-off or skipped tests, no waiting times instead of a condition, no
   swallowed errors. A cause that is not understood is reported as such.
7. **Small commits** with plain words about what changed for the user, ending with the co-author line you were given and
   nothing about sessions or people. The repository is public: no personal data, keys or addresses, not in tests or
   pictures either (the one public key is named in `mobile-plan.md`). Sample documents use invented people.
8. **Only your own branch.** Never `main`, no tags, no releases, no pull requests, no comments on GitHub. Never touch the
   websites of the two stores. Refused actions are reported, not worked around.
9. **Machines on GitHub:** a workflow outside `main` cannot be started by hand. Give yours `workflow_dispatch` and `push`
   limited to `claude/**` and to your paths. Its jobs use `continue-on-error: true` on every branch but `main` and write the
   real result into the job summary, because a red run sends the owner a mail. So **read the logs**: green means nothing by
   itself. Commits that need no machine carry `[skip ci]`. Actions are pinned like in the other workflows.
10. **Hand-over:** `docs/mobile/<part>.md` with what was decided and why, how to run and test it, answers to the questions
    of section 1 of the plan with their proof, what is open. Short: the next one reads it before the code.
