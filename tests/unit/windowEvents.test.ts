import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startWindowEvents, type DocumentLike } from '../../src/services/windowEvents';
import { resetUiStore, setUi, useUiStore } from '../../src/state/uiStore';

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
});
