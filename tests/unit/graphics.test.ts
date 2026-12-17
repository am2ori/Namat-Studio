import { beforeEach, describe, expect, it, vi } from 'vitest';
import { insertGraphic, undo } from '../../src/actions/annotations';
import { installApp } from '../../src/actions/app';
import {
  DEFAULT_METADATA,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  activeTabOf,
  resetDocStore,
  useDocStore,
} from '../../src/state/documentStore';
import { resetUiStore, setUi, useUiStore } from '../../src/state/uiStore';
import type { OpenPdfDocumentTab } from '../../src/types/pdf';

const tab = () => activeTabOf(useDocStore.getState())!;

describe('placing a signature, stamp or picture', () => {
  beforeEach(() => {
    resetDocStore();
    resetUiStore();
    setUi.lang('en');
    const t: OpenPdfDocumentTab = {
      id: 't1',
      fileName: 'a.pdf',
      pdfBytes: new Uint8Array([1]),
      currentPage: 3,
      totalPages: 5,
      annotations: [],
      formFields: [],
      undoStack: [],
      redoStack: [],
      watermark: { ...DEFAULT_WATERMARK },
      pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
      metadata: { ...DEFAULT_METADATA },
    };
    useDocStore.setState({ tabs: [t], activeId: 't1' });
  });

  it('puts a signature low on the page being read, centred, selected, and switches to the edit tab', () => {
    insertGraphic('signature', 'data:image/png;base64,AAA', 0.3, 0.11);
    const [a] = tab().annotations;
    expect(a).toMatchObject({ type: 'signature', pageNumber: 3, y: 0.72, width: 0.3, height: 0.11, imageDataUrl: 'data:image/png;base64,AAA' });
    expect(a.x).toBeCloseTo(0.35);
    expect(useDocStore.getState().selectedAnnotationId).toBe(a.id);
    expect(useUiStore.getState().activeTab).toBe('edit');
    expect(useUiStore.getState().activeTool).toBe('select');
    expect(useUiStore.getState().toastMessage).toBe('Added to page! Drag or resize as needed');
  });

  it('a picture goes higher up than a stamp or signature', () => {
    insertGraphic('image', 'data:x', 0.32, 0.2);
    expect(tab().annotations[0].y).toBe(0.4);
  });

  it('can be undone in one step', () => {
    insertGraphic('stamp', 'data:x');
    expect(tab().annotations).toHaveLength(1);
    undo();
    expect(tab().annotations).toHaveLength(0);
  });

  it('does nothing without an open document', () => {
    resetDocStore();
    insertGraphic('stamp', 'data:x');
    expect(useDocStore.getState().tabs).toEqual([]);
  });
});

describe('installing the app', () => {
  beforeEach(() => {
    resetUiStore();
    setUi.lang('en');
  });

  it('without a saved install prompt nothing happens', async () => {
    await installApp();
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it('accepted: the prompt is forgotten, the dialog closes and the user is told', async () => {
    const prompt = vi.fn();
    setUi.deferredInstallPrompt({ prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) } as never);
    setUi.isInstallModalOpen(true);
    await installApp();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().deferredInstallPrompt).toBeNull();
    expect(useUiStore.getState().isInstallModalOpen).toBe(false);
    expect(useUiStore.getState().toastMessage).toBe('App installed successfully!');
  });

  it('dismissed: the prompt and the dialog stay as they were', async () => {
    setUi.deferredInstallPrompt({ prompt: vi.fn(), userChoice: Promise.resolve({ outcome: 'dismissed' }) } as never);
    setUi.isInstallModalOpen(true);
    await installApp();
    expect(useUiStore.getState().deferredInstallPrompt).not.toBeNull();
    expect(useUiStore.getState().isInstallModalOpen).toBe(true);
  });
});
