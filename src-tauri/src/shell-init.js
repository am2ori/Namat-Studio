// Runs before any page script, in every page the native desktop shell opens (injected by lib.rs).
//
// The interface is embedded in the program file, so the desktop app must never have a service worker.
// Up to 2.2.2 it registered one, and that worker answered in place of the program file: after an update the
// window still showed the interface it had cached first, or, on a computer with a web server on port 80 (which the
// worker then reached at http://tauri.localhost), an empty page.
//
// A page served by such a worker is old code that cannot repair itself, so the repair lives here, in the
// shell: stop that page before it runs, remove the worker and its caches, and load the embedded interface.
// Documents, recent files and settings (IndexedDB, localStorage) are not touched.
(function () {
  'use strict';
  if (window.top !== window) return;
  var container = navigator.serviceWorker;
  if (!container) return; // macOS and Linux: not available on the app's own scheme

  // Old interface code still tries to register its worker; it already handles a refusal.
  try {
    window.ServiceWorkerContainer.prototype.register = function () {
      return Promise.reject(new DOMException('Not used in the desktop app', 'NotSupportedError'));
    };
  } catch (_) {
    // Nothing to block.
  }

  var ATTEMPTS_KEY = 'namat_shell_repairs';
  var MAX_ATTEMPTS = 2; // an old interface is better than a window that reloads for ever

  function attempts() {
    try {
      return Number(sessionStorage.getItem(ATTEMPTS_KEY)) || 0;
    } catch (_) {
      return MAX_ATTEMPTS;
    }
  }

  var repair = Boolean(container.controller) && attempts() < MAX_ATTEMPTS;
  if (repair) {
    sessionStorage.setItem(ATTEMPTS_KEY, String(attempts() + 1));
    // Before the old code can run: it would otherwise take the file the user double-clicked and lose it.
    window.stop();
  }

  function removeWorkers() {
    return container.getRegistrations().then(function (registrations) {
      return Promise.all(
        registrations.map(function (registration) {
          return registration.unregister();
        })
      );
    });
  }

  function removeCaches(removed) {
    // While a worker is still there it answers from these: without them the window would stay empty.
    if (!window.caches || removed.indexOf(false) !== -1) return undefined;
    return caches.keys().then(function (names) {
      return Promise.all(
        names.map(function (name) {
          return caches.delete(name);
        })
      );
    });
  }

  removeWorkers()
    .then(removeCaches)
    .catch(function () {
      // Tried again on the next start.
    })
    .then(function () {
      if (repair) window.location.reload();
    });
})();
