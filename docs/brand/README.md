# UTS Studio — Umbrella Brand Identity & Design System Guidelines

> **Brand Architecture Strategy (Endorsed Modular Monolith — استراتيجية الهوية المظلّية):**
> بُنيت الهوية البصرية لتمثّل **`UTS Studio`** كمنظومة برمجية واستوديو متكامل، حيث يمثّل **`UTS PDF`** منتج الإطلاق الأول (`#1`) فقط. تشترك جميع منتجات المنظومة الحالية والمستقبلية في **نفس الهندسة البصرية بنسبة 100%**، مع ثبات **75% من هيكل التيتانيوم المحايد** وتخصيص **قطعة محورية واحدة فقط (25% Dynamic Keystone)** تتلوّن بلون كل منتج فرعي.

---

## 1. هيكلة ألوان المنظومة (Modular Suite Color Architecture)

| المستوى / المنتج | الاسم الإنجليزي | الاسم العربي | لون حجر الزاوية (Dynamic Keystone) | تدرج الـ Keystone (Hex) | التباين (WCAG 2.1) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **العلامة الأم** | **UTS Studio** | **استوديو UTS** | Electric Royal Iris | `#A5B4FC` → `#6366F1` → `#4338CA` | `#4F46E5` (`6.29:1` AA) |
| **منتج الإطلاق #1** | **UTS PDF** | **UTS PDF** | Signature Vermilion | `#FDA4AF` → `#E11D48` → `#9F1239` | `#E11D48` (`5.68:1` AA) / `#BE123C` (`8.02:1` AAA) |
| **تطبيق مستقبلي #2** | **UTS Docs** | **مستندات UTS** | Sovereign Cobalt | `#7DD3FC` → `#2563EB` → `#1E40AF` | `#1D4ED8` (`6.70:1` AA) |
| **تطبيق مستقبلي #3** | **UTS Slides** | **عروض UTS** | Presentation Amber | `#FDE68A` → `#F59E0B` → `#B45309` | `#B45309` (`4.82:1` AA) |
| **تطبيق مستقبلي #4** | **UTS Vault / Sign** | **خزنة وتوقيع UTS** | Cryptographic Emerald | `#6EE7B7` → `#10B981` → `#047857` | `#047857` (`5.58:1` AA) |

---

## 2. مقترحات الشعار الثلاثة (Master Logo Proposals)

### المقترح A (الموصى به ★): منشور الاستوديو — *The Studio Prism*
* المسار: [`docs/brand/concept-a-studio-prism/`](./concept-a-studio-prism/)
* **الفكرة الهندسية:** مبني على شبكة دوائر متحدة المركز (`R=38 / R=14`) بسماكة موحدة (`24px`). ثلاث صفائح ضوئية تشكّل مونوغرام حرف **`U`** بوقار هندسي حديث بعيداً عن أي رسومات ورقية تقليدية، بينما تنفصل القطعة العلوية اليمنى بقناة ضوئية مائلة (`18.4°` بعرض `5.5px` واضح حتى بحجم `16×16px`) لتعمل كوحدة تركيب برمجية (`Modular Keystone`) تتلوّن بلون كل منتج ينضم للاستوديو.
* **الملفات المرفقة:**
  * [`uts-studio-master.svg`](./concept-a-studio-prism/uts-studio-master.svg) — شعار المنظومة الأم `UTS Studio`
  * [`uts-pdf.svg`](./concept-a-studio-prism/uts-pdf.svg) — شعار منتج الإطلاق الأول `UTS PDF`
  * [`uts-studio-monochrome.svg`](./concept-a-studio-prism/uts-studio-monochrome.svg) — نسخة اللون الواحد (`1-Color Stamp`)
  * [`uts-studio-lockup.svg`](./concept-a-studio-prism/uts-studio-lockup.svg) — التكوين الخطي الأفقي (`Wordmark Lockup`)

### المقترح B: مكعب الاستوديو الهندسي — *The Isometric Studio Cube*
* المسار: [`docs/brand/concept-b-isometric-cube/`](./concept-b-isometric-cube/)
* **الفكرة الهندسية:** مستوحى من مدرسة باوهاوس السويسرية؛ هيكل ثلاثي الأبعاد متناظر لحرف **`U`** يحتضن مساحة العمل، تعلوه مظلة ماسية طائرة (`Diamond Canopy`) تكوّن تكوين `U + T` ومكعباً متناظراً بالكامل `100%` في الاتجاهين العربي والإنجليزي.
* **الملفات المرفقة:** [`uts-studio-master.svg`](./concept-b-isometric-cube/uts-studio-master.svg) | [`uts-pdf.svg`](./concept-b-isometric-cube/uts-pdf.svg) | [`uts-studio-monochrome.svg`](./concept-b-isometric-cube/uts-studio-monochrome.svg)

### المقترح C: وسام الأفق ونجمة الإبداع — *The Horizon Crest & Studio Spark*
* المسار: [`docs/brand/concept-c-horizon-crest/`](./concept-c-horizon-crest/)
* **الفكرة الهندسية:** جناحان متناظران من التيتانيوم الدافئ يشكّلان حرف **`U`** وعدسة استوديو مفتوحة تحتضن في مركزها نجمة بوصلة رباعية (`✦`) تتغير جوهرتها اللونية لكل منتج في العائلة.
* **الملفات المرفقة:** [`uts-studio-master.svg`](./concept-c-horizon-crest/uts-studio-master.svg) | [`uts-pdf.svg`](./concept-c-horizon-crest/uts-pdf.svg) | [`uts-studio-monochrome.svg`](./concept-c-horizon-crest/uts-studio-monochrome.svg)

---

## 3. نظام التصميم والخطوط والحوكمة (Design Tokens & Brand Governance)

### أ. التدرج الطباعي ثنائي اللغة (Bilingual Typography)
* **اسم العلامة والعناوين الرئيسية (`font-display`):** خط **`Cairo Variable`** بوزن `800 ExtraBold` لكلمة **`UTS`** ووزن `500 Medium` لكلمة **`Studio`**. في العربية يُكتب **`استوديو UTS`** بوزن `800` مع `letter-spacing: 0` و`line-height: 1.4` (لا يُستخدم تباعد حروف سالب مع العربية أبداً).
* **واجهة التطبيق والقوائم (`font-sans`):** خط **`Tajawal`** بأوزان `500` و`700` للأزرار والقوائم الكثيفة (`12px–14px`).
* **العدادات والإصدارات والأرقام (`font-mono tabular-nums`):** خط أحادي العرض مثبت الأرقام (`tabular-nums`) لأرقام الصفحات، نسب التكبير، ورقم الإصدار `v2.x`.

### ب. رموز الأسطح المحايدة المشتركة (Shared Studio Surface Tokens)
* `--surface-canvas`: نهاري `#E6EAF2` / ليلي `#070911`
* `--surface-chrome`: نهاري `#F8FAFC` / ليلي `#0C101D`
* `--surface-card`: نهاري `#FFFFFF` / ليلي `#121729`
* `--border-subtle`: نهاري `#DCE2EE` / ليلي `#1E2640`

### ج. قواعد الاستخدام والمساحة الآمنة (Clear-Space & Safe Zones)
* **مساحة الحماية (`0.25X`):** تُترك مسافة فارغة حول الأيقونة تعادل `25%` من ارتفاعها.
* **منطقة الأمان للأيقونات المتكيفة (`Maskable / Squircle`):** جميع العناصر الرسومية محصورة داخل `[22..106]` ضمن شبكة `128×128`، دون استخدام فلاتر `feGaussianBlur` لضمان حدة تامة عند حجم `16×16px` في Windows Explorer.
* **اتجاه الشعار في العربية (RTL):** يوضع رمز الشعار يمين النص، مع **عدم قلب مونوغرام `U` أفقياً** للحفاظ على ثبات الرمز عالمياً.
