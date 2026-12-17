import { activeTabOf, setDoc, setView, useDocStore } from '../state/documentStore';

/** Goes to a page: the page box follows, and the scrolling view moves there (smoothly in continuous mode). */
export function jumpToPage(targetPage: number): void {
  const total = activeTabOf(useDocStore.getState())?.totalPages ?? 1;
  const clamped = Math.max(1, Math.min(total, Math.round(targetPage)));
  setDoc.currentPage(clamped);
  setView.pageInputText(String(clamped));
  setView.scrollToPageSignal({ page: clamped, seq: Date.now() + Math.random() });
}
