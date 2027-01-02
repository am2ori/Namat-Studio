/** The number of a page as it stands on the page: the same on the screen, in the slideshow and in the file. */
import type { PageNumberSettings } from '../types/pdf';

type Format = PageNumberSettings['format'];

export const pageNumberText = (format: Format, page: number, total: number): string => {
  if (format === 'arabic') return `صفحة ${page} من ${total}`;
  if (format === 'english') return `Page ${page} of ${total}`;
  return `${page} / ${total}`;
};

export const pageNumberDir = (format: Format): 'rtl' | 'ltr' => (format === 'arabic' ? 'rtl' : 'ltr');

/** What switching the numbers on puts on the pages: words in the language of the interface. The choice stays free. */
export const formatAtFirst = (format: Format, lang: 'ar' | 'en'): Format => {
  if (format === 'numeric') return format;
  return lang === 'ar' ? 'arabic' : 'english';
};
