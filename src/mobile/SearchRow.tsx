/** Search in place of the top bar. */
import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, List, X } from 'lucide-react';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { openSheet } from './mobileStore';
import { FIELD, IconButton } from './ui';
import { useStrings } from './strings';

export function SearchRow({ session, onClose }: { session: DocumentSession; onClose: () => void }) {
  const t = useStrings();
  const input = useRef<HTMLInputElement | null>(null);
  const { searchQuery, searchMatches, activeMatchIndex, searchFocusRequest } = session;
  const { readTextNow } = session;
  useEffect(() => readTextNow(), [readTextNow]);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [searchFocusRequest]);
  const count = searchMatches.length;
  const reading = session.pagesTextMap.size < session.totalPages;
  const found = count > 0 ? t.matchCount(activeMatchIndex + 1, count) : t.noMatches;
  return (
    <div role="search" className="flex flex-wrap items-center gap-[8px] px-[8px] py-[4px]">
      <input
        ref={input}
        type="search"
        enterKeyHint="search"
        value={searchQuery}
        onChange={(e) => session.runSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) session.prevMatch();
            else session.nextMatch();
          }
        }}
        aria-label={t.searchPlaceholder}
        placeholder={t.searchPlaceholder}
        className={`${FIELD} flex-[1_1_10rem] min-w-0 w-auto`}
      />
      <IconButton icon={X} label={t.closeSearch} onClick={onClose} />
      {searchQuery.trim() !== '' && (
        <div className="w-full flex items-center gap-[8px]">
          {/* Read out when the search begins and when it is done, not at every page that arrives. */}
          <p role="status" data-testid="search-counter" className="flex-1 min-w-0 px-[8px] font-bold">
            {reading ? (
              <>
                <span aria-hidden="true">{count > 0 ? t.soFar(found) : t.searching}</span>
                <span className="sr-only !m-0">{t.searching}</span>
              </>
            ) : (
              found
            )}
          </p>
          <IconButton
            icon={ChevronUp}
            label={t.prevMatch}
            disabled={count === 0}
            onClick={session.prevMatch}
          />
          <IconButton
            icon={ChevronDown}
            label={t.nextMatch}
            disabled={count === 0}
            onClick={session.nextMatch}
          />
          <IconButton
            icon={List}
            label={t.allResults}
            disabled={count === 0}
            onClick={() => openSheet('results')}
          />
        </div>
      )}
    </div>
  );
}
