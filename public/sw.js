// Namat Studio (ستوديو نمط) — Service Worker (offline support for the installable PWA)
// The version, the build id and the precache list below are injected at build time by vite.config.ts.
const APP_VERSION = '__APP_VERSION__';
const BUILD_ID = '__BUILD_ID__';
const CACHE_PREFIX = 'namat-studio-';
const LEGACY_CACHE_PREFIX = 'uts-pdf-studio-';
const CACHE_NAME = CACHE_PREFIX + BUILD_ID;
const PRECACHE_LIST = '__PRECACHE_LIST__';

// A new version is installed in the background but does NOT take over by itself: an open page keeps
// running the version it was loaded with (whose lazily loaded chunks have different names), and the
// page decides when to switch (it asks us with SKIP_WAITING once the user agreed and saved their work).
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const list = Array.isArray(PRECACHE_LIST) ? PRECACHE_LIST : ['/', '/index.html'];
      // All or nothing: a half-filled cache would break the app offline, so if anything fails the install
      // fails, the current version keeps running, and the browser retries later.
      return Promise.all(['/', ...list].map((url) => cache.add(new Request(url, { cache: 'reload' }))));
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Keeps this build's cache and the one before it. Pages of the previous version that are still open
// (another tab, a window nobody reloaded) can then still find their lazily loaded chunks.
function cachesToDelete(keys) {
  const legacy = keys.filter((k) => k.startsWith(LEGACY_CACHE_PREFIX));
  const builds = keys
    .filter((k) => k.startsWith(CACHE_PREFIX))
    .map((k) => ({ key: k, id: Number(k.slice(CACHE_PREFIX.length)) }));
  const keep = new Set(
    builds
      .filter((b) => Number.isFinite(b.id))
      .sort((x, y) => y.id - x.id)
      .slice(0, 2)
      .map((b) => b.key)
  );
  keep.add(CACHE_NAME);
  return [...legacy, ...builds.map((b) => b.key).filter((k) => !keep.has(k))];
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(cachesToDelete(keys).map((k) => caches.delete(k))))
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
