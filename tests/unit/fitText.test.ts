import { describe, expect, it } from 'vitest';
import { fitText, watermarkSize } from '../../src/services/fitText';

// Every letter is half as wide as the font is high.
const measure = (text: string, font: string) => text.length * Number(/([\d.]+)px/.exec(font)![1]) * 0.5;
const font = (size: number) => `${size}px any`;
const fit = (text: string, twoLinesBelow?: number) =>
  fitText(text, { width: 500, height: 120, size: 50, twoLinesBelow }, font, measure);
const wide = ({ lines, size }: { lines: string[]; size: number }) =>
  Math.max(...lines.map((line) => line.length * size * 0.5));

describe('words in room of a fixed size', () => {
  it('are as large as asked for where they fit', () => {
    expect(fit('A short name', 30)).toEqual({ lines: ['A short name'], size: 50 });
  });

  it('get smaller where they do not, and nothing goes', () => {
    const name = fit('Alexandra Montgomery-Whitfield', 30);
    expect(name.lines).toEqual(['Alexandra Montgomery-Whitfield']);
    expect(name.size).toBeCloseTo(33.3, 1);
    expect(wide(name)).toBeLessThanOrEqual(500.001);
  });

  it('go onto two lines rather than get too small', () => {
    const long = fit('one two three four five six seven eight nine ten', 30);
    expect(long.lines).toHaveLength(2);
    expect(long.lines.join(' ')).toBe('one two three four five six seven eight nine ten');
    expect(wide(long)).toBeLessThanOrEqual(500.001);
    expect(long.size).toBeGreaterThan(30);
  });

  it('stay on one line where a word cannot be parted', () => {
    const word = fit('x'.repeat(100), 30);
    expect(word.lines).toHaveLength(1);
    expect(wide(word)).toBeCloseTo(500, 3);
  });
});

describe('the watermark', () => {
  const mark = { enabled: true, text: 'DRAFT', color: '#000', opacity: 0.2, fontSize: 48, diagonal: true };

  it('is as large as chosen where it fits', () => {
    expect(watermarkSize(mark, 595, 842, measure)).toBe(48);
  });

  it('is whole on the page, turned or not', () => {
    const text = 'Not for distribution outside the office';
    for (const [width, height] of [
      [595, 842],
      [842, 595],
      [300, 300],
    ]) {
      const flat = watermarkSize({ ...mark, text, diagonal: false }, width, height, measure);
      expect(text.length * flat * 0.5).toBeLessThanOrEqual(width);
      const turned = watermarkSize({ ...mark, text }, width, height, measure);
      const [cos, sin] = [Math.cos(0.611), Math.sin(0.611)];
      const long = text.length * turned * 0.5;
      expect(long * cos + turned * sin).toBeLessThanOrEqual(width);
      expect(long * sin + turned * cos).toBeLessThanOrEqual(height);
    }
  });
});
