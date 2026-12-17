import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startWindowEvents, type DocumentLike } from '../../src/services/windowEvents';
import { editSignature } from '../../src/services/dirtyState';
import {
  DEFAULT_METADATA,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  markActiveTabSaved,
  resetDocStore,
  setDoc,
  useDocStore,
} from '../../src/state/documentStore';
import { resetUiStore, setUi, useUiStore } from '../../src/state/uiStore';
import type { OpenPdfDocumentTab } from '../../src/types/pdf';

class FakeDocument extends EventTarget implements DocumentLike {
  fullscreenElement: Element | null = null;
  classes = new Set<string>();
  documentElement = {
    classList: {
      toggle: (name: string, force?: boolean) => {
        const on = force ?? !this.classes.has(name);
        if (on) this.classes.add(name);
        else this.classes.delete(name);
        return on;
      },
    },
  };
}

describe('window events', () => {
  let win: EventTarget;
  let doc: FakeDocument;
  let stop: () => void;

  beforeEach(() => {
    resetDocStore();
    resetUiStore();
    setUi.lang('en');
    win = new EventTarget();
    doc = new FakeDocument();
    stop = startWindowEvents(win, doc);
  });
  afterEach(() => stop());

  it('the page follows fullscreen on and off', () => {
    doc.fullscreenElement = {} as Element;
    doc.dispatchEvent(new Event('fullscreenchange'));
    expect(useUiStore.getState().isFullscreen).toBe(true);
    doc.fullscreenElement = null;
    doc.dispatchEvent(new Event('fullscreenchange'));
    expect(useUiStore.getState().isFullscreen).toBe(false);
  });

  it('going offline tells the user the app keeps working, and coming back clears it', () => {
    win.dispatchEvent(new Event('offline'));
    expect(useUiStore.getState().isOffline).toBe(true);
    expect(useUiStore.getState().toastMessage).toContain('Offline mode');
    win.dispatchEvent(new Event('online'));
    expect(useUiStore.getState().isOffline).toBe(false);
  });

  it('the offline message follows the language', () => {
    setUi.lang('ar');
    win.dispatchEvent(new Event('offline'));
    expect(useUiStore.getState().toastMessage).toContain('عدم الاتصال');
  });

  it("the browser's install offer is kept for our own button instead of showing at once", () => {
    const offer = new Event('beforeinstallprompt', { cancelable: true });
    win.dispatchEvent(offer);
    expect(offer.defaultPrevented).toBe(true);
    expect(useUiStore.getState().deferredInstallPrompt).toBe(offer);
  });

  it('the dark class on <html> follows dark mode, from the start and when it changes', () => {
    expect(doc.classes.has('dark')).toBe(false);
    setUi.darkMode(true);
    expect(doc.classes.has('dark')).toBe(true);
    setUi.darkMode(false);
    expect(doc.classes.has('dark')).toBe(false);

    stop();
    setUi.darkMode(true);
    const second = new FakeDocument();
    stop = startWindowEvents(new EventTarget(), second);
    expect(second.classes.has('dark')).toBe(true);
  });

  it('after stopping, nothing is listened to', () => {
    setUi.isOffline(false);
    stop();
    win.dispatchEvent(new Event('offline'));
    setUi.darkMode(true);
    expect(useUiStore.getState().isOffline).toBe(false);
    expect(doc.classes.has('dark')).toBe(false);
  });

  describe('leaving the page with unsaved work', () => {
    const openTab = (id = 't1') => {
      const tab: OpenPdfDocumentTab = {
        id,
        fileName: `${id}.pdf`,
        pdfBytes: new Uint8Array([1]),
        currentPage: 1,
        totalPages: 1,
        annotations: [],
        formFields: [],
        undoStack: [],
        redoStack: [],
        watermark: { ...DEFAULT_WATERMARK },
        pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
        metadata: { ...DEFAULT_METADATA },
      };
      tab.savedSignature = editSignature(tab);
      useDocStore.setState((s) => ({ tabs: [...s.tabs, tab], activeId: id }));
    };
    const leave = () => {
      const e = new Event('beforeunload', { cancelable: true });
      win.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const edit = () => setDoc.annotations([{ id: 'x' } as never]);

    it('a window with nothing unsaved closes without a question', () => {
      expect(leave()).toBe(false);
      openTab();
      expect(leave()).toBe(false);
    });

    it('asks once a tab has unsaved changes, and stops asking after it is saved', () => {
      openTab();
      edit();
      expect(leave()).toBe(true);
      markActiveTabSaved(editSignature(useDocStore.getState().tabs[0]));
      expect(leave()).toBe(false);
    });

    it('asks while any of several tabs has unsaved changes, and stops when that tab is closed', () => {
      openTab('a');
      edit();
      openTab('b');
      expect(leave()).toBe(true);
      useDocStore.setState((s) => ({ tabs: s.tabs.filter((t) => t.id !== 'a'), activeId: 'b' }));
      expect(leave()).toBe(false);
    });

    it('is already on when it starts with unsaved work, and off after stopping', () => {
      openTab();
      edit();
      stop();
      expect(leave()).toBe(false);
      stop = startWindowEvents(win, doc);
      expect(leave()).toBe(true);
    });
  });
});
