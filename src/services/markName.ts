import type { AppLanguage, PdfAnnotation } from '../types/pdf';

const KINDS: Record<PdfAnnotation['type'] | NonNullable<PdfAnnotation['markStyle']>, string[]> = {
  text: ['نص', 'Text'],
  note: ['ملاحظة', 'Note'],
  highlight: ['تظليل', 'Highlight'],
  underline: ['تسطير', 'Underline'],
  strikeout: ['شطب', 'Strikethrough'],
  pen: ['رسم بالقلم', 'Pen drawing'],
  rect: ['مستطيل', 'Box'],
  circle: ['دائرة', 'Circle'],
  arrow: ['سهم', 'Arrow'],
  whiteout: ['تغطية', 'Cover'],
  signature: ['توقيع', 'Signature'],
  stamp: ['ختم', 'Stamp'],
  image: ['صورة', 'Picture'],
};

/** What a screen reader calls a mark: its kind, its page and the words it has. */
export function markName(mark: PdfAnnotation, lang: AppLanguage): string {
  const ar = lang === 'ar';
  // A stamp's words are kept for the saved file; its name stays the kind and the page.
  const text = mark.type === 'stamp' ? '' : (mark.text ?? '').trim().replace(/\s+/g, ' ');
  const tick = text === '✓' ? ['علامة صح', 'Check mark'] : text === '✗' ? ['علامة خطأ', 'Cross mark'] : null;
  const [arabic, english] = tick ?? KINDS[mark.markStyle ?? mark.type];
  const words = tick || !text ? '' : `: ${text.length > 80 ? `${text.slice(0, 80)}…` : text}`;
  return ar ? `${arabic}، الصفحة ${mark.pageNumber}${words}` : `${english}, page ${mark.pageNumber}${words}`;
}
