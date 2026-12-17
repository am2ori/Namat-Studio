# ستوديو نمط — Namat Studio

قارئ ومحرر وموقّع ملفات PDF ثنائي اللغة (**العربية / English**) — منتج **نمط PDF (Namat PDF)** ضمن منظومة **ستوديو نمط (Namat Studio)**، يعمل بالكامل محلياً بدون إنترنت (100% Offline & Privacy-First) كتطبيق PWA وتطبيق سطح مكتب أصلي (التفاصيل في [المنصات](#المنصات--platforms) والهوية البصرية في [docs/brand/README.md](docs/brand/README.md)).

**Namat Studio** is a bilingual (**Arabic / English**), offline-ready, privacy-first PDF reader, form filler, signer, and presentation studio built with React, TypeScript, Vite, PDF.js, and pdf-lib.

> **⚠️ إشعار أمني | Security notice (Windows, version 2.0.0):** المضيف المكتبي في 2.0.0 كان يسمح لأي موقع مفتوح في المتصفح بقراءة ملفات الجهاز والكتابة فوق ملفات `.pdf` طالما البرنامج شغّال. أُصلح ذلك في **2.1.0**: حدّث نسخة ويندوز إلى 2.1.0+، وإلى أن تفعل أغلق البرنامج قبل تصفح مواقع لا تثق بها.
> The Windows host in 2.0.0 let any website open in your browser read files on the PC and overwrite `.pdf` files while the app was running. Fixed in **2.1.0**: update the Windows app to 2.1.0+, and until then close it before browsing sites you do not trust.

---

## أبرز المميزات | Key Features

- **واجهة ثنائية اللغة بالكامل (العربية / English):** دعم كامل للاتجاهين RTL / LTR بدون نصوص مختلطة.
- **خصوصية تامة وعمل بدون إنترنت (100% Local & Offline):** جميع عمليات القراءة والتعديل والتوقيع والدمج تتم على جهازك مباشرة عبر PWA أو النسخة المكتبية، ولا تغادر ملفاتك جهازك أبداً.
- **قراءة وتصفح متقدم:** ثلاثة أوضاع للعرض (تمرير مستمر، صفحة واحدة، صفحتان متقابلتان)، الانتقال المباشر لرقم الصفحة، وقائمة الملفات الأخيرة مع حفظ آخر صفحة توقفت عندها.
- **تعبئة النماذج التفاعلية والتوقيع والأختام:** دعم نماذج AcroForm / XFA، التوقيع اليدوي، الأختام الجاهزة والمخصصة، والتعليقات التوضيحية.
- **تنظيم وأدوات الصفحات:** دمج، تقسيم، إعادة ترتيب، تدوير، حذف الصفحات، العلامة المائية، وترقيم الصفحات.
- **وضع العرض التقديمي (F5) وملء الشاشة (F11):** مؤشر ليزر، قلم شرح مباشر، وتشغيل تلقائي للشرائح.
- **تكامل مكتبي لنظام Windows:** مضيف خفيف بلغة C# (`desktop-host/`) يتيح فتح ملفات `.pdf` مباشرة والحفظ فوق الملف الأصلي.

---

## المنصات | Platforms

| المنصة / Platform | كيف يعمل / How it runs | الحفظ فوق الملف الأصلي / Save over the original |
|---|---|---|
| **Windows** | المضيف `desktop-host/` (C#) يقدّم التطبيق على `127.0.0.1` ويربط ملفات `.pdf` به | ✓ عبر المضيف (ملفات فتحها المضيف فقط) |
| **Chrome / Edge على الحاسوب** (Windows وmacOS وLinux) | تطبيق PWA قابل للتثبيت، أو فتح الموقع مباشرة | ✓ عبر File System Access API |
| **macOS** | `Namat-Studio-Mac.command` يقدّم مجلد `dist/` المبني على `127.0.0.1` في نافذة Chrome/Edge (يتطلب `npm run build` أولاً و`python3`) | ✓ إن فُتح في Chrome/Edge |
| **Safari وFirefox وAndroid وiOS** | تطبيق PWA (التثبيت على الشاشة الرئيسية) | تنزيل نسخة معدلة بدلاً من الحفظ فوق الأصل، لأن هذه المتصفحات لا توفّر File System Access API للحفظ |

الملفات لا تغادر جهازك في أي منصة. / Files never leave your device on any platform.

---

## التقنيات المستخدمة | Tech Stack

- **Frontend:** React 18, TypeScript, Tailwind CSS, Lucide Icons
- **PDF Engines:** `pdfjs-dist` (rendering, text, forms) & `pdf-lib` (editing, merging, signing, saving)
- **Build & PWA:** Vite 6 + custom Service Worker precache generator (`vite.config.ts`)
- **Desktop Host (Windows):** C# / .NET Framework (`desktop-host/UtsPdfStudioHost.cs` & `desktop-host/SetupUtsPdf.cs`)
- **Tests:** Vitest (unit), Playwright (end-to-end in a real browser), a security test for the desktop host, ESLint, a bundle-size budget

---

## التشغيل والتطوير محلياً | Local Development

### المتطلبات | Prerequisites
- [Node.js](https://nodejs.org/) v22+

### التثبيت والتشغيل | Setup & Run

```bash
# 1. Install dependencies (automatically syncs PDF.js cmaps & standard fonts)
npm install

# 2. Start development server
npm run dev

# 3. Typecheck and build production bundle (outputs to dist/)
npm run build

# 4. Preview production build
npm run preview

# Test on a phone over your local network (exposes the dev server to the LAN)
npm run dev:lan
```

### الاختبارات والجودة | Tests & quality

```bash
npm run lint          # ESLint
npm test              # unit tests (Vitest)
npm run build && npm run check:bundle   # build + initial JavaScript budget
npx playwright install chromium         # once
npm run build && npm run test:e2e       # end-to-end tests (serve dist/ with vite preview)
bash desktop-host/tests/host-security.sh  # Windows host security test (needs mono: mcs, mono, curl)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before sending changes, [SECURITY.md](SECURITY.md) to report a
vulnerability, [CHANGELOG.md](CHANGELOG.md) for what changed, [docs/architecture.md](docs/architecture.md)
for how the code is organised, and [docs/adr](docs/adr) for why technical choices were made.

### توليد الأيقونات | Regenerating App Icons
لتحديث جميع أيقونات المنصات (PWA, Windows `.ico`, Apple Touch) من الأيقونة الرئيسية `public/icon.svg`:

```bash
npm run icons
```

---

## هيكل المشروع | Project Structure

```text
├── src/
│   ├── components/       # UI views, modals, PDF workspace, presenter, organizer
│   ├── i18n/             # Bilingual Arabic / English translations
│   ├── platform/         # Where a file comes from / goes to: browser, Windows host
│   ├── services/         # PDF engine (pdfjs-dist + pdf-lib), recent files (IndexedDB), geometry, text layout
│   ├── types/            # TypeScript interfaces
│   ├── App.tsx           # Main application shell
│   └── version.ts        # Version metadata & changelog
├── tests/                # unit/ (Vitest) and e2e/ (Playwright)
├── docs/adr/             # Architecture decision records
├── public/               # PWA manifest, Service Worker template, icons
├── desktop-host/         # Windows native launcher & PDF file association installer (C#) + its security test
├── Namat-Studio-Mac.command   # macOS launcher (serves the built dist/ locally)
├── scripts/              # Icon generator, PDF.js asset sync, bundle-size check
└── .github/workflows/    # GitHub Actions: lint, tests, build, e2e, host security, CodeQL
```

---

## استراتيجية الفروع | Branching Strategy

- **`main`**: الفرع الافتراضي المستقر (الإصدارات الجاهزة مثل `v2.0.0`).
- **`dev`**: فرع التطوير النشط لتجربة الميزات والتحديثات قبل دمجها في `main`.

---

## المطور والحقوق | Author

Designed & developed by **Umar Ali** ([umarali.cc](https://umarali.cc)).

---

## الترخيص | License

مرخّص بموجب **Apache License 2.0** (راجع ملف [`LICENSE`](LICENSE)). تراخيص المكتبات والخطوط المضمّنة في [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Licensed under the **Apache License, Version 2.0** (see [`LICENSE`](LICENSE)). Licenses of bundled libraries and fonts are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
