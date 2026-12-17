import { useDocStore } from '../state/documentStore';
import { say, setUi, showToast, useUiStore, type BeforeInstallPromptEvent } from '../state/uiStore';
import { unsavedTabIds } from './dirtyState';

/** The parts of `document` this module uses (so tests can hand it a stand-in). */
export interface DocumentLike extends EventTarget {
  fullscreenElement: Element | null;
  documentElement: { classList: { toggle(name: string, force?: boolean): boolean } };
}

/**
 * Connects the browser's own events to the screen state: fullscreen changes, going offline / online,
 * the "install this app" offer, the dark class on <html>, and the "leave this page?" question while a
 * document holds unsaved changes. Returns a function that disconnects them.
 */
export function startWindowEvents(win: EventTarget = window, doc: DocumentLike = document): () => void {
  const onFullscreenChange = () => setUi.isFullscreen(Boolean(doc.fullscreenElement));
  const onBeforeInstall = (e: Event) => {
    e.preventDefault(); // keep the offer for our own "Install" button
    setUi.deferredInstallPrompt(e as BeforeInstallPromptEvent);
  };
  const onOnline = () => setUi.isOffline(false);
  const onOffline = () => {
    setUi.isOffline(true);
    showToast(
      say(
        'أنت الآن في وضع عدم الاتصال — البرنامج يعمل بكامل مميزاته بدون إنترنت ✓',
        'Offline mode active — all features work without internet ✓'
      )
    );
  };

  doc.addEventListener('fullscreenchange', onFullscreenChange);
  win.addEventListener('beforeinstallprompt', onBeforeInstall);
  win.addEventListener('online', onOnline);
  win.addEventListener('offline', onOffline);

  const applyDark = (dark: boolean) => doc.documentElement.classList.toggle('dark', dark);
  applyDark(useUiStore.getState().darkMode);
  const stopDark = useUiStore.subscribe((state, previous) => {
    if (state.darkMode !== previous.darkMode) applyDark(state.darkMode);
  });

  // While any tab holds unsaved work, closing or reloading the window asks first.
  const warn = (e: Event) => {
    e.preventDefault();
    (e as BeforeUnloadEvent).returnValue = '';
  };
  let guarding = false;
  const syncGuard = (tabs: Parameters<typeof unsavedTabIds>[0]) => {
    const wanted = unsavedTabIds(tabs).size > 0;
    if (wanted && !guarding) win.addEventListener('beforeunload', warn);
    else if (!wanted && guarding) win.removeEventListener('beforeunload', warn);
    guarding = wanted;
  };
  syncGuard(useDocStore.getState().tabs);
  const stopGuard = useDocStore.subscribe((state, previous) => {
    if (state.tabs !== previous.tabs) syncGuard(state.tabs);
  });

  return () => {
    stopGuard();
    win.removeEventListener('beforeunload', warn);
    doc.removeEventListener('fullscreenchange', onFullscreenChange);
    win.removeEventListener('beforeinstallprompt', onBeforeInstall);
    win.removeEventListener('online', onOnline);
    win.removeEventListener('offline', onOffline);
    stopDark();
  };
}
