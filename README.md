# ستوديو نمط — Namat Studio

قارئ ومحرر وموقّع ملفات PDF ثنائي اللغة (**العربية / English**) — منتج **نمط PDF (Namat PDF)** ضمن منظومة **ستوديو نمط (Namat Studio)**، يعمل بالكامل محلياً بدون إنترنت (100% Offline & Privacy-First) كتطبيق سطح مكتب أصلي عبر **Tauri v2** (Windows / macOS / Linux) وتطبيق **PWA** قابل للتثبيت (التفاصيل في [المنصات](#المنصات--platforms) والهوية البصرية في [docs/brand/README.md](docs/brand/README.md)).

**Namat Studio** is a bilingual (**Arabic / English**), offline-ready, privacy-first PDF reader, annotator, form filler, signer, and presentation studio built with React, TypeScript, Vite, PDF.js, `@cantoo/pdf-lib`, Zustand, and Tauri v2.

> **⚠️ إشعار أمني | Security notice (Windows, version 2.0.0):** المضيف المكتبي في 2.0.0 كان يسمح لأي موقع مفتوح في المتصفح بقراءة ملفات الجهاز والكتابة فوق ملفات `.pdf` طالما البرنامج شغّال. أُصلح ذلك في **2.1.0**، واستُكمل بتطبيق سطح المكتب الأصلي المستقل **Tauri v2** بدون أي سيرفر محلي.
> The Windows host in 2.0.0 let any website open in your browser read files on the PC and overwrite `.pdf` files while the app was running. Fixed in **2.1.0**, and superseded by the standalone **Tauri v2** native desktop app (no local HTTP server).

---

## أبرز المميزات | Key Features

- **واجهة ثنائية اللغة بالكامل (العربية / English):** دعم كامل للاتجاهين RTL / LTR واختصارات لوحة المفاتيح الذكية ومعايير إمكانية الوصول **WCAG 2.1 AA**.
- **خصوصية تامة وعمل بدون إنترنت (100% Local & Offline):** جميع عمليات القراءة والتعديل وفك التشفير والتوقيع والدمج تتم على جهازك مباشرة؛ ملفاتك وكلمات مرورك لا تغادر جهازك أبداً.
- **حفظ قابل للتعديل + تصدير مسطّح نهائي (Editable Save & Flatten):** الحفظ الافتراضي (`Ctrl+S`) يضمّن تعليقات PDF القياسية (`/Annots`) مع بيانات التعديل لتستكمل تعديلها لاحقاً دون مضاعفة الحجم، مع خيار **تصدير نسخة مسطّحة نهائية** للطباعة والمشاركة الرسمية.
- **دعم الملفات المحمية بكلمة مرور:** فتح ملفات PDF المشفّرة بنافذة ثنائية اللغة (تبقى كلمة المرور في الذاكرة المؤقتة فقط ولا يتسرّب أي مصغّر أو محتوى مفكوك إلى التخزين المحلي) وحفظ نسخة مفتوحة نظيفة.
- **طبقة نصوص تفاعلية وبحث مظلّل حي (`Ctrl+F`):** تحديد ونسخ وتظليل النصوص مباشرة فوق الورقة، وبحث فوري يظلل جميع التطابقات مع عدّاد وتنقل بـ `Enter` / `Shift+Enter`.
- **تجربة مكتبية متكاملة:** لوحة جانبية منزلقة (Inspector Drawer) لمعاينة العلامة المائية وترقيم الصفحات مباشرة، قوائم زر الفأرة الأيمن المخصصة، وتراجع/إعادة شامل (`Ctrl+Z` / `Ctrl+Shift+Z`) يشمل عمليات الصفحات.
- **تعبئة النماذج التفاعلية والتوقيع والأختام:** دعم نماذج AcroForm، التوقيع اليدوي، الأختام الجاهزة والمخصصة، الملاحظات اللاصقة، والأشكال الهندسية.
- **تنظيم وأدوات الصفحات + وضع العرض التقديمي (`F5`):** دمج، استخراج، إعادة ترتيب، تدوير، حذف الصفحات، وعرض شرائح كامل مع مؤشر ليزر وقلم شرح وتشغيل تلقائي.

---

## المنصات | Platforms

| المنصة / Platform | كيف يعمل / How it runs | الحفظ فوق الملف الأصلي / Save over the original |
|---|---|---|
| **تطبيق سطح المكتب الأصلي — Tauri v2** (Windows `.msi`/`.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`) | نافذة نظام أصلية خفيفة (`src-tauri/`) بدون متصفح خارجي ولا سيرفر محلي، مع ميزة Single-Instance وربط ملفات `.pdf` | ✓ كتابة ذرّية مباشرة عبر صلاحيات النظام وقائمة مسارات مصرح بها |
| **Chrome / Edge على الحاسوب** (Windows وmacOS وLinux) | تطبيق PWA قابل للتثبيت، أو فتح الموقع مباشرة | ✓ عبر File System Access API مع التحقق من حجم الكتابة |
| **Windows (المضيف الكلاسيكي v2.x)** | المضيف `desktop-host/` (C#) يقدّم التطبيق محلياً مع رمز جلسة آمن | ✓ عبر المضيف (ملفات فتحها المضيف فقط) |
| **Safari وFirefox وAndroid وiOS** | تطبيق PWA (التثبيت على الشاشة الرئيسية) | تنزيل نسخة معدلة (لعدم توفّر File System Access API في هذه المتصفحات) |

الملفات لا تغادر جهازك في أي منصة. / Files never leave your device on any platform.

---

## التقنيات المستخدمة | Tech Stack

- **Frontend:** React 18, TypeScript, Zustand, Tailwind CSS, Lucide Icons, self-hosted Cairo & Tajawal fonts
- **PDF Engines:** `pdfjs-dist` (rendering, interactive text layer, forms) & `@cantoo/pdf-lib` (editable/flattened export, password decryption, page organization)
- **Native Desktop:** Tauri v2 (`src-tauri/`, Rust, least-privilege capabilities, strict CSP) + legacy Windows host (`desktop-host/`)
- **Build & PWA:** Vite 6 + custom safe Service Worker update flow (`vite.config.ts`, `public/sw.js`)
- **Quality & Tests:** Vitest + `@vitest/coverage-v8` (148+ unit tests), Playwright + `@axe-core/playwright` (75+ e2e, visual regression, WCAG 2.1 AA, 300-page benchmark), ESLint (0 warnings), Prettier, initial JS bundle budget (< 230 KB gzip)

---

## التشغيل والتطوير محلياً | Local Development

### المتطلبات | Prerequisites
- [Node.js](https://nodejs.org/) v22+
- *(اختياري لتطوير نسخة سطح المكتب محلياً / Optional for local Tauri builds)*: [Rust](https://rustup.rs/) 1.77+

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
```

### الاختبارات والجودة | Tests & Quality Gates

```bash
npm run format:check                    # Prettier formatting check
npm run lint                            # ESLint (0 warnings policy)
npm run typecheck                       # TypeScript strict check
npm run test:coverage                   # Vitest unit tests + v8 coverage thresholds
npm run build && npm run check:bundle   # Production build + initial JS budget (< 230 KB gzip)
npx playwright install chromium         # Once per machine
npm run build && npm run test:e2e       # End-to-end, visual, performance & WCAG AA tests
bash desktop-host/tests/host-security.sh  # Legacy Windows host security test (needs mono + curl)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before sending changes, [SECURITY.md](SECURITY.md) to report a
vulnerability, [CHANGELOG.md](CHANGELOG.md) for what changed, [docs/architecture.md](docs/architecture.md)
for how the code is organised, [docs/mobile.md](docs/mobile.md) for the Mobile PWA & future App Store / Google Play roadmap,
[docs/hosting-cloudflare.md](docs/hosting-cloudflare.md) for the permanent web hosting setup,
[docs/releasing.md](docs/releasing.md) for the release workflow, and [docs/adr](docs/adr) for architectural decision records.

### توليد الأيقونات | Regenerating App Icons
لتحديث جميع أيقونات المنصات (PWA, Apple Touch, Windows `.ico`, Tauri `.ico`/`.icns`/PNGs) من الأيقونة الرئيسية `public/icon.svg`:

```bash
npm run icons
```

---

## هيكل المشروع | Project Structure

```text
├── src/
│   ├── components/       # UI views, modals, PDF workspace, text layer, context menu, presenter
│   ├── hooks/            # Document session, annotations, page ops, save actions, shortcuts, focus trap
│   ├── i18n/             # Bilingual Arabic / English translations
│   ├── platform/         # PlatformAdapter boundary: Tauri v2, legacy desktop host, browser/PWA
│   ├── services/         # PDF engine, editable PDF format, recent files (IndexedDB v2), geometry
│   ├── state/            # Zustand UI store & immutable Undo/Redo HistoryManager
│   ├── types/            # TypeScript interfaces
│   ├── App.tsx           # Lean application shell (< 350 lines)
│   └── version.ts        # Version metadata & in-app changelog
├── src-tauri/            # Tauri v2 native desktop app (Rust backend, capabilities, icons, config)
├── tests/                # unit/ (Vitest), e2e/ (Playwright + axe-core), and fixtures/
├── docs/                 # architecture.md, releasing.md, brand/ identity assets, and adr/
├── public/               # PWA manifest, Service Worker template, outlined master icon.svg
├── desktop-host/         # Legacy Windows C# launcher + host-security.sh test
├── scripts/              # Icon generator, PDF.js asset sync, fixtures, bundle-size & release checks
└── .github/workflows/    # CI, cross-platform Tauri release matrix, and CodeQL
```

---

## استراتيجية الفروع | Branching Strategy

- **`main`**: الفرع الافتراضي المستقر للإصدارات الرسمية.
- **`dev`**: فرع التطوير النشط لتكامل الميزات والتحديثات قبل دمجها في `main`.

---

## المطور والحقوق | Author

Designed & developed by **Umar Ali** ([umarali.cc](https://umarali.cc)).

---

## الترخيص | License

مرخّص بموجب **Apache License 2.0** (راجع ملف [`LICENSE`](LICENSE)). تراخيص المكتبات والخطوط المضمّنة في [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Licensed under the **Apache License, Version 2.0** (see [`LICENSE`](LICENSE)). Licenses of bundled libraries and fonts are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
