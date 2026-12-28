import { describe, expect, it } from 'vitest';
import { findInText, normalizeArabicText } from '../../src/services/searchText';

const found = (query: string, text: string) =>
  findInText(query, text).map(({ start, end }) => text.slice(start, end));

describe('finding words however their letters are written', () => {
  it('takes the Persian and Urdu letters that look the same for the Arabic ones', () => {
    expect(found('مكتبي هنا', 'مکتبی ھنا')).toEqual(['مکتبی ھنا']);
    expect(found('مکتبی', 'مكتبي')).toEqual(['مكتبي']);
  });

  it('finds numbers in Arabic and in Latin digits', () => {
    expect(found('2026', 'عام ٢٠٢٦')).toEqual(['٢٠٢٦']);
    expect(found('٢٠٢٦', 'عام 2026')).toEqual(['2026']);
    expect(found('۲۰۲۶', 'عام ٢٠٢٦')).toEqual(['٢٠٢٦']);
  });

  it('leaves out vowel signs, kashida and invisible signs on both sides', () => {
    expect(found('المستمر', 'المســـتمر')).toEqual(['المســـتمر']);
    expect(found('مُديرٌ', 'مدير')).toEqual(['مدير']);
    expect(found('\u200fمدير\u200e', 'مدير')).toEqual(['مدير']);
    expect(normalizeArabicText('ٱلرَّحۡمَٰن')).toBe('الرحمن');
  });

  it('finds words that stand on two lines, and with any number of spaces', () => {
    expect(found('وحدة سكنية', 'عقد وحدة\nسكنية')).toEqual(['وحدة\nسكنية']);
    expect(found(' وحدة   سكنية ', 'عقد وحدة سكنية')).toEqual(['وحدة سكنية']);
  });

  it('does not mix up words that differ', () => {
    expect(found('سلام', 'سالم')).toEqual([]);
    expect(found('خلال', 'خالل')).toEqual([]);
    expect(found('', 'نص')).toEqual([]);
    expect(found('\u064f', 'نص')).toEqual([]);
  });

  it('finds every place once, without overlaps', () => {
    expect(findInText('aa', 'aaaaa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });
});
