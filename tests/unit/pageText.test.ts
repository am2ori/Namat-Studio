import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as pdfjsLib from 'pdfjs-dist';
import { correctWorker } from '../../scripts/pdfjs-worker.mjs';
import { extractAllPagesText, findSearchMatches, loadPdfJsDocument } from '../../src/services/pdfEngine';
import { readPageText, type PageTextItem } from '../../src/services/pageText';
import { arabicPdf, STORES } from '../arabicPdf';

pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(resolve('src/generated/pdf.worker.min.mjs')).href;

/** A piece of text of letter size 10 that begins at x, y and is `width` wide (5 for each letter when left out). */
const at = (str: string, x: number, y = 100, width = str.length * 5, size = 10): PageTextItem => ({
  str,
  transform: [size, 0, 0, size, x, y],
  width,
});
const read = (...items: PageTextItem[]) => readPageText(items).text;

const CONTRACT = [
  'عقد إيجار وحدة سكنية',
  'قيمة الإيجار السنوي 38,500 ريال تدفع على دفعتين',
  'يتحمل المستأجر فواتير الكهرباء والماء',
  'حرر في 14/03/2026 بملف Excel من نسختين',
];
const APPLICATION = ['الأولوية لخلاصة الأعمال والاختراعات', 'إلا الآن'];

describe.each(STORES)('an Arabic PDF that holds %s', (store) => {
  it('is read as it was written, line by line', async () => {
    const doc = await loadPdfJsDocument(arabicPdf([CONTRACT, APPLICATION], store));
    const pages = await extractAllPagesText(doc);
    // Arial has the Persian yeh and kaf for the Arabic ones: search takes them as the same letter
    const plain = (text = '') => text.replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/ھ|ہ/g, 'ه').split('\n');
    expect(plain(pages.get(1))).toEqual(CONTRACT);
    expect(plain(pages.get(2))).toEqual(APPLICATION);

    const count = (query: string) => findSearchMatches(query, pages).length;
    expect(count('المستأجر')).toBe(1);
    expect(count('الإيجار')).toBe(1);
    expect(count('ايجار')).toBe(2);
    expect(count('الإيجار السنوي 38,500 ريال')).toBe(1);
    expect(count('٣٨,٥٠٠')).toBe(1);
    expect(count('14/03/2026')).toBe(1);
    expect(count('الاختراعات')).toBe(1);
    // the last word of a line and the first of the next one
    expect(count('سكنية قيمة')).toBe(1);
  });
});

describe('the order of the pieces on a page', () => {
  it('reads an Arabic line from the right, whatever the order in the file', () => {
    const line = [at('كلمة', 80, 100, 20), at('ثانية', 50, 100, 25), at('أخيرة', 10, 100, 35)];
    expect(read(...line)).toBe('كلمة ثانية أخيرة');
    expect(read(...[...line].reverse())).toBe('كلمة ثانية أخيرة');
    expect(read(line[1], line[0], line[2])).toBe('كلمة ثانية أخيرة');
  });

  it('keeps numbers and Latin words inside an Arabic line from left to right', () => {
    // seen from the left:  ريال | 38 | , | 500 | قيمة
    expect(read(at('ريال', 10), at('38', 34), at(',', 44, 100, 2), at('500', 46), at('قيمة', 65))).toBe(
      'قيمة 38,500 ريال'
    );
    expect(read(at('ملف', 0), at('Adobe', 20), at('Reader', 50), at('افتح', 85))).toBe(
      'افتح Adobe Reader ملف'
    );
    expect(read(at('Office', 0), at('365', 34), at('برنامج', 55))).toBe('برنامج Office 365');
    // two numbers beside each other are read from the right as well
    expect(read(at('2026', 0), at('14', 30), at('يوم', 45))).toBe('يوم 14 2026');
    expect(read(at('50', 0), at('%', 10), at('نسبة', 20))).toBe('نسبة 50%');
    expect(read(at('19', 0), at('-', 10), at('كوفيد', 15))).toBe('كوفيد-19');
  });

  it('reads Arabic words inside an English line from the right', () => {
    const line = [at('The', 0), at('الملكية', 20, 100, 30), at('حقوق', 55), at('law', 80)];
    expect(read(...line)).toBe('The حقوق الملكية law');
    // which way a line runs that has Arabic at one end only is what the rest of the page says
    const name = [at('Name', 0), at('أحمد', 25)];
    expect(read(...name, at('A page in English', 0, 80))).toBe('Name أحمد\nA page in English');
    expect(read(...name, at('صفحة عربية كاملة', 0, 80))).toBe('أحمد Name\nصفحة عربية كاملة');
  });

  it('keeps columns apart and a table row together', () => {
    const columns = [
      at('يمين', 200, 100, 40),
      at('أول', 200, 85, 40),
      at('يسار', 100, 100, 40),
      at('ثان', 100, 85, 40),
    ];
    expect(read(...columns)).toBe('يمين\nأول\nيسار\nثان');
    expect(read(at('المبلغ', 100, 100, 40), at('ريال', 60, 100, 28))).toBe('المبلغ ريال');
  });

  it('does not draw the small lines beside a big title into it', () => {
    const title = at('عنوان', 100, 100, 200, 48);
    expect(read(title, at('سطر', 60, 108), at('تحته', 60, 94))).toBe('عنوان\nسطر\nتحته');
  });

  it('reads text that runs from the bottom to the top', () => {
    const up = (str: string, y: number): PageTextItem => ({
      str,
      transform: [0, 10, -10, 0, 50, y],
      width: 20,
    });
    expect(read(up('هنا', 10), up('اقرأ', 35))).toBe('اقرأ هنا');
  });

  it('takes bold text that is drawn twice as one', () => {
    expect(read(at('مهم', 50), at('مهم', 50.3), at('جدا', 30))).toBe('مهم جدا');
    expect(read(at('ll', 0, 100, 4), at('l', 4, 100, 2), at('l', 6, 100, 2))).toBe('llll');
  });
});

describe('where one word ends and the next begins', () => {
  it('sees the distance between letters, also when the file names no spaces', () => {
    expect(read(at('ك', 25, 100, 5), at('ت', 20, 100, 5), at('ب', 15, 100, 5), at('ل', 7, 100, 5))).toBe(
      'كتب ل'
    );
    expect(read(at('كت', 20, 100, 9.4), at('ب', 14.2, 100, 5))).toBe('كتب');
  });

  it('trusts a named space on a line that was squeezed, but not one without any width', () => {
    expect(read(at('من', 20), at(' ', 19, 100, 1), at('هنا', 4))).toBe('من هنا');
    expect(read(at('من', 20), at(' ', 20, 100, 0), at('ه', 15))).toBe('منه');
  });

  it('puts vowel signs that stand alone over their letter, not between words', () => {
    // «مُدير» with the sign in a piece of its own over the wide first letter
    const [m, sign] = [at('م', 60, 100, 20), at('\u064f', 69, 100, 2)];
    expect(read(at('دير', 45), sign, m)).toBe('مُدير');
    expect(read(m, at('\ufe79', 69, 100, 2), at('دير', 45))).toBe('مـُدير');
  });

  it('leaves out signs that are no text and items without any', () => {
    expect(read(at('للتق\u0003\u0003ديم', 0, 100, 40), at('', 0, 100, 0))).toBe('للتقديم');
    expect(readPageText([])).toEqual({ text: '', itemOf: [], fromOf: [], toOf: [], order: [] });
  });
});

describe('from the text back to the pieces', () => {
  it('knows for every character which part of which item it is', () => {
    const items = [at('\ufefbبد', 10, 100, 30), at(' ', 40, 100, 5), at('هنا', 45)];
    const { text, itemOf, fromOf, toOf, order } = readPageText(items);
    expect(text).toBe('هنا لابد');
    expect(order).toEqual([2, 1, 0]);
    expect(itemOf).toEqual([2, 2, 2, -1, 0, 0, 0, 0]);
    // lam and alef are the two letters of the first character
    expect(fromOf.slice(4)).toEqual([0, 0, 1, 2]);
    expect(toOf.slice(4)).toEqual([1, 1, 2, 3]);
  });
});

describe('the PDF.js worker', () => {
  const original = readFileSync(resolve('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), 'utf8');

  it('is the one of the installed version with the correction', () => {
    expect(readFileSync(resolve('src/generated/pdf.worker.min.mjs'), 'utf8')).toBe(correctWorker(original));
  });

  it('stops the build when PDF.js changed at that place', () => {
    expect(() => correctWorker('something else')).toThrow(/found 0/);
    expect(() => correctWorker(correctWorker(original))).toThrow(/found 0/);
  });
});
