import { describe, expect, it } from 'vitest';
import { fitFieldText, layoutTextBox } from '../../src/services/markLayout';
import { visualOrderRtl } from '../../src/services/textLayout';

/** Every letter half as wide as the font is high. */
const measure = (text: string, font: string) => (text.length * Number(/([\d.]+)px/.exec(font)![1])) / 2;
const box = { type: 'text' as const, x: 0.1, y: 0.5, width: 0.5, height: 0.05, fontSize: 10, text: 'word' };

describe('the box of typed text', () => {
  it('stays as stored when the text fits', () => {
    expect(layoutTextBox(box, 200, 1000, measure)).toMatchObject({ y: 500, height: 50, lines: ['word'] });
  });

  it('grows with the text, and a box made larger by hand stays larger', () => {
    const long = { ...box, text: 'word '.repeat(40).trim() };
    const grown = layoutTextBox(long, 200, 1000, measure);
    expect(grown.lines.join(' ')).toBe(long.text);
    expect(grown.height).toBeCloseTo(8 + grown.lines.length * 13.75);
    expect(layoutTextBox({ ...box, height: 0.3 }, 200, 1000, measure).height).toBe(300);
  });

  it('moves up at the lower edge, and says when the page is too short', () => {
    const low = layoutTextBox({ ...box, y: 0.98, text: 'a\nb\nc\nd' }, 200, 1000, measure);
    expect(low.y + low.height).toBeCloseTo(1000);
    expect(low.cut).toBe(false);
    expect(layoutTextBox({ ...box, text: 'a\n'.repeat(100) }, 200, 1000, measure)).toMatchObject({
      y: 0,
      height: 1000,
      cut: true,
    });
  });
});

describe('the letters of a form field', () => {
  it('keep their size while the value fits, then get smaller, down to a limit that is said', () => {
    const fit = (text: string, multiline = false) => fitFieldText({ multiline }, text, 108, 20, measure);
    expect(fit('short')).toMatchObject({ fontSize: 12, cut: false });
    const smaller = fit('x'.repeat(25));
    expect(smaller.fontSize).toBeLessThan(12);
    expect(smaller.cut).toBe(false);
    expect(fit('x'.repeat(100))).toMatchObject({ fontSize: 6, cut: true, lines: ['x'.repeat(100)] });
    expect(fit('word '.repeat(60), true)).toMatchObject({ fontSize: 6, cut: true });
  });
});

describe('one character to a box, right to left', () => {
  it('keeps the digits of a number in their order', () => {
    expect(visualOrderRtl('أ١٢ب').join('')).toBe('ب١٢أ');
  });
});
