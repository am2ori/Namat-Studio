/** The sentences that count something, with the noun in the form Arabic gives each count. */
import { arabicCount } from './searchSummary';
import type { AppLanguage } from '../types/pdf';

export const countedPages = (n: number, lang: AppLanguage): string =>
  lang === 'ar'
    ? arabicCount(n, { one: 'صفحة واحدة', two: 'صفحتان', few: 'صفحات', many: 'صفحة' })
    : n === 1
      ? '1 page'
      : `${n} pages`;

export const countedOpenDocuments = (n: number, lang: AppLanguage): string =>
  lang === 'ar'
    ? arabicCount(n, {
        one: 'مستند واحد مفتوح',
        two: 'مستندان مفتوحان',
        few: 'مستندات مفتوحة',
        many: 'مستندًا مفتوحًا',
      })
    : n === 1
      ? '1 document open'
      : `${n} documents open`;

/** Each of them has a tab of its own; on phones they are in the list of open documents. */
export const openedFiles = (n: number, lang: AppLanguage): string => {
  if (lang === 'en') return `Opened ${n} PDF files${__MOBILE__ ? '' : ' in tabs'}`;
  const files = arabicCount(n, { one: 'ملف واحد', two: 'ملفين', few: 'ملفات', many: 'ملفًا' });
  return `تم فتح ${files}${__MOBILE__ ? '' : ' في تبويبات'}`;
};

/** Asked before closing; `names` are those of the `n` files, already quoted. */
export const unsavedInFiles = (n: number, names: string, lang: AppLanguage): string => {
  if (lang === 'en')
    return `${n} files have unsaved changes: ${names}. Do you want to save them before closing?`;
  const files = arabicCount(n, { one: 'ملف واحد', two: 'ملفين', few: 'ملفات', many: 'ملفًا' });
  return `في ${files} تعديلات غير محفوظة: ${names}. هل تريد حفظها قبل الإغلاق؟`;
};

export const mergedFiles = (n: number, lang: AppLanguage): string => {
  if (lang === 'en') return n === 1 ? 'Merged 1 PDF file' : `Merged ${n} PDF files`;
  const files = arabicCount(n, { one: 'ملف واحد', two: 'ملفين', few: 'ملفات', many: 'ملفًا' });
  return `تم دمج ${files} بنجاح`;
};

export const foundFields = (n: number, lang: AppLanguage): string => {
  if (lang === 'en') return n === 1 ? 'Found 1 form field to fill in' : `Found ${n} form fields to fill in`;
  const fields = arabicCount(n, {
    one: 'حقل تفاعلي واحد',
    two: 'حقلين تفاعليين',
    few: 'حقول تفاعلية',
    many: 'حقلًا تفاعليًا',
  });
  return `تم اكتشاف ${fields} للتعبئة المباشرة`;
};

const listed = (names: string[], lang: AppLanguage): string =>
  names
    .map((name) => (lang === 'ar' ? `«${name}»` : `“${name}”`))
    .join(lang === 'ar' ? ' و' : ' and ');

/** Said after a merge into a file without a password; `names` are the added files that asked for one. */
export const pagesUnprotected = (names: string[], lang: AppLanguage): string =>
  lang === 'ar'
    ? `صفحات ${listed(names, lang)} كانت محمية بكلمة مرور، وهذا الملف بلا كلمة مرور`
    : `The pages of ${listed(names, lang)} were protected by a password. This file has none`;

/** Said after a merge; `names` are the added files that were signed. */
export const signaturesNotHeld = (names: string[], lang: AppLanguage): string => {
  const list = listed(names, lang);
  if (lang === 'en')
    return names.length === 1
      ? `The signature in ${list} does not hold in the new file. What it shows stays on the page`
      : `The signatures in ${list} do not hold in the new file. What they show stays on the pages`;
  return names.length === 1
    ? `توقيع ${list} لا يبقى صالحاً في الملف الجديد. ما يظهر منه باقٍ على الصفحة`
    : `تواقيع ${list} لا تبقى صالحة في الملف الجديد. ما يظهر منها باقٍ على الصفحات`;
};
