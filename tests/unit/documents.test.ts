import { beforeEach, describe, expect, it, vi } from 'vitest';

// PDF.js, IndexedDB and the platform need a browser; what is tested here is how the actions drive the
// document and recent-files state around them.
const engine = vi.hoisted(() => ({
  loadPdfJsDocument: vi.fn(),
  extractAllFormFields: vi.fn(),
  renderPageThumbnail: vi.fn(),
  createBlankPdfDocumentBytes: vi.fn(),
  createSamplePdfBytes: vi.fn(),
}));
const recentDb = vi.hoisted(() => ({
  getRecentFileBytes: vi.fn(),
  requestPersistentStorage: vi.fn(),
  saveRecentFileRecord: vi.fn(),
  getAllRecentFiles: vi.fn(),
  removeRecentFileRecord: vi.fn(),
  clearAllRecentFiles: vi.fn(),
}));
const platform = vi.hoisted(() => ({ confirm: vi.fn(), openFiles: vi.fn() }));
const thumbs = vi.hoisted(() => ({ populateThumbnailsAndText: vi.fn(), discardThumbnails: vi.fn() }));

vi.mock('../../src/services/pdfEngine', () => engine);
vi.mock('../../src/services/recentFilesDb', () => recentDb);
vi.mock('../../src/services/fileFingerprint', () => ({ makeRecentFileId: async () => 'rid-generated' }));
vi.mock('../../src/platform', () => ({ getPlatform: () => platform }));
vi.mock('../../src/state/thumbnails', () => thumbs);
vi.mock('../../src/state/viewport', () => ({ computeFitScale: () => 1 }));

import {
  closeTab,
  openDocumentTab,
  openFilePicker,
  openFilesIntoTabs,
  openRecentFile,
  switchToTab,
} from '../../src/actions/documents';
import { hasUnsavedChanges } from '../../src/services/dirtyState';
import { activeTabOf, resetDocStore, setDoc, useDocStore } from '../../src/state/documentStore';
import { persistedRecentBytes, recentIdByTab, useRecentFiles } from '../../src/state/recentFiles';
import { resetUiStore, setUi, useUiStore } from '../../src/state/uiStore';
import type { PdfAnnotation, RecentPdfFileMeta } from '../../src/types/pdf';

const fakeDoc = (numPages = 3) => ({
  numPages,
  getPage: vi.fn(async () => ({ getViewport: () => ({ width: 600 }) })),
});
const bytes = (n: number) => new Uint8Array([n]);
const note = (id: string): PdfAnnotation => ({ id, type: 'rect', page: 1 }) as unknown as PdfAnnotation;
const tabs = () => useDocStore.getState().tabs;
const active = () => activeTabOf(useDocStore.getState())!;
const toast = () => useUiStore.getState().toastMessage;
const pdfFile = (name: string, type = 'application/pdf') =>
  ({ name, type, arrayBuffer: async () => new ArrayBuffer(2) }) as unknown as File;

describe('document actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    resetDocStore();
    resetUiStore();
    setUi.lang('en');
    recentIdByTab.clear();
    persistedRecentBytes.clear();
    useRecentFiles.setState({ files: [] });
    engine.loadPdfJsDocument.mockImplementation(async () => fakeDoc());
    engine.extractAllFormFields.mockResolvedValue([]);
    engine.renderPageThumbnail.mockResolvedValue('data:thumb');
    recentDb.getAllRecentFiles.mockResolvedValue([]);
    platform.confirm.mockResolvedValue(true);
  });

  describe('openDocumentTab', () => {
    it('opens the file as the active tab, clean, and remembers it in recent files', async () => {
      await openDocumentTab(bytes(1), 'a.pdf');
      expect(tabs()).toHaveLength(1);
      expect(active().fileName).toBe('a.pdf');
      expect(active().totalPages).toBe(3);
      expect(useDocStore.getState().pdfDoc).not.toBeNull();
      expect(hasUnsavedChanges(active())).toBe(false);
      expect(recentIdByTab.get(active().id)).toBe('rid-generated');
      expect(recentDb.saveRecentFileRecord).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'rid-generated', fileName: 'a.pdf', totalPages: 3, lastPage: 1 })
      );
      expect(persistedRecentBytes.get('rid-generated')).toBeInstanceOf(Uint8Array);
      expect(thumbs.populateThumbnailsAndText).toHaveBeenCalledTimes(1);
    });

    it('a second file becomes a second tab and the one on screen', async () => {
      await openDocumentTab(bytes(1), 'a.pdf');
      await openDocumentTab(bytes(2), 'b.pdf');
      expect(tabs().map((t) => t.fileName)).toEqual(['a.pdf', 'b.pdf']);
      expect(active().fileName).toBe('b.pdf');
    });

    it('work restored from recent files counts as unsaved, and the start page is kept', async () => {
      await openDocumentTab(bytes(1), 'a.pdf', {
        initialPage: 2,
        restoredAnnotations: [note('x')],
        recentId: 'rid-9',
      });
      expect(active().currentPage).toBe(2);
      expect(active().annotations).toHaveLength(1);
      expect(hasUnsavedChanges(active())).toBe(true);
      expect(recentIdByTab.get(active().id)).toBe('rid-9');
    });

    it('a start page past the end is clamped to the last page', async () => {
      await openDocumentTab(bytes(1), 'a.pdf', { initialPage: 99 });
      expect(active().currentPage).toBe(3);
    });

    it('announces fillable fields', async () => {
      engine.extractAllFormFields.mockResolvedValue([{ id: 'f1' }, { id: 'f2' }]);
      await openDocumentTab(bytes(1), 'form.pdf');
      expect(toast()).toContain('2 interactive');
      expect(active().formFields).toHaveLength(2);
    });

    it('a file that cannot be read opens nothing and says so', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      engine.loadPdfJsDocument.mockRejectedValue(new Error('bad pdf'));
      await openDocumentTab(bytes(1), 'broken.pdf');
      expect(tabs()).toHaveLength(0);
      expect(toast()).toContain('"broken.pdf"');
      expect(recentDb.saveRecentFileRecord).not.toHaveBeenCalled();
    });
  });

  describe('switchToTab', () => {
    beforeEach(async () => {
      await openDocumentTab(bytes(1), 'a.pdf');
      await openDocumentTab(bytes(2), 'b.pdf');
    });

    it('shows the other tab; asking for the one already shown does nothing', async () => {
      const [a, b] = tabs();
      expect(await switchToTab(b.id)).toBe(true);
      expect(engine.loadPdfJsDocument).toHaveBeenCalledTimes(2); // only the two opens
      expect(await switchToTab(a.id)).toBe(true);
      expect(useDocStore.getState().activeId).toBe(a.id);
    });

    it('an unknown tab, or a file that fails to load, changes nothing', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const [a, b] = tabs();
      expect(await switchToTab('nope')).toBe(false);
      engine.loadPdfJsDocument.mockRejectedValue(new Error('x'));
      expect(await switchToTab(a.id)).toBe(false);
      expect(useDocStore.getState().activeId).toBe(b.id);
      expect(tabs()).toHaveLength(2);
    });

    it('switching and removing a tab is ONE update, so the screen never shows a half state', async () => {
      const [a, b] = tabs();
      const seen: string[][] = [];
      const stop = useDocStore.subscribe((s) => seen.push([s.activeId, ...s.tabs.map((t) => t.id)]));
      await switchToTab(a.id, b.id);
      stop();
      expect(seen).toEqual([[a.id, a.id]]);
    });

    it('resumes at the page the tab was left on', async () => {
      vi.useFakeTimers();
      const [a, b] = tabs();
      setDoc.currentPage(2); // b is on screen
      await switchToTab(a.id);
      await switchToTab(b.id);
      vi.advanceTimersByTime(200);
      expect(useDocStore.getState().scrollToPageSignal?.page).toBe(2);
    });
  });

  describe('closeTab', () => {
    beforeEach(async () => {
      await openDocumentTab(bytes(1), 'a.pdf');
      await openDocumentTab(bytes(2), 'b.pdf');
    });

    it('closing a tab that is not on screen leaves the one on screen alone', async () => {
      const [a, b] = tabs();
      const loads = engine.loadPdfJsDocument.mock.calls.length;
      await closeTab(a.id);
      expect(tabs().map((t) => t.id)).toEqual([b.id]);
      expect(useDocStore.getState().activeId).toBe(b.id);
      expect(engine.loadPdfJsDocument.mock.calls.length).toBe(loads);
      expect(recentIdByTab.has(a.id)).toBe(false);
    });

    it('closing the tab on screen shows the last remaining one', async () => {
      const [a, b] = tabs();
      await closeTab(b.id);
      expect(tabs().map((t) => t.id)).toEqual([a.id]);
      expect(useDocStore.getState().activeId).toBe(a.id);
      expect(recentIdByTab.has(b.id)).toBe(false);
    });

    it('closing the last tab empties the screen', async () => {
      const [a, b] = tabs();
      await closeTab(a.id);
      await closeTab(b.id);
      expect(tabs()).toHaveLength(0);
      expect(useDocStore.getState().pdfDoc).toBeNull();
      expect(useDocStore.getState().activeId).toBe('');
      expect(thumbs.discardThumbnails).toHaveBeenCalledTimes(1);
    });

    it('unsaved work: asks first, and keeps the tab when the answer is no', async () => {
      const [, b] = tabs();
      setDoc.annotations([note('x')]);
      platform.confirm.mockResolvedValue(false);
      await closeTab(b.id);
      expect(platform.confirm).toHaveBeenCalledTimes(1);
      expect(platform.confirm.mock.calls[0][0]).toContain('b.pdf');
      expect(tabs()).toHaveLength(2);
    });

    it('unsaved work: closes after a yes', async () => {
      const [, b] = tabs();
      setDoc.annotations([note('x')]);
      await closeTab(b.id);
      expect(tabs()).toHaveLength(1);
    });

    it('a saved tab closes without asking', async () => {
      const [a] = tabs();
      await closeTab(a.id);
      expect(platform.confirm).not.toHaveBeenCalled();
    });
  });

  describe('openRecentFile', () => {
    const rec = (extra: Partial<RecentPdfFileMeta> = {}): RecentPdfFileMeta =>
      ({ id: 'rid-1', fileName: 'r.pdf', totalPages: 3, lastPage: 2, ...extra }) as RecentPdfFileMeta;

    it('opens the stored copy on the page it was left on', async () => {
      recentDb.getRecentFileBytes.mockResolvedValue(bytes(7));
      await openRecentFile(rec());
      expect(active().fileName).toBe('r.pdf');
      expect(active().currentPage).toBe(2);
      expect(recentIdByTab.get(active().id)).toBe('rid-1');
    });

    it('a file that is already open is shown, not opened twice', async () => {
      recentDb.getRecentFileBytes.mockResolvedValue(bytes(7));
      await openRecentFile(rec());
      await openDocumentTab(bytes(8), 'other.pdf');
      await openRecentFile(rec());
      expect(tabs()).toHaveLength(2);
      expect(active().fileName).toBe('r.pdf');
      expect(recentDb.getRecentFileBytes).toHaveBeenCalledTimes(1);
    });

    it('a stored copy that is gone is removed from the list, with a message', async () => {
      recentDb.getRecentFileBytes.mockResolvedValue(undefined);
      await openRecentFile(rec());
      expect(tabs()).toHaveLength(0);
      expect(recentDb.removeRecentFileRecord).toHaveBeenCalledWith('rid-1');
      expect(toast()).toContain('"r.pdf"');
    });
  });

  describe('opening files', () => {
    it('several PDFs open as several tabs; anything else is ignored', async () => {
      await openFilesIntoTabs([pdfFile('a.pdf'), pdfFile('notes.txt', 'text/plain'), pdfFile('B.PDF', '')]);
      expect(tabs().map((t) => t.fileName)).toEqual(['a.pdf', 'B.PDF']);
      expect(toast()).toContain('Opened 2 PDF files');
    });

    it('only non-PDF files: nothing opens and the user is told', async () => {
      await openFilesIntoTabs([pdfFile('notes.txt', 'text/plain')]);
      expect(tabs()).toHaveLength(0);
      expect(toast()).toContain('valid PDF');
    });

    it('the native file dialog opens its files; without one the page file chooser is used', async () => {
      const fallback = vi.fn();
      platform.openFiles.mockResolvedValue([{ bytes: bytes(1), name: 'n.pdf' }]);
      await openFilePicker(fallback);
      expect(tabs().map((t) => t.fileName)).toEqual(['n.pdf']);
      expect(fallback).not.toHaveBeenCalled();

      platform.openFiles.mockResolvedValue('unsupported');
      await openFilePicker(fallback);
      expect(fallback).toHaveBeenCalledTimes(1);
      expect(tabs()).toHaveLength(1);
    });
  });
});
