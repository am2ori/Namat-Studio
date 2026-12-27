// ============================================================================
// Namat Studio (ستوديو نمط) — Version & Copyright information
// Single source of truth for the version number is package.json ("version").
// It is injected at build time by vite.config.ts and also stamped into desktop builds.
// ============================================================================

export const APP_NAME = 'Namat Studio';
export const APP_NAME_AR = 'ستوديو نمط';
export const APP_NAME_EN = 'Namat Studio';
export const APP_PRODUCT_AR = 'نمط PDF';
export const APP_PRODUCT_EN = 'Namat PDF';
export const getAppName = (lang: 'ar' | 'en'): string => (lang === 'ar' ? APP_NAME_AR : APP_NAME_EN);
export const APP_VERSION: string = __APP_VERSION__;
export const BUILD_DATE: string = __BUILD_DATE__;

export const APP_AUTHOR = 'Umar Ali';
export const APP_WEBSITE = 'https://umarali.cc';
export const APP_WEBSITE_LABEL = 'umarali.cc';
export const COPYRIGHT_YEAR = new Date(BUILD_DATE).getFullYear() || 2026;
export const COPYRIGHT_TEXT = `© ${COPYRIGHT_YEAR} ${APP_AUTHOR} — ${APP_WEBSITE_LABEL}`;

export interface ChangelogEntry {
  version: string;
  date: string;
  ar: string[];
  en: string[];
}

// Newest first
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '2.2.3',
    date: '2026-12-27',
    ar: [
      'إصلاح مهم لنسخة ويندوز: كانت النافذة تبقى على الإصدار القديم بعد التحديث، أو تفتح فارغة، والآن يظهر الإصدار الجديد مباشرة',
      'الأجهزة العالقة على واجهة قديمة تُصلح نفسها عند أول تشغيل، وملفاتك الأخيرة وإعداداتك تبقى كما هي',
      '«حول البرنامج» لا يقول إنك على أحدث إصدار إلا بعد التأكد من خادم التحديثات',
    ],
    en: [
      'Important fix for Windows: after an update the window kept showing the old version, or stayed empty; the new one now appears at once',
      'Computers stuck on an old interface repair themselves on first start; your recent files and settings stay as they are',
      '«About» says you have the latest version only after checking with the update server',
    ],
  },
  {
    version: '2.2.2',
    date: '2026-12-21',
    ar: [
      'اضغط اسم «ستوديو نمط» للرجوع للصفحة الرئيسية وملفاتك الأخيرة، حتى وملف مفتوح',
      'التكبير بحركة الإصبعين على لوحة اللمس صار سلساً',
      'أسهم لوحة المفاتيح تنقلك بين الصفحات من شريط الصفحات الجانبي',
      'تحديد النص العربي بلا مستطيل أحمر غامق فوق الصفحة',
      'نافذة «حول البرنامج» أقصر، وسجل الإصدارات القديمة مطوي',
    ],
    en: [
      'Click the «Namat Studio» name to return to the start page and your recent files, even with a file open',
      'Two-finger trackpad zoom is now smooth',
      'Arrow keys move between pages in the pages sidebar',
      'Selecting Arabic text no longer paints a dark red block over the page',
      'The About dialog is shorter and older releases are collapsed',
    ],
  },
  {
    version: '2.2.1',
    date: '2026-12-20',
    ar: [
      'أول نسخة بمثبّتات جاهزة لويندوز وماك ولينكس معاً، مع التحديث التلقائي',
      'إصلاحات داخلية في بناء الإصدارات وفي اختبارات الوصولية، بدون تغيير في طريقة الاستخدام',
    ],
    en: [
      'The first version with ready installers for Windows, macOS and Linux together, with in-app updates',
      'Internal fixes to release builds and accessibility tests, with no change to how you use the app',
    ],
  },
  {
    version: '2.2.0',
    date: '2026-12-20',
    ar: [
      'التكبير بملاءمة الصفحة كاملة، وكل ملف يتذكّر تكبيره ووضع عرضه',
      'قائمة نتائج البحث: كل النتائج مجمّعة حسب الصفحة مع العدد، وتضغط لتنتقل إليها',
      'ضغط الملف: تصغير الصور الثقيلة بثلاثة مستويات وحفظ نسخة جديدة دون المساس بالأصل',
      'التحديث التلقائي في نسخة سطح المكتب: إشعار بنسخة جديدة موقّعة مع شريط تقدّم، ويمكن إيقاف الفحص من «حول البرنامج»',
    ],
    en: [
      'Fit-to-page zoom, and each file remembers its zoom and view mode',
      'Search results list: every hit grouped by page with a count; click to jump to it',
      'Compress file: shrink heavy images at three levels and save a new copy, leaving the original untouched',
      'In-app updates on desktop: a notice for a new signed version with a progress bar; the check can be turned off in About',
    ],
  },
  {
    version: '2.1.0',
    date: '2026-12-17',
    ar: [
      'إصلاح أمني في نسخة ويندوز: لم يعد بإمكان أي موقع مفتوح في المتصفح قراءة ملفاتك أو الكتابة فوقها أثناء تشغيل البرنامج',
      'الحفظ الآمن: يُتحقق من سلامة الملف الجديد قبل الكتابة، فلا يتلف الأصل أبداً؛ والحفظ المتكرر لم يعد يكرر العلامة المائية ولا يمسح تعديلاتك',
      'الأسهم تتجه حيث سحبتها، والرسم والتظليل يتحركان ويتكبران كاملين، والنصوص والملاحظات تُحفظ كما تظهر على الشاشة',
      'الصفحات المدوّرة تحفظ تعديلاتها في مكانها الصحيح، والصفحات المستخرجة ملف جديد بترقيم من 1',
      'دمج ملف فيه نموذج تفاعلي يحتفظ بحقوله، واستخراج الصفحات يحتفظ بالتعليقات',
      'أسرع بدءاً وأخف ذاكرة بكثير على الملفات الطويلة (300 صفحة)، وتحديث التطبيق لا يقاطع عملك',
      'نقطة على التبويب وتأكيد قبل إغلاق ملف فيه تعديلات غير محفوظة، والملفات الأخيرة لا تختلط عند تشابه الأسماء',
    ],
    en: [
      'Windows security fix: a website open in your browser can no longer read or overwrite your files while the app runs',
      'Safer saving: the new file is checked before it is written, so the original is never damaged; saving repeatedly no longer repeats the watermark or drops your edits',
      'Arrows point where you dragged, drawings and highlights move and resize whole, and text and notes are saved as they look on screen',
      'Rotated pages keep their edits in the right place, and extracted pages become a new document numbered from 1',
      'Merging a file with a form keeps its fields, and extracting pages keeps annotations',
      'Faster start and far less memory on long files (300 pages); app updates no longer interrupt your work',
      'A dot on tabs and a confirmation before closing a file with unsaved changes; recent files no longer mix up files with the same name',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-10-23',
    ar: [
      'واجهة كاملة بلغتين (العربية / English) بدون أي نصوص مختلطة',
      'شريط قوائم مكتبي (ملف، عرض، تعديل، مساعدة) وشريط أدوات لا يتداخل عند تصغير النافذة',
      'عرض الشرائح F5 مع مؤشر ليزر وقلم شرح وتشغيل تلقائي، وملء الشاشة F11',
      'ثلاثة أوضاع للصفحات: تمرير مستمر، صفحة واحدة، صفحتان متقابلتان + الانتقال المباشر لرقم صفحة',
      'حفظ فوق الملف الأصلي مباشرة، حفظ باسم، أو تنزيل نسخة',
      'قائمة الملفات الأخيرة مع آخر صفحة توقفت عندها',
      'أيقونة موحدة للبرنامج وملفات PDF، ونسخة تعمل على الويندوز والماك والأندرويد والآيفون',
    ],
    en: [
      'Fully bilingual interface (Arabic / English) with no mixed-language text',
      'Desktop menu bar (File, View, Edit, Help) and a toolbar that never overlaps on small windows',
      'Slideshow (F5) with laser pointer, live pen and auto-play, plus Fullscreen (F11)',
      'Three page layouts: continuous scroll, single page, two-page spread + direct page jump',
      'Save over the original file, Save As, or download a copy',
      'Recent files list that remembers the last page you viewed',
      'Unified app & PDF file icon, and builds for Windows, macOS, Android and iPhone',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-10-21',
    ar: ['الإصدار الأول: قراءة وتعبئة النماذج التفاعلية والتوقيع وترتيب الصفحات'],
    en: ['First release: reading, interactive form filling, signing and page organizing'],
  },
];
