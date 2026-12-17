# ستوديو نمط — Namat Studio | دليل الهوية البصرية الرسمي (النسخة المعتمدة 4B)

> **العلامة التجارية المظلّية (Umbrella Brand Architecture):**
> **ستوديو نمط (`Namat Studio`)** هو استوديو ومنظومة أدوات رقمية محلية (100% Local & Privacy-First) تبدأ بإطلاق **`نمط PDF` (`Namat PDF`)** وتتوسع مستقبلاً إلى **`نمط مستندات` (`Namat Docs`)** و**`نمط عروض` (`Namat Slides`)** وغيرها تحت نفس الشعار والهندسة البصرية.

---

## 1. الشعار المعتمد (4B — أشرطة النمط العلوية + «نمط» بخط ثمانية)

يتكوّن الشعار داخل أيقونة الاستوديو المربّعة (`128×128`, `rx="28"`) من عنصرين متكاملين:
1. **أشرطة النمط العلوية:** شريطان هندسيان متناسقان يرمزان للترتيب والنظام، تتوسطهما قطعة ملوّنة (`Dynamic Keystone`) يتغير لونها لتمييز كل منتج في المنظومة.
2. **الكلمة الراسخة بالأسفل:** كلمة **«نمط»** مكتوبة بخط **`Thmanyah Serif Display` (وزن `900 Black`)** أو **`Thmanyah Sans`**.

### ملفات الـ SVG الرسمية في [`docs/brand/namat-studio/`](./namat-studio/)
* [`namat-studio-master.svg`](./namat-studio/namat-studio-master.svg) — شعار المنظومة الأم (**ستوديو نمط**) بلمسة زمردية (`#34D399` → `#059669`).
* [`namat-pdf.svg`](./namat-studio/namat-pdf.svg) — شعار منتج الإطلاق الأول (**نمط PDF**) بلمسة قرمزية (`#FB7185` → `#E11D48`).
* [`namat-docs.svg`](./namat-studio/namat-docs.svg) — شعار مستقبلي (**نمط مستندات**) بلمسة زرقاء (`#38BDF8` → `#2563EB`).
* [`namat-slides.svg`](./namat-studio/namat-slides.svg) — شعار مستقبلي (**نمط عروض**) بلمسة كهرمانية (`#FBBF24` → `#D97706`).
* [`namat-monochrome.svg`](./namat-studio/namat-monochrome.svg) — نسخة اللون الواحد (`1-Color Stamp` بـ `currentColor`).

---

## 2. هيكلة الألوان والمنظومة (Color System & WCAG 2.1)

| المنتج | الاسم العربي | الاسم الإنجليزي | لون القطعة المميزة (Keystone) | التدرج (Hex) |
| :--- | :--- | :--- | :--- | :--- |
| **العلامة الأم** | **ستوديو نمط** | **Namat Studio** | Studio Emerald | `#34D399` → `#059669` |
| **المنتج #1** | **نمط PDF** | **Namat PDF** | Signature Crimson | `#FB7185` → `#E11D48` |
| **المنتج #2** | **نمط مستندات** | **Namat Docs** | Sovereign Azure | `#38BDF8` → `#2563EB` |
| **المنتج #3** | **نمط عروض** | **Namat Slides** | Solar Amber | `#FBBF24` → `#D97706` |

### الأسطح المحايدة المشتركة (Shared Studio Surfaces)
* **خلفية الأيقونة الحبرية:** `#111318`
* **الوضع الداكن:** الخلفية `#0B0C0F` | البطاقات `#14161D` | النص `#FFFFFF`
* **الوضع الفاتح:** الخلفية `#FAF9F6` | البطاقات `#FFFFFF` | النص `#111216`

---

## 3. الخطوط وحقوق الاستخدام (Typography & Licensing Note)
* **خط الشعار والعناوين:** عائلة خطوط **ثمانية** (`Thmanyah Serif Display` / `Thmanyah Sans`) المتاحة عبر [font.thmanyah.com](https://font.thmanyah.com).
* **ملاحظة ترخيص مهمة:** التزاماً بسياسة ترخيص خطوط ثمانية ([font.thmanyah.com/licenses](https://font.thmanyah.com/licenses))، لا يتم رفع ملفات الخطوط (`.woff2`/`.otf`) داخل المستودع العام لإعادة التوزيع؛ وعند تطبيق الشعار في الإنتاج لتوليد أيقونات `.ico`/`.png` يُحوَّل نص «نمط» إلى مسارات منحنية (`Outlined SVG Paths`) ليظهر بدقة 100% على جميع الأنظمة دون الاعتماد على ملف خط خارجي.
