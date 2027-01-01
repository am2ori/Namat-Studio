# The stores' view

The phone and tablet app gone through as a reviewer of Apple and of Google would, with no explanation, in Arabic and in
English, on a phone and a tablet size. Seen in the built page with the stand-in for the native part, and in the files of
`mobile/`, `site/` and `listing.md`. **Not seen:** the app on a real device, the systems' own windows, the finished
packages, the forms of the two stores.

Apple's numbers are those of the [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).
Google numbers nothing, so the policy is named. Both are to be read again before submitting.

## Second look, 2027-01-01, after the answers to it

Gone through again with the same eyes. The numbers are those of the first look.

**Closed:** 3 (no other program's name), 4 (a sample per language), 5 (harmless questions), 6 (plain title, small
placeholders), 10 (the licences list has our own and Capacitor; the AndroidX row is on Android only, seen in the code
alone), 13 (the backup is said in the app), 16 (the description speaks of read-only files).

### Still would be refused

| #   | What is left                                                                                                                                                                                                        | Rule                                                                  | What closes it                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | **The privacy policy and support pages are still not there.** `https://namat.umarali.cc/privacy/`, `/en/privacy/` and `/support/` answer "200" with the home page (tried again). A check of the status code passes. | Apple 5.1.1(i), 1.5, 2.1, 2.3.10; Google User Data, Developer contact | Publish the `site/` of this branch, with `SUPPORT_EMAIL` and `PUBLISHER` set first (`../hosting-site.md`) |
| 2   | No pictures for the store page yet                                                                                                                                                                                  | Apple 2.3.3; Google Store listing                                     | Phase 6                                                                                                   |

### Still likely to be asked about

| #   | What is left                                                                                                                                                                               | Rule                                   | Suggestion                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- | -------------------------------------------------- |
| 7   | Mostly done: the notes use the words on the screen. Step 1 says "draw something, then Save", but Save is not on the screen while editing.                                                  | Apple 2.1                              | "draw something, tap Done, then Save"              |
| 8   | "Share > Namat PDF" on iPhone is still not seen on a device                                                                                                                                | Apple 2.1, 2.3.1                       | Try on an iPhone and an iPad                       |
| 9   | The claims are gone ("Private", "Checked"). The second line is still English in the Arabic interface, and the English one shows "APPROVED" twice.                                          | Apple 4.0 (small)                      | Second line in the interface's language, or none   |
| 11  | "About" still holds a name and a version only                                                                                                                                              | Apple 1.5; section 4 of the plan       | Publisher, year, mail address                      |
| 12  | The privacy page still speaks of the computer program and leads to installers for other systems (`site/` is unchanged)                                                                     | Apple 2.3.10, 2.5.2 (question)         | A page for the phone apps alone                    |
| 14  | Four faults with forms are still open (`try.md`), and the answers of a 2.2.6 form are lost after its pages were changed elsewhere                                                          | Apple 2.1, 2.3.1; Google Functionality | Being mended                                       |
| 15  | The message about form fields still covers the top of an open panel                                                                                                                        | Apple 4.0                              | Show it under the panels, or not while one is open |
| 24  | New: the app now says on both systems that the recent list "may be part of the backup your device makes". On Android nothing is backed up, and the privacy page says so: the two disagree. | Apple 5.1.1(i); Google User Data       | Say it on iPhone and iPad only                     |

### Unchanged, for the owner or for a device

17 (encryption and France), 18 (EU trader), 19 (Google's closed test), 20 (memory, not measured), 21 ("Tried on" in the
notes), 22 (icon variants), 23 (`BROWSABLE`).

## The first look

### Would be refused

| #   | What                                                                                                                                                                                                                                                                                                                                                                                                             | Rule                                                                                   | What closes it                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **The privacy policy and support pages are not there.** The app leads to `https://namat.umarali.cc/privacy/`, `/en/privacy/`, `/support/` and `/en/support/`. All four answer "200" with the Arabic home page, byte for byte the same as `/` (tried 2027-01-01). That page offers installers for computers, says the phone app is "coming", and gives no address to write to. A check of the status code passes. | Apple 5.1.1(i), 1.5, 2.1, 2.3.10; Google User Data (privacy policy), Developer contact | Publish the `site/` of this branch. The hosting project needs `SUPPORT_EMAIL` and `PUBLISHER` first (`../hosting-site.md`), or its build fails and the old page stays. Then open all four by hand. |
| 2   | No pictures for the store page yet (`listing.md`)                                                                                                                                                                                                                                                                                                                                                                | Apple 2.3.3; Google Store listing                                                      | Phase 6                                                                                                                                                                                            |

A gate that "opens the address" (plan, section 4) should also look for a sentence of the page itself, or number 1 goes
through it.

### Likely to be refused or asked about

| #   | What                                                                                                                                                                                                                                           | Rule                                                               | Suggestion                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 3   | The sample document says "just like Adobe Acrobat", in Arabic (`src/services/samplePdf.ts`). It is the one document the notes send the reviewer to.                                                                                            | Apple 5.2.1, 2.3.7; Google Intellectual Property, Impersonation    | Take the names out                                                                |
| 4   | The sample document is Arabic only, in the English interface too. A reviewer who reads no Arabic cannot tell what the fields ask.                                                                                                              | Apple 2.1, 4.0                                                     | One sample per language (`scripts/mobile-sample.mjs` already makes both)          |
| 5   | The sample asks for a national identity or register number and a mobile number, and ends "I declare the data above is correct". It looks like a form that collects personal data, in an app that says it collects none.                        | Apple 5.1.1; Google User Data                                      | Ask for harmless things (a title, a date, a choice)                               |
| 6   | The sample's title says "(AcroForm)", and the large box shows "Type here..." in letters several times the size of the others. It looks broken.                                                                                                 | Apple 4.0, 2.1                                                     | Plain title; small placeholder in tall boxes                                      |
| 7   | The notes for the reviewer say "Edit, then Save" and "Fill & sign > Signature". On the screen the bar says **Comment**, **Sign**, **Pages**, **Tools**, **Save**; there is no "Edit", and "Fill & sign" is not written on a phone.             | Apple 2.1                                                          | Use the words on the screen                                                       |
| 8   | The notes say "Share > Namat PDF" for every device. The iPhone app declares the PDF type only and has no share extension; whether and under what words it appears in the share window has to be seen on a device.                              | Apple 2.1, 2.3.1                                                   | Try on an iPhone and an iPad, write what is there, per system                     |
| 9   | Ready stamps print "TOP SECRET" under "Confidential" and "VERIFIED" under "Reviewed", also in the Arabic interface. "Verified" and "Top secret" read as claims of an authority.                                                                | Apple 1.1.6, 2.3.1; Google Misleading claims                       | Second line in the interface's language or none; "reviewed" instead of "verified" |
| 10  | The licences list (full texts, good) leaves out the native parts: Capacitor (MIT) and the AndroidX libraries (Apache-2.0). The app's own licence is not named either.                                                                          | Apple 5.2.1; Google Intellectual Property; the licences' own terms | Add them                                                                          |
| 11  | "About" holds a name and a version number: no publisher, no copyright line, no way to write. The only contact is behind "Support", which leads to number 1.                                                                                    | Apple 1.5; section 4 of the plan (author, seller, copyright)       | Publisher, year, mail address in About                                            |
| 12  | The privacy page also speaks of the computer program and its update check with GitHub, and its header and foot lead to the home page with installers for other systems and to the source code. A reviewer opens this page from inside the app. | Apple 2.3.10, 2.5.2 (question)                                     | A page for the phone apps alone, without those links                              |
| 13  | The page says the recent list may be part of an iPhone's backup; the text inside the app says "kept inside the app only". Both are shown to the same reader.                                                                                   | Apple 5.1.1(i); Google User Data                                   | One sentence about the backup in the app too, or leave the list out of the backup |
| 14  | Faults still open with forms (`try.md`): a reviewer who fills in a form with a turned page, a total or a list with several choices sees a wrong result. The description promises "Fill in form fields".                                        | Apple 2.1, 2.3.1; Google Functionality                             | Being mended                                                                      |

### Small things and questions

| #   | What                                                                                                                                                                                                                      | Rule                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 15  | The message "Found 6 form fields to fill in" lies over the top of an open panel: it covers "Watermark" in Tools and the date switch in Stamps on a tablet.                                                                | Apple 4.0                          |
| 16  | "Saves them back into the file you opened" is not true of a file that arrived read-only; the app then asks for a new name and says so. "Opens your PDF files … and saves them back" could add "where the file allows it". | Apple 2.3.1; Google Metadata       |
| 17  | Encryption: the upload will ask every time. France must be left out of the countries (or declared), and the plan leaves open whether a yearly report to the US government is due. Settle before the first upload.         | Apple 5 (Legal), export compliance |
| 18  | EU trader status: without an answer the app is not offered in the EU. The owner decides.                                                                                                                                  | EU Digital Services Act            |
| 19  | A new personal Google account must run a closed test (testers and days as the console says) before it may publish.                                                                                                        | Google Play, testing requirements  |
| 20  | Memory: the whole file is held several times. A reviewer's large file on a small device is the usual crash. Not measured here.                                                                                            | Apple 2.1; Google vitals, memory   |
| 21  | "Tried on: [devices and systems of this version]" in the notes is still a gap to fill.                                                                                                                                    | Apple 2.1                          |
| 22  | No monochrome layer in the Android icon and no dark or tinted icon for iPhone. Nobody refuses for it; the system tints the icon by itself.                                                                                | quality guidance                   |
| 23  | Android's "Open with" filter carries `BROWSABLE`, which a file opener does not need for `content:` addresses. Harmless, may be asked about.                                                                               | question only                      |

## Looked at, nothing to object to

- Android asks for no permission at all; no backup; the system's usage figures of the web view are switched off. "No
  data collected" fits.
- iPhone privacy manifest names the one reason it needs (free space) and no collection; icon 1024 × 1024 without
  transparency.
- No address outside the app was asked for while going through it, and none opened without a tap.
- Start screen, empty list, settings, every panel: understandable in both languages without explanation; nothing needs an
  account.
- No other system is named inside the app; no price, donation or purchase.
- Covering is called covering, and a signature a drawing, in the description.
