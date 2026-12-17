# UTS PDF Studio

قارئ ومحرر وموقّع ملفات PDF ثنائي اللغة (**العربية / English**)، يعمل بالكامل محلياً بدون إنترنت (100% Offline & Privacy-First) على **Windows و macOS و Android و iOS**.

A bilingual (**Arabic / English**), offline-ready, privacy-first PDF reader, form filler, signer, and presentation studio built with React, TypeScript, Vite, PDF.js, and pdf-lib.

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

## التقنيات المستخدمة | Tech Stack

- **Frontend:** React 18, TypeScript, Tailwind CSS, Lucide Icons
- **PDF Engines:** `pdfjs-dist` (rendering, text, forms) & `pdf-lib` (editing, merging, signing, saving)
- **Build & PWA:** Vite 6 + custom Service Worker precache generator (`vite.config.ts`)
- **Desktop Host (Windows):** C# / .NET Framework (`desktop-host/UtsPdfStudioHost.cs` & `desktop-host/SetupUtsPdf.cs`)

---

## التشغيل والتطوير محلياً | Local Development

### المتطلبات | Prerequisites
- [Node.js](https://nodejs.org/) v20+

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
│   ├── services/         # PDF engine (pdfjs-dist + pdf-lib) & IndexedDB recent files
│   ├── types/            # TypeScript interfaces
│   ├── App.tsx           # Main application shell
│   └── version.ts        # Version metadata & changelog
├── public/               # PWA manifest, Service Worker template, icons
├── desktop-host/         # Windows native launcher & PDF file association installer (C#)
├── scripts/              # Icon generator & PDF.js asset sync scripts
└── .github/workflows/    # GitHub Actions CI (typecheck & build)
```

---

## استراتيجية الفروع | Branching Strategy

- **`main`**: الفرع الافتراضي المستقر (الإصدارات الجاهزة مثل `v2.0.0`).
- **`dev`**: فرع التطوير النشط لتجربة الميزات والتحديثات قبل دمجها في `main`.

---

## المطور والحقوق | Author

Designed & developed by **Umar Ali** ([umarali.cc](https://umarali.cc)).
