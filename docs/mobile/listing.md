# What the stores show

The words for Google Play and the App Store, in Arabic and English. The owner copies them by hand (no machine fills in the
forms of the stores, see section 7 of `../mobile-plan.md`). `tests/unit/storeListing.test.ts` checks every field below
against its limit and against the words the stores do not accept, so change them here and nowhere else.

Read on 2026-12-31: [Google, set up your app](https://support.google.com/googleplay/android-developer/answer/9859152),
[preview assets](https://support.google.com/googleplay/android-developer/answer/9866151),
[metadata policy](https://support.google.com/googleplay/android-developer/answer/9898842),
[good listings](https://support.google.com/googleplay/android-developer/answer/13393723); Apple,
[version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information),
[product page](https://developer.apple.com/app-store/product-page/). To be read again before submitting.

- Apple counts keywords in bytes on one of its pages and in characters on another. The stricter one is taken: an Arabic
  letter is two bytes.
- The price is not mentioned anywhere, although the app costs nothing: both stores show it themselves, and price words are
  a reason to refuse a text. "No ads" stands in the long description only.
- No other system, app or company is named. The same long description therefore fits both stores.
- Nothing is promised that the app cannot show. The last section says where each statement comes from.

## Arabic

### name · 30 characters

```text
نمط PDF
```

### subtitle (Apple) · 30 characters

```text
قراءة ملفاتك وتوقيعها وتعديلها
```

### short description (Google) · 80 characters

```text
اقرأ ملفات PDF وعلّق عليها وعبّئها ووقّعها. ملفاتك لا تغادر جهازك.
```

### promotional text (Apple) · 170 characters

```text
افتح ملف PDF من أي تطبيق، وعلّق عليه وعبّئه ووقّعه، ثم احفظه في مكانه. بالعربية والإنجليزية، ويعمل بدون إنترنت.
```

### keywords (Apple) · 100 bytes

```text
قارئ,توقيع,تظليل,دمج,تعبئة,نموذج,مستند,ختم,ضغط
```

### description · 4000 characters

```text
يفتح «نمط PDF» ملفاتك وتعمل عليها ثم تحفظها في الملف نفسه الذي فتحته، أو باسم جديد إذا كان الملف للقراءة فقط. كل شيء يجري على جهازك، ويعمل بدون إنترنت.

القراءة
• تمرير مستمر، أو صفحة بصفحة، أو صفحتان معاً
• بحث في النص العربي والإنجليزي
• الفهرس وصور الصفحات للتنقل السريع
• ورق ليلي للقراءة في الظلام، وعرض تقديمي بملء الشاشة

التعليق
• تظليل، ورسم بالإصبع أو القلم، وملاحظات ونصوص
• مستطيلات ودوائر وأسهم بالألوان والأحجام التي تختارها
• تغطية جزء من الصفحة بلون أبيض

التعبئة والتوقيع
• تعبئة حقول النماذج، وإضافة علامة صح أو خطأ أو التاريخ
• ارسم توقيعك أو خذه من صورة، ويبقى جاهزاً للمرة القادمة
• أختام جاهزة، وصور من جهازك

الصفحات
• تدوير الصفحات ونقلها ونسخها وحذفها، وإضافة صفحة فارغة
• دمج ملف آخر، واستخراج صفحات في ملف جديد

الإنهاء
• تصغير حجم الملف، وكلمة سر، وعلامة مائية، وترقيم الصفحات
• حفظ في الملف نفسه أو باسم جديد، ويخبرك التطبيق أين حُفظ
• مشاركة وطباعة، وحفظ الصفحة كصورة

الخصوصية
• لا حساب، ولا إعلانات، ولا جمع لأي بيانات
• الصورة التي تضيفها لا تحمل معها مكان التقاطها ولا وقته

للعلم
• التوقيع هنا رسم على الصفحة، وليس شهادة رقمية
• التغطية تُخفي ما تحتها عن العين ولا تحذفه من الملف
• الملف المحمي يُفتح إذا كنت تعرف كلمة سره
```

## English

### name · 30 characters

```text
Namat PDF
```

### subtitle (Apple) · 30 characters

```text
Read, sign and edit your files
```

### short description (Google) · 80 characters

```text
Read, mark, fill in and sign PDF files. Your files stay on your device.
```

### promotional text (Apple) · 170 characters

```text
Open a PDF from any app, mark it, fill it in, sign it, and save it back where it was. In Arabic and English, and it works without the internet.
```

### keywords (Apple) · 100 bytes

```text
reader,editor,annotate,highlight,fill,form,merge,compress,signature,arabic,stamp,notes,document
```

### description · 4000 characters

```text
Namat PDF opens your PDF files, lets you work on them, and saves them back into the file you opened, or under a new name where that file is read-only. Everything happens on your device, without the internet.

READING
• Scroll through, go page by page, or see two pages together
• Search in Arabic and English text
• Contents and page pictures to get around quickly
• Night paper for dark rooms, and full screen presentation

MARKING
• Highlight, draw with a finger or a pen, add notes and text
• Boxes, circles and arrows in the colours and sizes you choose
• Cover a part of a page with white

FILLING IN AND SIGNING
• Fill in form fields, add a tick, a cross or the date
• Draw your signature or take it from a picture, and keep it for next time
• Ready stamps, and pictures from your device

PAGES
• Turn, move, copy and delete pages, or add a blank one
• Merge another file, or take pages out into a new one

FINISHING
• Smaller files, a password, a watermark, page numbers
• Save into the same file or under a new name: the app tells you where it went
• Share, print, or save a page as a picture

PRIVACY
• No account, no ads, no data collected
• A picture you add does not carry along where and when it was taken

GOOD TO KNOW
• A signature here is a drawing on the page, not a digital certificate
• Covering hides what is under it from view and does not remove it from the file
• A protected file opens if you know its password
```

## Pictures

Made by a machine, with our own sample documents and invented people, never drawn by hand. All of it is in
`mobile/store-pictures/`:

| What                          | Where                  | Made by         |
| ----------------------------- | ---------------------- | --------------- |
| The sample documents          | `documents/<ar or en>` | `documents.mjs` |
| The scenes, in their order    | `scenes.json`          | written by hand |
| Icon and feature graphic      | `graphics/`            | `graphics.mjs`  |
| A trial of the scenes, no use | not in git             | `trial.mjs`     |

The pictures of the app itself are taken on the systems (emulators and simulators) from `scenes.json`: not yet made.
The trial shows each scene in a desktop browser with a stand-in for the phone; its pictures are not for a store.

| Store  | Picture                             | Size                                                          |
| ------ | ----------------------------------- | ------------------------------------------------------------- |
| Google | Icon                                | 512 × 512, PNG, a full square with nothing see-through        |
| Google | Feature graphic, both languages     | 1024 × 500, PNG without transparency                          |
| Google | 7 of a phone, both languages        | 1080 × 1920 (9:16, which Google asks for to recommend an app) |
| Google | 7 of a tablet, both languages       | 2560 × 1440 (16:9; a 16:10 screen is not accepted)            |
| Apple  | 7 of an iPhone, both languages      | 1206 × 2622                                                   |
| Apple  | 7 of a large iPhone, both languages | 1320 × 2868                                                   |
| Apple  | 7 of a 13-inch iPad, both languages | 2064 × 2752                                                   |

Both iPhone sizes, because Apple's page contradicts itself: "Required device sizes" names the medium display with Dynamic
Island, and its table says of the large display with Face ID "Required if app runs on iPhone and screenshots for iPhone with
Dynamic Island (large display) aren't provided".

Rules for every picture: no transparency (Apple and Google), the app in use, no price, rank or call to do something,
nothing of the other system, a clean status bar (full battery and signal, no notifications).

Where the rules were read, on 1 January 2027:

- <https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications>
- <https://developer.apple.com/app-store/product-page/>
- <https://developer.apple.com/app-store/review/guidelines/> (2.3)
- <https://support.google.com/googleplay/android-developer/answer/9866151>
- <https://support.google.com/googleplay/android-developer/answer/9898842>
- <https://developer.android.com/distribute/google-play/resources/icon-design-specifications>

### Alternative texts at Google

One for each picture, at most 140 characters, named as the scene is in `scenes.json`.

| Scene  | Arabic                                                                          | English                                                                                                             |
| ------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| sign   | اتفاقية عليها توقيعان، وتحتها أزرار التعليق والتوقيع والصفحات والأدوات والحفظ.  | An agreement with two signatures, above the buttons for comments, signing, pages, tools and saving.                 |
| form   | استمارة حجز قاعة، خاناتها مملوءة ومربعاتها مؤشَّرة.                               | A room booking form with its boxes filled in and its choices ticked.                                                |
| markup | صفحة تقرير فيها جملة مظللة ودائرة حول أعلى عمود في الرسم، وأدوات التعليق تحتها. | A report page with a highlighted sentence and a circle round the tallest column of a chart, with the marking tools. |
| search | بحث عن كلمة «النعناع» في تقرير، وقد ظُلّلت مواضعها في الصفحة.                     | A search for “mint” in a report, with each place it stands marked on the page.                                      |
| pages  | صور مصغرة لصفحات تقرير، اختيرت منها صفحتان لتدويرهما أو نقلهما أو حذفهما.       | Small pictures of a report’s pages, two of them chosen to be turned, moved or removed.                              |
| tools  | قائمة أدوات المستند: علامة مائية وترقيم وتصغير وكلمة سر واستخراج وتصدير.        | The list of document tools: watermark, page numbers, smaller file, password, extract and export.                    |
| night  | صفحة تقرير فيها رسم بياني على ورق ليلي داكن.                                    | A report page with a chart on dark night paper.                                                                     |

## Answers to the forms

| Question                       | Answer                                                      | True because                                                                  |
| ------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Category                       | Productivity                                                | –                                                                             |
| Google, Data safety            | No data collected, none shared                              | The app may not use the internet at all on Android: the permission is missing |
| Apple, App Privacy             | Data not collected                                          | Nothing in the app opens a connection; recorded once more in phase 5          |
| Ads                            | None                                                        | No advertising library                                                        |
| Sign-in needed by the reviewer | No, everything is open                                      | There are no accounts                                                         |
| Audience                       | 13 and older                                                | Not made for children, nothing in it that is unfit for them                   |
| Google, financial features     | "My app doesn't provide any financial features"             | No payment, loan, bank or currency function; every app has to answer          |
| Google, health                 | "My app doesn't provide any health features"                | No health function; every app has to answer                                   |
| Google, news and government    | No to both                                                  | No news, not made for or by an authority                                      |
| Google, advertising ID         | Not used                                                    | No such permission in the finished package, no advertising library            |
| Apple, content rights          | No content of others in the app                             | The sample document and the pictures of the store page are our own            |
| Apple, shared location; dating | No to both (to be answered by every app by 12 January 2027) | The app neither asks for a place nor connects people                          |
| Age rating                     | "No" to every question about contents                       | No contents of our own, no chat, no web browser                               |
| Encryption                     | Yes, standard encryption, for PDF passwords; not in France  | Section 4 of the plan                                                         |
| Trader (EU)                    | The owner decides                                           | –                                                                             |
| Copyright                      | Year and name of the holder as in Apple's account           | Section 9 of the plan                                                         |

## Notes for the reviewer

Apple allows 4000 bytes. The part in brackets is filled in for each version.

```text
Namat PDF works fully offline and needs no account.

To try it without a file of your own: Settings > Open a sample document. It is a form with fields to fill in, in the language of the app (Settings > Language).

What to look at:
1. Files: "Open a file" uses the system's document picker. Tap Comment in the bar below, draw something, tap Done, then Save: the change is in the original file.
2. From another app: choose a PDF there, then Share > Namat PDF, or Open with.
3. Sign > Signature: draw one, place it, move it, resize it.
4. Pages: select several, turn or move them, undo.
5. Share, and Print from More.
All of it also works in flight mode.

Purpose: reading PDF files, filling in forms, signing, commenting, arranging pages and protecting files, in Arabic and English. For anyone aged 13 or older who works with documents.
Services used: none. There is no server, no account, no advertising, no analytics, no purchase and no AI service; the documents stay on the device unless the user shares them.
Countries: the app is the same everywhere.
The app contains standard AES encryption only to open and to write PDF files with a password.
Tried on: [devices and systems of this version]
Recording from a device: [attached to this submission]
```

New accounts at Apple are often asked first for the purpose, the audience, the services, the differences between countries,
the devices tried and a recording from a real device, so all of it goes with the first submission (section 7 of the plan).

Every app at Google has to answer the two forms about money and health, one without such functions too:
<https://support.google.com/googleplay/android-developer/answer/13849271> and
<https://support.google.com/googleplay/android-developer/answer/14738291>. Apple's two new questions about ages:
<https://developer.apple.com/news/?id=yxkh08us>.

## Ages and the law of some states

Read on 1 January 2027. Neither store says that it refuses an app that does not ask for the user's age, and both say that
the duty under the law of a state is the developer's to settle:
<https://developer.apple.com/support/age-assurance> ("In those regions, you must check the age of the people using your
app"; "there are no changes to the App Review process") and
<https://developer.android.com/distribute/age-appropriate-experiences/regional-protections>. They name Texas, California,
Brazil and, later, Alabama, Utah and Louisiana. The app asks for no age: nothing in it differs by age. **For the owner:** to
be asked of somebody who knows the law before these places are ticked; they can be added later. Asking the two systems for
the age range would be a change to the app and to the answer "no data collected".

## Where each statement comes from

| Statement                           | Shown by                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Saved into the file that was opened | `tests/mobile/native.spec.ts`, on devices `DocumentsTest` and the iPhone tests                             |
| Works without the internet          | No permission for it on Android; `scripts/check-mobile-page.mjs` finds no address the page would load from |
| Search in Arabic and English        | `tests/e2e/arabic-search.spec.ts`                                                                          |
| Every function named                | `tests/mobile/functions.spec.ts` and `tests/mobile/gestures.spec.ts`                                       |
| Pictures lose place and time        | `tests/e2e/picture-privacy.spec.ts`, `tests/mobile/native.spec.ts`                                         |
