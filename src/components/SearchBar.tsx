import { useEffect, useMemo, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, SearchMatch } from '../types/pdf';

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
  onClose: () => void;
  /** Changes each time the user asks to search again (Ctrl+F): the input takes focus and selects its text. */
  focusRequest?: number;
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
  onClose,
  focusRequest = 0,
}: SearchBarProps) {
  const t = getTranslations(lang);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  // Unique pages with at least one match (so page chips stay compact even when a page has 20 hits).
  const pageChips = useMemo(() => {
    const seen = new Map<number, number>();
    for (const m of matches) seen.set(m.pageNumber, (seen.get(m.pageNumber) ?? 0) + 1);
    return Array.from(seen.entries());
  }, [matches]);

  return (
    <div className="bg-white dark:bg-[#14161D] border-b border-stone-200 dark:border-white/10 px-3 py-1.5 flex flex-wrap items-center justify-center gap-2 z-20 shrink-0">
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
                : '0'}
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
          </div>
        )}
      </div>

      {query.trim() && (
        <div className="flex items-center gap-1 text-xs font-bold overflow-x-auto no-scrollbar max-w-full">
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
    </div>
  );
}
