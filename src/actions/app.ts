import { say, setUi, showToast, useUiStore } from '../state/uiStore';

export function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  } else {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

/** Shows the browser's own "install this app" prompt (kept from the `beforeinstallprompt` event). */
export async function installApp(): Promise<void> {
  const prompt = useUiStore.getState().deferredInstallPrompt;
  if (!prompt) return;
  prompt.prompt();
  const choice = await prompt.userChoice;
  if (choice?.outcome === 'accepted') {
    setUi.deferredInstallPrompt(null);
    setUi.isInstallModalOpen(false);
    showToast(say('تم تثبيت التطبيق بنجاح!', 'App installed successfully!'));
  }
}
