import { describe, expect, it } from 'vitest';
import { detectTextDirection, wrapTextLines } from '../../src/services/textLayout';

/** Every character is 10 units wide, so widths are easy to reason about. */
const measure = (s: string) => s.length * 10;

describe('detectTextDirection', () => {
  it('follows the first strong letter, like dir="auto"', () => {
    expect(detectTextDirection('مرحبا بالعالم')).toBe('rtl');
    expect(detectTextDirection('Hello world')).toBe('ltr');
    expect(detectTextDirection('مرحبا Hello')).toBe('rtl');
    expect(detectTextDirection('Hello مرحبا')).toBe('ltr');
  });

  it('ignores leading digits and punctuation', () => {
    expect(detectTextDirection('12/05 - ملاحظة')).toBe('rtl');
    expect(detectTextDirection('(1) Note')).toBe('ltr');
  });

  it('treats text without letters, and the empty string, as left to right', () => {
    expect(detectTextDirection('')).toBe('ltr');
    expect(detectTextDirection('123 456')).toBe('ltr');
  });

  it('recognises Arabic presentation forms', () => {
    expect(detectTextDirection('\uFE8D\uFEDF')).toBe('rtl');
  });
});

describe('wrapTextLines', () => {
  it('keeps short text on one line', () => {
    expect(wrapTextLines('hello world', 200, measure)).toEqual(['hello world']);
  });

  it('wraps between words when the line is full', () => {
    // 5 chars per line
    expect(wrapTextLines('aa bb cc dd', 50, measure)).toEqual(['aa bb', 'cc dd']);
  });

  it('keeps the user\'s own line breaks and empty lines', () => {
    expect(wrapTextLines('one\n\ntwo', 200, measure)).toEqual(['one', '', 'two']);
  });

  it('splits a word wider than the line by characters', () => {
    expect(wrapTextLines('abcdefghij', 40, measure)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('starts a long word on a fresh line after the words before it', () => {
    expect(wrapTextLines('hi abcdefgh', 40, measure)).toEqual(['hi', 'abcd', 'efgh']);
  });

  it('never loses or reorders characters', () => {
    const text = 'the quick brown fox jumps over the lazy dog and keeps running';
    const lines = wrapTextLines(text, 90, measure);
    expect(lines.join(' ')).toBe(text);
    for (const l of lines) expect(measure(l)).toBeLessThanOrEqual(90);
  });

  it('wraps Arabic text by words too', () => {
    const lines = wrapTextLines('هذا نص عربي طويل يحتاج إلى التفاف', 100, measure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe('هذا نص عربي طويل يحتاج إلى التفاف');
  });

  it('survives a zero or tiny width without looping forever', () => {
    expect(() => wrapTextLines('abc def', 0, measure)).not.toThrow();
    expect(wrapTextLines('abc', 0, measure).join('')).toBe('abc');
  });
});
