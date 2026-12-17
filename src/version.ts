// ============================================================================
// UTS PDF Studio — Version & Copyright information
// Single source of truth for the version number is package.json ("version").
// It is injected at build time by vite.config.ts and also stamped into the
// Windows .exe (AssemblyInfo) by scripts/build-windows.ps1.
// ============================================================================

export const APP_NAME = 'UTS PDF Studio';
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
