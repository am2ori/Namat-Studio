// UTS PDF Studio — Service Worker (offline support for the installable PWA)
// __APP_VERSION__ and the precache list are injected at build time by vite.config.ts
const APP_VERSION = '__APP_VERSION__';
const CACHE_NAME = 'uts-pdf-studio-v' + APP_VERSION;
const PRECACHE_LIST = '__PRECACHE_LIST__';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const list = Array.isArray(PRECACHE_LIST) ? PRECACHE_LIST : ['/', '/index.html'];
      // Add one by one so a single failing asset never breaks the whole install
      await Promise.all(
        ['/', ...list].map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache desktop-host API calls or cross-origin requests (Google Fonts handled by browser cache)
  if (url.pathname.startsWith('/api/') || url.origin !== self.location.origin) return;

  // Page navigations & version.json: network-first (always get the newest version), fallback to cache offline
  if (req.mode === 'navigate' || url.pathname === '/version.json') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req.mode === 'navigate' ? '/' : req, copy));
          return res;
        })
        .catch(() => caches.match(req.mode === 'navigate' ? '/' : req).then((r) => r || caches.match('/index.html')))
    );
    return;
  }

  // Hashed static assets: cache-first (they never change for a given version)
  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
