import { findSearchMatches } from '../services/pdfEngine';
import { setView, useDocStore } from '../state/documentStore';
import { jumpToPage } from './navigation';

/** Searches the open document (Arabic-aware) and goes to the first match. */
export function runSearch(query: string): void {
  setView.searchQuery(query);
  const results = findSearchMatches(query, useDocStore.getState().pagesTextMap);
  setView.searchMatches(results);
  if (results.length > 0) jumpToPage(results[0].pageNumber);
}

/**
 * The text index fills in page by page on long documents: keeps the visible matches in step with it
 * (without jumping the page again).
 */
export function refreshSearchMatches(): void {
  const { searchQuery, pagesTextMap } = useDocStore.getState();
  setView.searchMatches(findSearchMatches(searchQuery, pagesTextMap));
}
