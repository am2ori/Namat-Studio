import type { AppLanguage, SearchMatch } from '../types/pdf';

/** How many results there are and on how many pages (a page with ten hits counts once). */
export function summarizeMatches(matches: readonly SearchMatch[]): { results: number; pages: number } {
  const pages = new Set<number>();
  for (const match of matches) pages.add(match.pageNumber);
  return { results: matches.length, pages: pages.size };
}

/**
 * Arabic counted noun: 1 and 2 have their own forms, 3-10 take the plural, and 11 and above take the singular
 * after the number (`11 نتيجة`). The rule looks at the last two digits, so 103 is "نتائج" and 111 is "نتيجة".
 */
export function arabicCount(
  n: number,
  forms: { one: string; two: string; few: string; many: string }
): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  const lastTwo = n % 100;
  if (lastTwo >= 3 && lastTwo <= 10) return `${n} ${forms.few}`;
  return `${n} ${forms.many}`;
}

/** "12 نتيجة في 3 صفحات" / "12 results on 3 pages", correct for every count in both languages. */
export function formatSearchSummary(results: number, pages: number, lang: AppLanguage): string {
  if (lang === 'en') {
    if (results === 0) return 'No results';
    const r = results === 1 ? '1 result' : `${results} results`;
    const p = pages === 1 ? '1 page' : `${pages} pages`;
    return `${r} on ${p}`;
  }
  if (results === 0) return 'لا توجد نتائج';
  const r = arabicCount(results, { one: 'نتيجة واحدة', two: 'نتيجتان', few: 'نتائج', many: 'نتيجة' });
  const p = arabicCount(pages, { one: 'صفحة واحدة', two: 'صفحتين', few: 'صفحات', many: 'صفحة' });
  return `${r} في ${p}`;
}

/**
 * The text of a result split in three parts around the hit, so the hit can be drawn in bold. When the position
 * of the hit is unknown the whole text is "before".
 */
export function splitSnippet(match: SearchMatch): { before: string; hit: string; after: string } {
  const range = match.snippetHighlight;
  if (!range || range.start < 0 || range.end > match.snippet.length || range.start >= range.end) {
    return { before: match.snippet, hit: '', after: '' };
  }
  return {
    before: match.snippet.slice(0, range.start),
    hit: match.snippet.slice(range.start, range.end),
    after: match.snippet.slice(range.end),
  };
}

/** The results kept on screen: the first `limit`, always including the active one. */
export function visibleMatchCount(total: number, limit: number, activeIndex: number): number {
  return Math.min(total, Math.max(limit, activeIndex + 1));
}
