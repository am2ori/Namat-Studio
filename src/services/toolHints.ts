import type { AppLanguage, ToolType } from '../types/pdf';

const HINTS: Partial<Record<ToolType, { ar: string; en: string }>> = {
  text: {
    ar: 'اضغط في أي مكان على الورقة للكتابة المباشرة فوراً',
    en: 'Click anywhere on the page to type directly',
  },
  highlight: {
    ar: 'اسحب فوق السطور لتظليلها باللون الأصفر',
    en: 'Drag across text to highlight',
  },
  pen: {
    ar: 'ارسم بحرية فوق الورقة بإصبعك أو بالماوس',
    en: 'Draw freely on the page',
  },
  whiteout: {
    ar: 'اسحب فوق أي كلمة قديمة لتغطيتها باللون الأبيض',
    en: 'Drag over old text to cover it with whiteout',
  },
  note: {
    ar: 'اضغط في أي مكان على الورقة لإضافة ملاحظة صفراء',
    en: 'Click anywhere on the page to place a sticky note',
  },
  rect: {
    ar: 'اسحب على الورقة لرسم الشكل أو اضغط لإضافته',
    en: 'Drag on the page to draw the shape',
  },
  circle: {
    ar: 'اسحب على الورقة لرسم الشكل أو اضغط لإضافته',
    en: 'Drag on the page to draw the shape',
  },
  arrow: {
    ar: 'اسحب على الورقة لرسم الشكل أو اضغط لإضافته',
    en: 'Drag on the page to draw the shape',
  },
};

/** The one-line hint shown under the toolbar while a drawing tool is selected (null for tools with none). */
export function toolHintText(lang: AppLanguage, tool: ToolType): string | null {
  return HINTS[tool]?.[lang] ?? null;
}
