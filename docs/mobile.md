# دليل نسخة الجوال والانتقال المستقبلي للمتاجر | Mobile PWA & Future Store Roadmap

يعتمد **ستوديو نمط (Namat Studio)** استراتيجية مرحلية ذكية للجوال تجمع بين **الإطلاق الفوري بدون تكلفة كـ PWA** وبين **الجاهزية المعمارية الكاملة للتحول لتطبيق متاجر رسمي (App Store & Google Play)** متى قررت ذلك دون إعادة كتابة أي جزء من الواجهة.

---

## المرحلة الحالية (المسار 1 — جاهز الآن): تطبيق الجوال التقدمي (Mobile PWA)

### ما الذي تم تجهيزه في التطبيق للجوال؟
1. **مشاركة الملفات الأصلية (`Web Share API Level 2`):**
   - على الآيفون والآيباد (Safari) وأجهزة أندرويد (Chrome / Edge)، يظهر زر **«مشاركة / Share»** المباشر في شريط الأدوات وقائمة «ملف» ولوحة «أدوات وحفظ».
   - يفتح قائمة المشاركة الأصلية للنظام لإرسال ملف الـ PDF المعدّل مباشرة عبر **واتساب، تيليجرام، البريد، AirDrop**، أو اختيار **«حفظ في الملفات / Save to Files»** بضغطة واحدة.
2. **التكبير والتصغير بإصبعين (`Pinch-to-Zoom`) عالي الدقة:**
   - إيماءة اللمس بإصبعين فوق الورقة تعيد رسم صفحة الـ PDF بدقة فيكتور واضحة دون تكبير أو إخلال بأشرطة الأدوات العلوية والسفلية (`src/hooks/useViewport.ts`).
3. **لوحة أدوات وحفظ مخصصة لشاشات الجوال:**
   - تتحول لوحة «أدوات وحفظ» تلقائياً على شاشات الجوال إلى شاشة كاملة أنيقة مع زر **«العودة للمستند»**، بينما تبقى لوحة جانبية معاينة مباشرة على الحاسوب والآيباد بالوضع الأفقي.
4. **مراعاة الحواف الآمنة (`viewport-fit=cover` + `safe-area-inset`):**
   - حماية شريط القوائم العلوي وشريط الصفحات السفلي من التداخل مع الـ Dynamic Island / النوتش وشريط السحب السفلي في أجهزة iPhone الحديثة، وإخفاء زر «تثبيت التطبيق» تلقائياً بمجرد فتح التطبيق كـ PWA مثبّت (`isStandalonePwa()`).
5. **العمل 100% بدون إنترنت (`Service Worker`):**
   - بعد أول فتح للرابط، يعمل التطبيق بالكامل في وضع الطيران أو بدون شبكة، ولا تغادر ملفات المستخدم جهازه أبداً.

---

### خطوات تشغيل الرابط الرسمي للجوال (خلال دقيقتين ومجاناً)

#### الخيار أ: Cloudflare Pages (الموصى به لسرعته وتفعيله التلقائي لملف `public/_headers`)
الدليل الكامل (الفرع الإنتاجي، النطاق الخاص، التحقق، الرجوع لنسخة سابقة): [`docs/hosting-cloudflare.md`](hosting-cloudflare.md). الخلاصة:
1. افتح لوحة **Cloudflare Dashboard** ← **Workers & Pages** ← **Create** ← **Pages** ← اربط مستودع GitHub.
2. إعدادات البناء:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Environment variable:** `NODE_VERSION = 22`
3. اربطه بنطاق فرعي مثل `pdf.umarali.cc` أو `pdf.namat.studio` — سيقرأ ملف `public/_headers` تلقائياً لتفعيل أعلى ترويسات الأمان (`CSP`) والكاش.

#### الخيار ب: GitHub Pages (مجهّز داخل المستودع)
1. من إعدادات المستودع على GitHub: **Settings** ← **Pages** ← اختر **Source: GitHub Actions** (ويمكنك وضع نطاقك المخصص Custom Domain مع Enforce HTTPS).
2. اذهب إلى تبويب **Actions** ← اختر **Deploy Mobile & Web PWA (GitHub Pages)** ← اضغط **Run workflow**.

---

## الانتقال المستقبلي (المسار 2): متاجر التطبيقات (App Store & Google Play)

تم تصميم طبقة المنصة [`src/platform/types.ts`](../src/platform/types.ts) بحيث **لا تلمس واجهة React أي دالة متصفح أو نظام مباشرة**، بل تمر حصراً عبر واجهة `PlatformAdapter` (وتتضمن النوع المحجوز `'mobile-native'` ودوال `openFiles`, `saveOverwrite`, `saveAs`, `canShareFiles`, `shareFile`, `onExternalFileOpen`).

عند رغبتك في إصدار تطبيق رسمي على **Google Play (`.aab` / `.apk`)** و**Apple App Store (`.ipa`)**:

### الخيار 1: عبر Capacitor (الأسرع والأكثر نضجاً لمتاجر الجوال)
1. تثبيت الغلاف دون المساس بواجهة React:
   ```bash
   npm install @capacitor/core @capacitor/filesystem @capacitor/share @capawesome/capacitor-file-picker
   npm install -D @capacitor/cli @capacitor/android @capacitor/ios
   npx cap init "Namat Studio" "studio.namat.pdf" --web-dir dist
   npx cap add android && npx cap add ios
   ```
2. إنشاء ملف واحد فقط `src/platform/mobileNative.ts` يطبّق `PlatformAdapter` (`kind: 'mobile-native'`):
   - `openFiles()` ← عبر `FilePicker.pickFiles({ types: ['application/pdf'] })`
   - `shareFile()` ← عبر `Share.share({ url: tempFileUri })`
   - `onExternalFileOpen()` ← عبر `App.addListener('appUrlOpen', ...)` لفتح ملفات `.pdf` مباشرة من واتساب أو مدير الملفات («فتح بواسطة ستوديو نمط»).
3. اختيار المحوّل في [`src/platform/index.ts`](../src/platform/index.ts) عند `Capacitor.isNativePlatform()`.

### الخيار 2: عبر Tauri v2 Mobile (امتداد لمجلد `src-tauri/` الحالي)
- تشغيل `npx tauri android init` و`npx tauri ios init` واستخدام نفس البنية الأمنية في `src-tauri/` مع إضافة `tauri-plugin-share` للجوال.
