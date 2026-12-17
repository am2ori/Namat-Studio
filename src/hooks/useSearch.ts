import { useCallback, useEffect, useState } from 'react';
import type { SearchMatch } from '../types/pdf';
import { findSearchMatches } from '../services/pdfEngine';

export interface SearchDeps {
  /** page number -> its text (fills in progressively on long documents) */
  pagesTextMap: Map<number, string>;
  jumpToPage: (page: number) => void;
}

/** Search in the open document (Arabic / BiDi aware): the query, its matches and the "focus the box" signal. */
export function useSearch({ pagesTextMap, jumpToPage }: SearchDeps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [searchFocusRequest, setSearchFocusRequest] = useState<number>(0);

  const runSearch = useCallback(
    (q: string) => {
      setSearchQuery(q);
      const results = findSearchMatches(q, pagesTextMap);
      setSearchMatches(results);
      if (results.length > 0) {
        jumpToPage(results[0].pageNumber);
      }
    },
    [pagesTextMap, jumpToPage]
  );

  // The text index fills in progressively on long documents: keep the visible matches in step with it
  // (without jumping the page again).
  useEffect(() => {
    setSearchMatches(findSearchMatches(searchQuery, pagesTextMap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagesTextMap]);

  /** Clear the search (a different document was opened or switched to). */
  const resetSearch = useCallback(() => {
    setSearchQuery('');
    setSearchMatches([]);
  }, []);

  /** Ask the search box to take the cursor (Ctrl+F). */
  const requestSearchFocus = useCallback(() => setSearchFocusRequest((n) => n + 1), []);

  return { searchQuery, searchMatches, searchFocusRequest, runSearch, resetSearch, requestSearchFocus };
}
