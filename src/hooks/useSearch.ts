import { useCallback, useEffect, useState } from 'react';
import type { SearchMatch } from '../types/pdf';
import { findSearchMatches } from '../services/pdfEngine';

export interface SearchDeps {
  /** page number -> its text (fills in progressively on long documents) */
  pagesTextMap: Map<number, string>;
  jumpToPage: (page: number) => void;
}

/** Search in the open document (Arabic / BiDi aware): every occurrence, active index, and next/prev navigation. */
export function useSearch({ pagesTextMap, jumpToPage }: SearchDeps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [activeMatchIndex, setActiveMatchIndex] = useState<number>(0);
  const [searchFocusRequest, setSearchFocusRequest] = useState<number>(0);

  const runSearch = useCallback(
    (q: string) => {
      setSearchQuery(q);
      const results = findSearchMatches(q, pagesTextMap);
      setSearchMatches(results);
      setActiveMatchIndex(0);
      if (results.length > 0) {
        jumpToPage(results[0].pageNumber);
      }
    },
    [pagesTextMap, jumpToPage]
  );

  // The text index fills in progressively on long documents: keep the visible matches in step with it
  // (without jumping the page again).
  useEffect(() => {
    const next = findSearchMatches(searchQuery, pagesTextMap);
    setSearchMatches(next);
    setActiveMatchIndex((prev) => (next.length === 0 ? 0 : Math.min(prev, next.length - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagesTextMap]);

  const selectMatch = useCallback(
    (index: number) => {
      if (searchMatches.length === 0) return;
      const wrapped = ((index % searchMatches.length) + searchMatches.length) % searchMatches.length;
      setActiveMatchIndex(wrapped);
      jumpToPage(searchMatches[wrapped].pageNumber);
    },
    [searchMatches, jumpToPage]
  );

  const nextMatch = useCallback(() => {
    selectMatch(activeMatchIndex + 1);
  }, [activeMatchIndex, selectMatch]);

  const prevMatch = useCallback(() => {
    selectMatch(activeMatchIndex - 1);
  }, [activeMatchIndex, selectMatch]);

  /** Clear the search (a different document was opened or switched to). */
  const resetSearch = useCallback(() => {
    setSearchQuery('');
    setSearchMatches([]);
    setActiveMatchIndex(0);
  }, []);

  /** Ask the search box to take the cursor (Ctrl+F). */
  const requestSearchFocus = useCallback(() => setSearchFocusRequest((n) => n + 1), []);

  const activeSearchMatch =
    searchMatches.length > 0 && activeMatchIndex < searchMatches.length
      ? searchMatches[activeMatchIndex]
      : null;

  return {
    searchQuery,
    searchMatches,
    activeMatchIndex,
    activeSearchMatch,
    searchFocusRequest,
    runSearch,
    selectMatch,
    nextMatch,
    prevMatch,
    resetSearch,
    requestSearchFocus,
  };
}
