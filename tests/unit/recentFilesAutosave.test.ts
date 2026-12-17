import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  saveRecentFileRecord: vi.fn(async () => {}),
  updateRecentFileMeta: vi.fn(async () => {}),
  getAllRecentFiles: vi.fn(async () => []),
  removeRecentFileRecord: vi.fn(),
  clearAllRecentFiles: vi.fn(),
}));
vi.mock('../../src/services/recentFilesDb', () => db);

import {
  AUTOSAVE_DELAY_MS,
  saveActiveRecentFile,
  startRecentFilesAutosave,
} from '../../src/state/recentFilesAutosave';
import {
  DEFAULT_METADATA,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  resetDocStore,
  setDoc,
  setView,
  useDocStore,
} from '../../src/state/documentStore';
import { persistedRecentBytes, recentIdByTab } from '../../src/state/recentFiles';
import type { OpenPdfDocumentTab, PdfAnnotation } from '../../src/types/pdf';

const BYTES = new Uint8Array([1, 2, 3]);
const note = (id: string) => ({ id, type: 'rect', pageNumber: 1 }) as unknown as PdfAnnotation;

function openTab(extra: Partial<OpenPdfDocumentTab> = {}) {
  const tab: OpenPdfDocumentTab = {
    id: 't1',
    fileName: 'a.pdf',
    pdfBytes: BYTES,
    currentPage: 1,
    totalPages: 5,
    annotations: [],
    formFields: [],
    undoStack: [],
    redoStack: [],
    watermark: { ...DEFAULT_WATERMARK },
    pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
    metadata: { ...DEFAULT_METADATA },
    ...extra,
  };
  useDocStore.setState({ tabs: [tab], activeId: 't1' });
}

const quiet = () => vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

describe('recent files autosave', () => {
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetDocStore();
    recentIdByTab.clear();
    persistedRecentBytes.clear();
    stop = startRecentFilesAutosave();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('after a quiet moment writes only the small record when the PDF itself is already stored', async () => {
    openTab();
    recentIdByTab.set('t1', 'rid-1');
    persistedRecentBytes.set('rid-1', BYTES);
    setDoc.currentPage(4);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(db.updateRecentFileMeta).not.toHaveBeenCalled();
    quiet();
    await vi.waitFor(() => expect(db.updateRecentFileMeta).toHaveBeenCalledTimes(1));
    expect(db.updateRecentFileMeta).toHaveBeenCalledWith('rid-1', expect.objectContaining({ lastPage: 4, fileName: 'a.pdf' }));
    expect(db.saveRecentFileRecord).not.toHaveBeenCalled();
  });

  it('turning pages quickly writes once, with the last page', async () => {
    openTab();
    recentIdByTab.set('t1', 'rid-1');
    persistedRecentBytes.set('rid-1', BYTES);
    for (const p of [2, 3, 4, 5]) {
      setDoc.currentPage(p);
      vi.advanceTimersByTime(300);
    }
    quiet();
    await vi.waitFor(() => expect(db.updateRecentFileMeta).toHaveBeenCalledTimes(1));
    expect(db.updateRecentFileMeta).toHaveBeenCalledWith('rid-1', expect.objectContaining({ lastPage: 5 }));
  });

  it('a PDF that is not stored yet (or changed, e.g. a page was deleted) is written whole, once', async () => {
    openTab();
    recentIdByTab.set('t1', 'rid-1');
    setDoc.currentPage(2);
    quiet();
    await vi.waitFor(() => expect(db.saveRecentFileRecord).toHaveBeenCalledTimes(1));
    expect(db.saveRecentFileRecord).toHaveBeenCalledWith(expect.objectContaining({ id: 'rid-1', pdfBytes: BYTES }));
    expect(persistedRecentBytes.get('rid-1')).toBe(BYTES);

    setDoc.currentPage(3);
    quiet();
    await vi.waitFor(() => expect(db.updateRecentFileMeta).toHaveBeenCalledTimes(1));
    expect(db.saveRecentFileRecord).toHaveBeenCalledTimes(1);
  });

  it('keeps the edits in the entry', async () => {
    openTab();
    recentIdByTab.set('t1', 'rid-1');
    persistedRecentBytes.set('rid-1', BYTES);
    setDoc.annotations([note('x')]);
    quiet();
    await vi.waitFor(() => expect(db.updateRecentFileMeta).toHaveBeenCalled());
    const [, meta] = db.updateRecentFileMeta.mock.calls[0] as unknown as [string, { annotations: unknown[] }];
    expect(meta.annotations).toHaveLength(1);
  });

  it('the first page picture arriving also updates the entry', async () => {
    openTab();
    recentIdByTab.set('t1', 'rid-1');
    persistedRecentBytes.set('rid-1', BYTES);
    setView.thumbnails(['data:thumb', '', '']);
    quiet();
    await vi.waitFor(() => expect(db.updateRecentFileMeta).toHaveBeenCalled());
    expect(db.updateRecentFileMeta).toHaveBeenCalledWith('rid-1', expect.objectContaining({ thumbnailDataUrl: 'data:thumb' }));
  });

  it('zoom, search and selection are not part of the entry: they write nothing', async () => {
    openTab();
    recentIdByTab.set('t1', 'rid-1');
    persistedRecentBytes.set('rid-1', BYTES);
    quiet(); // opening the document is itself written once
    await vi.waitFor(() => expect(db.updateRecentFileMeta).toHaveBeenCalledTimes(1));
    vi.clearAllMocks();
    setView.scale(1.4);
    setView.searchQuery('abc');
    setView.selectedAnnotationId('x');
    quiet();
    expect(db.updateRecentFileMeta).not.toHaveBeenCalled();
    expect(db.saveRecentFileRecord).not.toHaveBeenCalled();
  });

  it('closing the document cancels a write that was waiting', () => {
    openTab();
    setDoc.currentPage(3);
    vi.advanceTimersByTime(500);
    resetDocStore();
    quiet();
    expect(db.saveRecentFileRecord).not.toHaveBeenCalled();
    expect(db.updateRecentFileMeta).not.toHaveBeenCalled();
  });

  it('stopping it cancels a write that was waiting', () => {
    openTab();
    setDoc.currentPage(3);
    stop();
    quiet();
    expect(db.saveRecentFileRecord).not.toHaveBeenCalled();
  });

  it('the entry key: the one given at open, else the path on disk, else the name', async () => {
    openTab({ desktopFilePath: 'C:\\docs\\a.pdf' });
    await saveActiveRecentFile();
    expect(db.saveRecentFileRecord).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'C:\\docs\\a.pdf' }));
    openTab();
    await saveActiveRecentFile();
    expect(db.saveRecentFileRecord).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'file_a.pdf' }));
    recentIdByTab.set('t1', 'rid-7');
    await saveActiveRecentFile();
    expect(db.saveRecentFileRecord).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'rid-7' }));
  });

  it('with nothing open there is nothing to write', async () => {
    await saveActiveRecentFile();
    expect(db.saveRecentFileRecord).not.toHaveBeenCalled();
    expect(db.updateRecentFileMeta).not.toHaveBeenCalled();
  });
});
