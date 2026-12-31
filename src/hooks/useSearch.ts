import { useCallback, useEffect, useMemo, useState } from 'react';
import { findSearchMatches } from '../services/pdfEngine';

export interface SearchDeps {
  /** page number -> its text (fills in progressively on long documents) */
  pagesTextMap: Map<number, string>;
  jumpToPage: (page: number) => void;
}

/** Search in the open document (Arabic / BiDi aware): every occurrence, active index, and next/prev navigation. */
export function useSearch({ pagesTextMap, jumpToPage }: SearchDeps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [storedIndex, setActiveMatchIndex] = useState<number>(0);
  const [searchFocusRequest, setSearchFocusRequest] = useState<number>(0);
  /** Counts what the user typed: only that moves the page to the first match. */
  const [typed, setTyped] = useState<number>(0);

  // The matches follow from the query and the text read so far, which fills in progressively on long documents. They
  // are not a state of their own: an effect that set them could run with a query that was already replaced.
  const searchMatches = useMemo(
    () => findSearchMatches(searchQuery, pagesTextMap),
    [searchQuery, pagesTextMap]
  );
  const activeMatchIndex = Math.max(0, Math.min(storedIndex, searchMatches.length - 1));

  const runSearch = useCallback((q: string) => {
    setSearchQuery(q);
    setActiveMatchIndex(0);
    setTyped((n) => n + 1);
  }, []);

  useEffect(() => {
    if (typed > 0 && searchMatches.length > 0) jumpToPage(searchMatches[0].pageNumber);
    // Not when more of the text arrives: the page stays where the user is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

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
    setActiveMatchIndex(0);
  }, []);

  /** Ask the search box to take the cursor (Ctrl+F). */
  const requestSearchFocus = useCallback(() => setSearchFocusRequest((n) => n + 1), []);

  const activeSearchMatch = searchMatches[activeMatchIndex] ?? null;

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
