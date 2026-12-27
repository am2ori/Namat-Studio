import { useSyncExternalStore } from 'react';
import { isTauriRuntime } from '../platform/tauri';

/**
 * Service-worker registration and the "new version available" flow.
 *
 * A new worker installs in the background and waits. It takes over only when the page asks it to
 * (after the user agreed and has nothing unsaved), and only this page reloads then, so no tab is
 * ever switched to new code underneath unsaved work.
 */

let waitingWorker: ServiceWorker | null = null;
let applying = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function markReady(worker: ServiceWorker) {
  waitingWorker = worker;
  emit();
}

function watch(reg: ServiceWorkerRegistration) {
  const hasController = () => !!navigator.serviceWorker.controller;
  // On the very first visit there is no controller yet: that install is not an "update".
  if (reg.waiting && hasController()) markReady(reg.waiting);

  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && hasController()) markReady(installing);
    });
  });

  const check = () => void reg.update().catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  window.setInterval(check, 60 * 60 * 1000);
}

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  // The native desktop app carries its interface inside the program file. A worker there would keep showing the
  // interface it cached first, even after the program was updated (`src-tauri/src/shell-init.js` cleans up old ones).
  if (isTauriRuntime()) return;
  window.addEventListener('load', () => {
    // On 127.0.0.1 (the Windows desktop host) files are served from disk, so a worker would only add
    // stale caches: remove any left over from earlier versions.
    if (window.location.hostname === '127.0.0.1') {
      navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
      return;
    }

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applying) window.location.reload();
    });
    navigator.serviceWorker
      .register('/sw.js')
      .then(watch)
      .catch(() => {});
  });
}

/** Switches this page to the waiting version; the page reloads by itself once it has taken over. */
export function applyServiceWorkerUpdate(): void {
  if (!waitingWorker) return;
  applying = true;
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useServiceWorkerUpdateReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => waitingWorker !== null,
    () => false
  );
}
