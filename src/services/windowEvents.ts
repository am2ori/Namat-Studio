import { say, setUi, showToast, useUiStore, type BeforeInstallPromptEvent } from '../state/uiStore';

/** The parts of `document` this module uses (so tests can hand it a stand-in). */
export interface DocumentLike extends EventTarget {
  fullscreenElement: Element | null;
  documentElement: { classList: { toggle(name: string, force?: boolean): boolean } };
}

/**
 * Connects the browser's own events to the screen state: fullscreen changes, going offline / online,
 * the "install this app" offer, and the dark class on <html>. Returns a function that disconnects them.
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

  return () => {
    doc.removeEventListener('fullscreenchange', onFullscreenChange);
    win.removeEventListener('beforeinstallprompt', onBeforeInstall);
    win.removeEventListener('online', onOnline);
    win.removeEventListener('offline', onOffline);
    stopDark();
  };
}
