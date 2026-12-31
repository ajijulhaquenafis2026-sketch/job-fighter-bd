// Job Fighter BD service worker — minimal app-shell cache for PWA install.
// IMPORTANT: API/auth/data requests are NEVER cached. /api/* always goes
// straight to the network so sign-in, payments, exams and results stay fresh.
// Code files (html/js/css) are network-first so a deploy can never mix a new
// page with a stale cached app.js (that mismatch can break sign-in); the
// cache is only an offline fallback. Icons/manifest stay cache-first.
const CACHE = 'job-fighter-bd-v21';
const SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js?v=20',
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

  const isCode = request.mode === 'navigate' || /\.(?:html|js|css)$/.test(url.pathname);
  if (isCode) {
    // Network-first (fresh app), fall back to cached shell only when offline.
    event.respondWith(
      fetch(request).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return res;
      }).catch(() => caches.match(request).then(r => r || caches.match('/index.html')).then(r => r || caches.match('/')))
    );
    return;
  }

  // Icons/manifest: cache-first, refreshed in the background.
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

// ---------- Web Push: notification reaches the phone with app closed ----------
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = data.title || 'Job Fighter BD';
  const options = {
    body: data.body || 'নতুন খবর আছে — অ্যাপ খুলে দেখো।',
    icon: '/icons/icon-192.png?v=2',
    badge: '/icons/icon-144.png?v=2',
    tag: data.tag || 'job-fighter-bd',
    renotify: true,
    data: { url: data.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ('focus' in client) { client.navigate(url).catch(() => {}); return client.focus(); }
      }
      return clients.openWindow(url);
    })
  );
});
// Browser rotated the subscription: re-subscribe with the same VAPID key
// and re-register so notifications keep arriving without student action.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try {
      const r = await fetch('/api/push/public-key');
      const { publicKey } = await r.json();
      const pad = '='.repeat((4 - publicKey.length % 4) % 4);
      const raw = atob((publicKey + pad).replace(/-/g, '+').replace(/_/g, '/'));
      const key = Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
      const sub = await self.registration.pushManager.subscribe(
        { userVisibleOnly: true, applicationServerKey: key });
      await fetch('/api/push/subscribe', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() }) });
    } catch {}
  })());
});
