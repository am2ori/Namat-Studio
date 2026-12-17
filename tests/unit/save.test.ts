import { beforeEach, describe, expect, it, vi } from 'vitest';

// The real PDF engine and platform need a browser; what is tested here is what the save actions do
// with the document state around them.
const platform = vi.hoisted(() => ({
  saveOverwrite: vi.fn(),
  saveAs: vi.fn(),
  download: vi.fn(),
  print: vi.fn(),
}));
const engine = vi.hoisted(() => {
  class InvalidPdfOutputError extends Error {}
  return {
    InvalidPdfOutputError,
    exportFlattenedPdfBytes: vi.fn(),
    verifyPdfOutput: vi.fn(),
    renderPageThumbnail: vi.fn(),
  };
});
vi.mock('../../src/platform', () => ({ getPlatform: () => platform }));
vi.mock('../../src/services/pdfEngine', () => engine);

import { printPdf, saveAsNewFile, saveErrorMessage, saveModifiedCopy, saveOverwriteOriginal } from '../../src/actions/save';
import { editSignature, hasUnsavedChanges } from '../../src/services/dirtyState';
import {
  DEFAULT_METADATA,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  activeTabOf,
  resetDocStore,
  setDoc,
  useDocStore,
} from '../../src/state/documentStore';
import { resetUiStore, setUi, useUiStore } from '../../src/state/uiStore';
import type { OpenPdfDocumentTab, PdfAnnotation } from '../../src/types/pdf';

const ORIGINAL = new Uint8Array([1, 2, 3]);
const OUTPUT = new Uint8Array([9, 9, 9]);

function openOneTab(): OpenPdfDocumentTab {
  const tab: OpenPdfDocumentTab = {
    id: 't1',
    fileName: 'report.pdf',
    pdfBytes: ORIGINAL,
    currentPage: 1,
    totalPages: 2,
    annotations: [],
    formFields: [],
    undoStack: [],
    redoStack: [],
    watermark: { ...DEFAULT_WATERMARK },
    pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
    metadata: { ...DEFAULT_METADATA },
  };
  tab.savedSignature = editSignature(tab);
  useDocStore.setState({ tabs: [tab], activeId: 't1' });
  return tab;
}

const note = (id: string): PdfAnnotation => ({ id, type: 'rect', page: 1 }) as unknown as PdfAnnotation;
const tab = () => activeTabOf(useDocStore.getState())!;

describe('save actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDocStore();
    resetUiStore();
    setUi.lang('en');
    engine.exportFlattenedPdfBytes.mockResolvedValue(OUTPUT);
    engine.verifyPdfOutput.mockResolvedValue(undefined);
    platform.saveOverwrite.mockResolvedValue({ status: 'saved', how: 'overwrite' });
    platform.saveAs.mockResolvedValue({ status: 'saved', how: 'picker', name: 'copy.pdf' });
  });

  it('builds the file from the original bytes plus the current edits', async () => {
    openOneTab();
    setDoc.annotations([note('a')]);
    await saveOverwriteOriginal();
    const [bytes, annotations] = engine.exportFlattenedPdfBytes.mock.calls[0];
    expect(bytes).toBe(ORIGINAL);
    expect(annotations).toHaveLength(1);
    expect(platform.saveOverwrite).toHaveBeenCalledWith(OUTPUT, expect.anything(), 'report.pdf');
  });

  it('after a save the edits and the original bytes are still there, and the tab counts as saved', async () => {
    openOneTab();
    setDoc.annotations([note('a')]);
    expect(hasUnsavedChanges(tab())).toBe(true);

    await saveOverwriteOriginal();

    expect(tab().annotations).toHaveLength(1);
    expect(tab().pdfBytes).toBe(ORIGINAL);
    expect(hasUnsavedChanges(tab())).toBe(false);
    // and a later edit is unsaved again
    setDoc.annotations([note('a'), note('b')]);
    expect(hasUnsavedChanges(tab())).toBe(true);
  });

  it('a save that is cancelled leaves the tab unsaved and the button free again', async () => {
    openOneTab();
    setDoc.annotations([note('a')]);
    platform.saveOverwrite.mockResolvedValue({ status: 'cancelled' });
    await saveOverwriteOriginal();
    expect(hasUnsavedChanges(tab())).toBe(true);
    expect(useUiStore.getState().isExporting).toBe(false);
  });

  it('never writes anything when the built file does not verify', async () => {
    openOneTab();
    setDoc.annotations([note('a')]);
    engine.verifyPdfOutput.mockRejectedValue(new engine.InvalidPdfOutputError('bad'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await saveOverwriteOriginal();
    await saveAsNewFile();
    await saveModifiedCopy();

    expect(platform.saveOverwrite).not.toHaveBeenCalled();
    expect(platform.saveAs).not.toHaveBeenCalled();
    expect(platform.download).not.toHaveBeenCalled();
    expect(hasUnsavedChanges(tab())).toBe(true);
    expect(useUiStore.getState().isExporting).toBe(false);
    expect(useUiStore.getState().toastMessage).toContain('Nothing was saved');
  });

  it('Save As takes the new name and marks the tab saved', async () => {
    openOneTab();
    setDoc.annotations([note('a')]);
    await saveAsNewFile();
    expect(tab().fileName).toBe('copy.pdf');
    expect(hasUnsavedChanges(tab())).toBe(false);
  });

  it('a modified copy is downloaded with a suffix and does not change what counts as saved', async () => {
    openOneTab();
    setDoc.annotations([note('a')]);
    await saveModifiedCopy();
    expect(platform.download).toHaveBeenCalledWith(OUTPUT, 'report-modified.pdf');
    expect(hasUnsavedChanges(tab())).toBe(true);
  });

  it('printing builds the file but skips verification and saving', async () => {
    openOneTab();
    await printPdf();
    expect(platform.print).toHaveBeenCalledWith(OUTPUT);
    expect(engine.verifyPdfOutput).not.toHaveBeenCalled();
    expect(useUiStore.getState().isExporting).toBe(false);
  });

  it('does nothing when no document is open', async () => {
    await saveOverwriteOriginal();
    await saveAsNewFile();
    await saveModifiedCopy();
    await printPdf();
    expect(engine.exportFlattenedPdfBytes).not.toHaveBeenCalled();
  });

  it('error message: an invalid output is explained, anything else uses the fallback', () => {
    expect(saveErrorMessage(new engine.InvalidPdfOutputError('x'), 'ar', 'en')).toContain('Nothing was saved');
    expect(saveErrorMessage(new Error('x'), 'ar', 'fallback')).toBe('fallback');
  });
});
