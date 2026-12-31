// Sample documents for the pictures and tests of the phone apps: invented people, Arabic and English. The text is set
// by a real browser, so Arabic is joined and ordered as in documents from real programs; a few form fields are added.
/* global document -- used inside the page */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PDFDocument } from 'pdf-lib';

const require = createRequire(import.meta.url);

const font = (subset, weight) => {
  const file = require.resolve(`@fontsource/tajawal/files/tajawal-${subset}-${weight}-normal.woff2`);
  return `@font-face{font-family:T;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')})}`;
};

const TEXT = {
  ar: {
    dir: 'rtl',
    title: 'محضر اجتماع نادي القراءة',
    sections: [
      ['الحضور', 'حضرت سلمى الناصر وكريم البدوي وليان السعيد وماجد العلي، واعتذر يزن الحداد.'],
      [
        'كتاب الشهر',
        'اتفق الأعضاء على قراءة رواية قصيرة عن مدينة ساحلية، ومناقشتها بعد ثلاثة أسابيع في مكتبة الحي.',
      ],
      ['المهام', 'تحجز سلمى القاعة، ويعدّ كريم أسئلة النقاش، وترسل ليان تذكيراً قبل الموعد بيومين.'],
      ['الميزانية', 'صُرف مئة وخمسون ريالاً على الضيافة، وبقي في الصندوق ثلاثمئة ريال.'],
    ],
    field: 'اسم العضو:',
    agree: 'أوافق على المحضر',
  },
  en: {
    dir: 'ltr',
    title: 'Garden Club Minutes',
    sections: [
      ['Present', 'Nora Hale, Peter Quill, Amira Sand and Jonas Brook attended. Lea Marsh sent apologies.'],
      [
        'Spring planting',
        'Members agreed to plant beans and marigolds along the south wall in the second week of April.',
      ],
      ['Tasks', 'Nora orders the seed, Peter repairs the water butt and Amira draws up the watering rota.'],
      ['Funds', 'Forty pounds were spent on compost. One hundred and ten pounds remain in the tin.'],
    ],
    field: 'Member name:',
    agree: 'I accept these minutes',
  },
};

/** Where the form fields are drawn, in CSS pixels of an A4 page at 96 dpi (794 x 1123). */
const FIELD = { top: 930, height: 36 };

function html(lang) {
  const t = TEXT[lang];
  const side = lang === 'ar' ? 'right' : 'left';
  const page = (n) => `<section>
    <h1>${t.title} — ${n}</h1>
    ${t.sections.map(([h, p]) => `<h2>${h}</h2><p>${p}</p><p>${p}</p>`).join('')}
    ${n === 1 ? `<div class="f" style="top:${FIELD.top}px;${side}:72px">${t.field}</div><div class="f" style="top:${FIELD.top + 60}px;${side}:112px">${t.agree}</div>` : ''}
  </section>`;
  return `<!doctype html><html dir="${t.dir}" lang="${lang}"><meta charset="utf-8"><style>
    ${['arabic', 'latin'].flatMap((s) => [font(s, 400), font(s, 700)]).join('')}
    @page{size:794px 1123px;margin:0} body{margin:0;font-family:T;color:#1c1917}
    section{box-sizing:border-box;width:794px;height:1123px;padding:64px 72px;position:relative;overflow:hidden;break-after:page}
    h1{font-size:34px;margin:0 0 24px} h2{font-size:22px;margin:20px 0 6px;color:#9f1239} p{font-size:18px;line-height:1.7;margin:0 0 8px}
    .f{position:absolute;font-size:18px;font-weight:700}
  </style><body>${[1, 2, 3, 4].map(page).join('')}</body></html>`;
}

/** @param {import('@playwright/test').Browser} browser */
export async function makeSample(browser, lang) {
  const page = await browser.newPage();
  await page.setContent(html(lang));
  await page.evaluate(() => document.fonts.ready);
  const printed = await page.pdf({
    width: '794px',
    height: '1123px',
    printBackground: true,
    outline: true, // the headings become the document's outline
    tagged: true,
  });
  await page.close();

  const doc = await PDFDocument.load(printed);
  const first = doc.getPage(0);
  const k = first.getWidth() / 794;
  const left = (x, w) => (lang === 'ar' ? 794 - x - w : x) * k;
  const bottom = (y, h) => first.getHeight() - (y + h) * k;
  const form = doc.getForm();
  form.createTextField('member').addToPage(first, {
    x: left(220, 320),
    y: bottom(FIELD.top - 4, FIELD.height),
    width: 320 * k,
    height: FIELD.height * k,
  });
  form
    .createCheckBox('accepted')
    .addToPage(first, { x: left(72, 26), y: bottom(FIELD.top + 62, 26), width: 26 * k, height: 26 * k });
  return Buffer.from(await doc.save());
}

export const SAMPLE_NAME = { ar: 'محضر-نادي-القراءة.pdf', en: 'garden-club-minutes.pdf' };
