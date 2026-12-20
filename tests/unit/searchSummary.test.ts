import { describe, expect, it } from 'vitest';
import {
  formatSearchSummary,
  splitSnippet,
  summarizeMatches,
  visibleMatchCount,
} from '../../src/services/searchSummary';
import { findSearchMatches } from '../../src/services/pdfEngine';
import type { SearchMatch } from '../../src/types/pdf';

const match = (patch: Partial<SearchMatch> = {}): SearchMatch => ({
  pageNumber: 1,
  snippet: '...abc hello def...',
  ...patch,
});

describe('summarizeMatches', () => {
  it('counts results and the distinct pages they are on', () => {
    expect(summarizeMatches([])).toEqual({ results: 0, pages: 0 });
    expect(
      summarizeMatches([match({ pageNumber: 2 }), match({ pageNumber: 2 }), match({ pageNumber: 5 })])
    ).toEqual({ results: 3, pages: 2 });
  });
});

describe('formatSearchSummary', () => {
  it('Arabic: one, two, 3-10 plural, 11+ singular, and the last two digits decide', () => {
    expect(formatSearchSummary(0, 0, 'ar')).toBe('لا توجد نتائج');
    expect(formatSearchSummary(1, 1, 'ar')).toBe('نتيجة واحدة في صفحة واحدة');
    expect(formatSearchSummary(2, 2, 'ar')).toBe('نتيجتان في صفحتين');
    expect(formatSearchSummary(3, 3, 'ar')).toBe('3 نتائج في 3 صفحات');
    expect(formatSearchSummary(10, 10, 'ar')).toBe('10 نتائج في 10 صفحات');
    expect(formatSearchSummary(11, 11, 'ar')).toBe('11 نتيجة في 11 صفحة');
    expect(formatSearchSummary(99, 12, 'ar')).toBe('99 نتيجة في 12 صفحة');
    expect(formatSearchSummary(103, 1, 'ar')).toBe('103 نتائج في صفحة واحدة');
    expect(formatSearchSummary(111, 1, 'ar')).toBe('111 نتيجة في صفحة واحدة');
    expect(formatSearchSummary(102, 2, 'ar')).toBe('102 نتيجة في صفحتين');
  });

  it('English: singular and plural', () => {
    expect(formatSearchSummary(0, 0, 'en')).toBe('No results');
    expect(formatSearchSummary(1, 1, 'en')).toBe('1 result on 1 page');
    expect(formatSearchSummary(12, 3, 'en')).toBe('12 results on 3 pages');
    expect(formatSearchSummary(2, 1, 'en')).toBe('2 results on 1 page');
  });
});

describe('splitSnippet', () => {
  it('cuts the text around the hit', () => {
    expect(splitSnippet(match({ snippetHighlight: { start: 7, end: 12 } }))).toEqual({
      before: '...abc ',
      hit: 'hello',
      after: ' def...',
    });
  });

  it('shows the whole text when the hit position is missing or wrong', () => {
    const whole = { before: '...abc hello def...', hit: '', after: '' };
    expect(splitSnippet(match())).toEqual(whole);
    expect(splitSnippet(match({ snippetHighlight: { start: 5, end: 5 } }))).toEqual(whole);
    expect(splitSnippet(match({ snippetHighlight: { start: -1, end: 4 } }))).toEqual(whole);
    expect(splitSnippet(match({ snippetHighlight: { start: 2, end: 999 } }))).toEqual(whole);
  });
});

describe('visibleMatchCount', () => {
  it('shows the first results, never fewer than up to the active one, never more than exist', () => {
    expect(visibleMatchCount(1000, 200, 0)).toBe(200);
    expect(visibleMatchCount(1000, 200, 450)).toBe(451);
    expect(visibleMatchCount(50, 200, 3)).toBe(50);
    expect(visibleMatchCount(0, 200, 0)).toBe(0);
  });
});

describe('the highlight range produced by findSearchMatches', () => {
  const hitOf = (m: SearchMatch) => {
    const { hit } = splitSnippet(m);
    return hit;
  };

  it('marks exactly the matched text, in any letter case', () => {
    const [m] = findSearchMatches('HELLO', new Map([[1, 'Say Hello to everyone']]));
    expect(hitOf(m)).toBe('Hello');
  });

  it('keeps the context short and the mark inside the snippet when the hit is at the edges', () => {
    const long = 'x'.repeat(100) + 'needle' + 'y'.repeat(100);
    const [m] = findSearchMatches('needle', new Map([[1, long]]));
    expect(hitOf(m)).toBe('needle');
    expect(m.snippet.length).toBeLessThan(80);
    const [start] = findSearchMatches('needle', new Map([[1, 'needle first']]));
    expect(hitOf(start)).toBe('needle');
    const [end] = findSearchMatches('needle', new Map([[1, 'ends with needle']]));
    expect(hitOf(end)).toBe('needle');
  });

  it('marks the written form of an Arabic word: diacritics and letter variants stay inside the mark', () => {
    const [diacritics] = findSearchMatches('السلام', new Map([[1, 'قال: السَّلَامُ عَلَيْكُمْ']]));
    expect(hitOf(diacritics)).toBe('السَّلَامُ');
    const [variant] = findSearchMatches('احمد', new Map([[1, 'جاء أَحْمَدُ مبكراً']]));
    expect(hitOf(variant)).toBe('أَحْمَدُ');
    const [teh] = findSearchMatches('مدرسه', new Map([[1, 'ذهب إلى المدرسة صباحاً']]));
    expect(hitOf(teh)).toBe('مدرسة');
  });

  it('marks text stored in visual order (reversed) as it is written', () => {
    const stored = [...'المستند'].reverse().join('');
    const [m] = findSearchMatches('المستند', new Map([[1, `x ${stored} y`]]));
    expect(hitOf(m)).toBe(stored);
  });

  it('marks every occurrence separately', () => {
    const hits = findSearchMatches('ab', new Map([[1, 'ab cd AB ef ab']]));
    expect(hits.map(hitOf)).toEqual(['ab', 'AB', 'ab']);
  });

  it('marks a ligature as the single character it is in the file', () => {
    // U+FDF2 (a ligature for the word "Allah") normalises to four letters, all inside one written character
    const [m] = findSearchMatches('الله', new Map([[1, 'ab \uFDF2 cd']]));
    expect(hitOf(m)).toBe('\uFDF2');
  });
});
