import { useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, SearchMatch } from '../types/pdf';

interface SearchBarProps {
  lang: AppLanguage;
  query: string;
  matches: SearchMatch[];
  currentPage: number;
  onQueryChange: (query: string) => void;
  onJumpToPage: (pageNumber: number) => void;
  onClose: () => void;
  /** Changes each time the user asks to search again (Ctrl+F): the input takes focus and selects its text. */
  focusRequest?: number;
}

/** Text search across all pages: the input plus one chip per page that has a match. */
export function SearchBar({
  lang,
  query,
  matches,
  currentPage,
  onQueryChange,
  onJumpToPage,
  onClose,
  focusRequest = 0,
}: SearchBarProps) {
  const t = getTranslations(lang);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  return (
    <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 flex flex-wrap items-center justify-center gap-2 z-20 shrink-0">
      <div className="relative flex-1 min-w-[200px] max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute end-3 top-1/2 -translate-y-1/2" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={
            lang === 'ar' ? 'ابحث عن أي كلمة داخل المستند...' : 'Search text across all pages...'
          }
          className="w-full pe-9 ps-3 py-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      {query.trim() && (
        <div className="flex items-center gap-1 text-xs font-bold overflow-x-auto no-scrollbar max-w-full">
          <span className="text-slate-500 shrink-0">({matches.length}):</span>
          {matches.map((m, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onJumpToPage(m.pageNumber)}
              className={`px-2 py-0.5 rounded-lg border transition shrink-0 ${
                currentPage === m.pageNumber
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
              }`}
            >
              {t.pageLabel} {m.pageNumber}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={onClose}
        className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
