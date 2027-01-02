import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, List, Search, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, SearchMatch } from '../types/pdf';
import {
  formatSearchSummary,
  splitSnippet,
  summarizeMatches,
  visibleMatchCount,
} from '../services/searchSummary';
import { scrollSideways } from '../services/scrollSideways';

/** How many results the list draws at first, and how many more each "show more" adds. */
const RESULTS_PAGE_SIZE = 200;

interface SearchBarProps {
  lang: AppLanguage;
  query: string;
  matches: SearchMatch[];
  activeMatchIndex?: number;
  currentPage: number;
  onQueryChange: (query: string) => void;
  onJumpToPage: (pageNumber: number) => void;
  onNextMatch?: () => void;
  onPrevMatch?: () => void;
  /** Makes the result at this position (in `matches`) the active one and jumps to its page. */
  onSelectMatch?: (index: number) => void;
  onClose: () => void;
  /** Changes each time the user asks to search again (Ctrl+F): the input takes focus and selects its text. */
  focusRequest?: number;
  /** The text of the pages is still being read: what was found so far is not all. */
  reading?: boolean;
}

/** Text search across all pages: counter (`1 من 3`), Enter/Shift+Enter navigation, and page chips. */
export function SearchBar({
  lang,
  query,
  matches,
  activeMatchIndex = 0,
  currentPage,
  onQueryChange,
  onJumpToPage,
  onNextMatch,
  onPrevMatch,
  onSelectMatch,
  onClose,
  focusRequest = 0,
  reading,
}: SearchBarProps) {
  const t = getTranslations(lang);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const [showList, setShowList] = useState(false);
  const [listLimit, setListLimit] = useState(RESULTS_PAGE_SIZE);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  // A new search starts again from the first results.
  useEffect(() => {
    setListLimit(RESULTS_PAGE_SIZE);
  }, [query]);

  // Keep the active result in view while stepping through the matches (Enter / the arrows).
  useEffect(() => {
    if (showList) activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [showList, activeMatchIndex, matches]);

  const summary = useMemo(() => summarizeMatches(matches), [matches]);
  const shownCount = visibleMatchCount(matches.length, listLimit, activeMatchIndex);
  const listVisible = showList && query.trim() !== '' && matches.length > 0;

  // Unique pages with at least one match (so page chips stay compact even when a page has 20 hits).
  const pageChips = useMemo(() => {
    const seen = new Map<number, number>();
    for (const m of matches) seen.set(m.pageNumber, (seen.get(m.pageNumber) ?? 0) + 1);
    return Array.from(seen.entries());
  }, [matches]);

  return (
    <div
      className={`relative bg-white dark:bg-[#14161D] border-b border-stone-200 dark:border-white/10 px-3 py-1.5 flex flex-wrap items-center justify-center gap-2 shrink-0 ${
        listVisible ? 'z-40' : 'z-20' // above the page badge while the results list hangs over the page
      }`}
    >
      <div className="relative flex-1 min-w-[200px] max-w-md flex items-center gap-1">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onPrevMatch?.();
                else onNextMatch?.();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            aria-label={lang === 'ar' ? 'بحث داخل المستند' : 'Search document'}
            placeholder={
              lang === 'ar' ? 'ابحث عن أي كلمة داخل المستند...' : 'Search text across all pages...'
            }
            className="w-full pe-9 ps-3 py-1 rounded-xl border border-stone-300 dark:border-white/15 bg-[#FAF9F6] dark:bg-[#0B0C0F] text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
          />
        </div>

        {query.trim() && (
          <div className="flex items-center gap-1 shrink-0">
            <span
              data-testid="search-counter"
              className="px-2 py-0.5 rounded-lg bg-stone-100 dark:bg-white/5 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 whitespace-nowrap"
            >
              {matches.length > 0
                ? lang === 'ar'
                  ? `${activeMatchIndex + 1} من ${matches.length}`
                  : `${activeMatchIndex + 1} of ${matches.length}`
                : reading
                  ? lang === 'ar'
                    ? 'جارٍ البحث'
                    : 'Searching'
                  : '0'}
              {reading && '…'}
            </span>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={onPrevMatch}
              title={lang === 'ar' ? 'النتيجة السابقة (Shift+Enter)' : 'Previous match (Shift+Enter)'}
              aria-label={lang === 'ar' ? 'النتيجة السابقة' : 'Previous match'}
              className="p-1 rounded-lg bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10 disabled:opacity-35 transition"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={onNextMatch}
              title={lang === 'ar' ? 'النتيجة التالية (Enter)' : 'Next match (Enter)'}
              aria-label={lang === 'ar' ? 'النتيجة التالية' : 'Next match'}
              className="p-1 rounded-lg bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10 disabled:opacity-35 transition"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={() => setShowList((open) => !open)}
              aria-expanded={listVisible}
              aria-controls="search-results-panel"
              title={lang === 'ar' ? 'عرض كل النتائج في قائمة' : 'Show all results in a list'}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap disabled:opacity-35 transition ${
                listVisible
                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
                  : 'bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'قائمة النتائج' : 'Results list'}</span>
            </button>
          </div>
        )}
      </div>

      {query.trim() && (
        <div
          onWheel={scrollSideways}
          className="flex items-center gap-1 text-xs font-bold overflow-x-auto no-scrollbar max-w-full"
        >
          <span className="text-slate-500 shrink-0">({matches.length}):</span>
          {pageChips.map(([pageNumber, count]) => (
            <button
              key={pageNumber}
              type="button"
              onClick={() => onJumpToPage(pageNumber)}
              className={`px-2 py-0.5 rounded-lg border transition shrink-0 ${
                currentPage === pageNumber
                  ? 'bg-[#E11D48] text-white border-[#E11D48]'
                  : 'bg-stone-100 dark:bg-white/5 border-stone-200 dark:border-white/10'
              }`}
            >
              {t.pageLabel} {pageNumber}
              {count > 1 ? ` ×${count}` : ''}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onClose}
        aria-label={lang === 'ar' ? 'إغلاق البحث' : 'Close search'}
        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
      >
        <X className="w-4 h-4" />
      </button>

      {listVisible && (
        <section
          id="search-results-panel"
          aria-label={lang === 'ar' ? 'قائمة نتائج البحث' : 'Search results'}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setShowList(false);
              inputRef.current?.focus();
            }
          }}
          className="absolute top-full inset-x-0 mx-auto w-[min(34rem,100%)] max-h-[45vh] overflow-y-auto bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10 rounded-b-2xl shadow-2xl z-40"
        >
          <div
            data-testid="search-summary"
            aria-live="polite"
            className="sticky top-0 bg-stone-50 dark:bg-[#0B0C0F] border-b border-stone-200 dark:border-white/10 px-3 py-1.5 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2"
          >
            <span>{formatSearchSummary(summary.results, summary.pages, lang)}</span>
            <button
              type="button"
              onClick={() => {
                setShowList(false);
                inputRef.current?.focus();
              }}
              aria-label={lang === 'ar' ? 'إخفاء القائمة' : 'Hide list'}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul>
            {matches.slice(0, shownCount).map((match, index) => {
              const isActive = index === activeMatchIndex;
              const startsPage = index === 0 || matches[index - 1].pageNumber !== match.pageNumber;
              const { before, hit, after } = splitSnippet(match);
              return (
                <li key={`${match.pageNumber}-${match.occurrenceIndexInPage ?? index}`}>
                  {startsPage && (
                    <div className="px-3 pt-2 pb-0.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                      {t.pageLabel} {match.pageNumber}
                    </div>
                  )}
                  <button
                    type="button"
                    ref={isActive ? activeItemRef : undefined}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => onSelectMatch?.(index)}
                    className={`w-full text-start px-3 py-1.5 text-xs leading-relaxed border-s-4 transition ${
                      isActive
                        ? 'bg-rose-50 dark:bg-rose-950/35 border-[#E11D48]'
                        : 'border-transparent hover:bg-stone-100 dark:hover:bg-white/5'
                    }`}
                  >
                    <span dir="auto" className="block text-slate-600 dark:text-slate-300">
                      {before}
                      {hit && (
                        <mark className="bg-amber-200 dark:bg-amber-400/40 text-slate-900 dark:text-white font-extrabold rounded px-0.5">
                          {hit}
                        </mark>
                      )}
                      {after}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shownCount < matches.length && (
            <button
              type="button"
              onClick={() => setListLimit(shownCount + RESULTS_PAGE_SIZE)}
              className="w-full px-3 py-2 text-xs font-extrabold text-[#E11D48] hover:bg-stone-100 dark:hover:bg-white/5"
            >
              {lang === 'ar'
                ? `عرض المزيد (${shownCount} من ${matches.length})`
                : `Show more (${shownCount} of ${matches.length})`}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
