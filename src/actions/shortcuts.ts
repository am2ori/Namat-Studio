import { activeTabOf, setView, useDocStore } from '../state/documentStore';
import { setUi, useUiStore } from '../state/uiStore';
import { toggleFullscreen } from './app';
import { deleteAnnotation, redo, undo } from './annotations';
import { jumpToPage } from './navigation';
import { saveAsNewFile, saveOverwriteOriginal } from './save';

const isMod = (e: { ctrlKey: boolean; metaKey: boolean }) => e.ctrlKey || e.metaKey;

/**
 * Keyboard shortcuts. `openFiles` shows the file chooser (it is the page that owns the fallback
 * <input>, so the caller passes it in).
 */
export function handleKeyDown(e: KeyboardEvent, openFiles: () => void): void {
  if (useUiStore.getState().isPresentationOpen) return;
  const { pdfDoc, selectedAnnotationId } = useDocStore.getState();
  const tab = activeTabOf(useDocStore.getState());
  const key = e.key.toLowerCase();

  if (e.key === 'F5') {
    if (pdfDoc) {
      e.preventDefault();
      if (e.shiftKey) jumpToPage(1);
      setUi.isPresentationOpen(true);
    }
    return;
  }

  if (e.key === 'F11') {
    e.preventDefault();
    toggleFullscreen();
    return;
  }

  if (isMod(e) && key === 's') {
    e.preventDefault();
    if (!pdfDoc) return;
    if (e.shiftKey) void saveAsNewFile();
    else void saveOverwriteOriginal();
    return;
  }

  if (isMod(e) && key === 'o') {
    e.preventDefault();
    openFiles();
    return;
  }

  // typing in a field: the rest are not shortcuts
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const currentPage = tab?.currentPage ?? 1;
  const totalPages = tab?.totalPages ?? 1;

  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
    e.preventDefault();
    deleteAnnotation(selectedAnnotationId);
  } else if (isMod(e) && key === 'z') {
    e.preventDefault();
    undo();
  } else if (isMod(e) && key === 'y') {
    e.preventDefault();
    redo();
  } else if (e.key === 'PageDown' || (e.key === 'ArrowLeft' && !selectedAnnotationId)) {
    if (pdfDoc && currentPage < totalPages) {
      e.preventDefault();
      jumpToPage(currentPage + 1);
    }
  } else if (e.key === 'PageUp' || (e.key === 'ArrowRight' && !selectedAnnotationId)) {
    if (pdfDoc && currentPage > 1) {
      e.preventDefault();
      jumpToPage(currentPage - 1);
    }
  } else if (e.key === 'Home' && pdfDoc) {
    e.preventDefault();
    jumpToPage(1);
  } else if (e.key === 'End' && pdfDoc) {
    e.preventDefault();
    jumpToPage(totalPages);
  }
}

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.6;

/** Ctrl / Cmd + wheel zooms the page instead of the whole browser. */
export function handleWheel(e: WheelEvent): void {
  if (!isMod(e)) return;
  e.preventDefault();
  setView.isAutoFit(false);
  const delta = e.deltaY < 0 ? 0.1 : -0.1;
  setView.scale((s) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, +(s + delta).toFixed(2))));
}
