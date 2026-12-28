// Job Fighter BD service worker — minimal app-shell cache for PWA install.
// IMPORTANT: API/auth/data requests are NEVER cached. /api/* always goes
// straight to the network so sign-in, payments, exams and results stay fresh.
const CACHE = 'job-fighter-bd-v3';
const SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/logo.js',
  '/manifest.webmanifest?v=3',
  '/icons/icon-144.png?v=2',
  '/icons/icon-192.png?v=2',
  '/icons/icon-384.png?v=2',
  '/icons/icon-512.png?v=2',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.allSettled(SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return; // never intercept POST etc.
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // fonts etc.: straight to network
  if (url.pathname.startsWith('/api/')) return; // API: network only, never cached

  // Page navigations: network-first (fresh app), fall back to cached shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html').then(r => r || caches.match('/')))
    );
    return;
  }

  // Static assets only: cache-first, refreshed in the background
  // (stale-while-revalidate) so updates still arrive on the next visit.
  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
