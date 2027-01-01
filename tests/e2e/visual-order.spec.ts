/**
 * The order in which the words of a line are written into a PDF is the order in which a browser paints them: compared
 * for a few hundred lines mixed of Arabic, Latin, digits and punctuation.
 */
import { expect, test } from '@playwright/test';
import { visualOrder } from '../../src/services/visualOrder';

const PIECES = [
  ...['معيار', 'طلب', 'من', 'شركة', 'مُحَمَّد', 'و'],
  ...['ISO', 'iPhone', 'ABC', 'x', 'km'],
  ...['9001', '15', '12', '3.5', '1,200', '07/04/2026', '١٢', '٤٫٥'],
  ...[
    '-',
    '+',
    '%',
    '$',
    '.',
    ',',
    ':',
    '/',
    '(',
    ')',
    '[',
    ']',
    '"',
    '!',
    '?',
    '=',
    '*',
    '#',
    '°',
    '،',
    '؟',
  ],
];

/** The same lines on every run. */
function lines(count: number): string[] {
  let seed = 20260401;
  const next = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  return Array.from({ length: count }, () => {
    let line = '';
    for (let i = 2 + next(8); i > 0; i--) line += PIECES[next(PIECES.length)] + (next(3) ? ' ' : '');
    return line.trim();
  });
}

const EXAMPLES = [
  'معيار ISO 9001 الجديد',
  'طلب من شركة ABC-12 بمبلغ',
  'هاتف iPhone 15 جديد',
  'خصم 15% على (السعر) اليوم',
];

for (const rtl of [true, false]) {
  test(`a ${rtl ? 'right-to-left' : 'left-to-right'} line is written as the browser paints it`, async ({
    page,
  }) => {
    const all = [...EXAMPLES, ...lines(600)];
    await page.setContent('<div id="line" style="white-space: pre; font: 16px monospace"></div>');
    const painted = await page.evaluate(
      ({ all, rtl }) => {
        const line = document.getElementById('line')!;
        line.dir = rtl ? 'rtl' : 'ltr';
        return all.map((text) => {
          const spans = Array.from(text, (char) => {
            const span = document.createElement('span');
            span.textContent = char;
            return span;
          });
          line.replaceChildren(...spans);
          // Marks have no width of their own: their place is their letter's.
          return spans
            .filter((span) => !/\p{M}/u.test(span.textContent!))
            .map((span) => ({ char: span.textContent!, x: span.getBoundingClientRect().x }))
            .sort((a, b) => a.x - b.x)
            .map((s) => s.char)
            .join('');
        });
      },
      { all, rtl }
    );
    const ours = all.map((text) => visualOrder(text, rtl).join('').replace(/\p{M}/gu, ''));
    // A browser shows the mirrored bracket; the file keeps the typed one.
    const unmirrored = (s: string) => s.replace(/[()[\]]/g, '|');
    const differing = all.filter((_, i) => unmirrored(ours[i]) !== unmirrored(painted[i]));
    expect(differing.slice(0, 5)).toEqual([]);
    expect(differing).toHaveLength(0);
  });
}
