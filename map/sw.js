// Repeat visits and a dead spot of venue wifi. The shell is cached so the
// schedule still opens. The 3D files are cached after the first successful fetch.
// This worker lives at /map/sw.js and must never control the wedding site at /.
const VERSION = 'of-map-shell-v1';
const SCOPE_PREFIX = '/map/';
const SHELL = [
  '/map/',
  '/map/index.html',
  '/map/js/i18n.js',
  '/map/js/flags.js',
  '/map/js/clock.js',
  '/map/js/places.js',
  '/map/js/schedule.js',
  '/map/js/events.js',
  '/map/js/guide.js',
  '/map/js/guest-ui.js',
  '/map/js/boot.js',
  '/map/favicon.ico',
  '/map/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

function inMapScope(url) {
  return url.pathname === '/map' || url.pathname.startsWith(SCOPE_PREFIX);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Leave the wedding homepage, RSVP assets, and /api/* to the network.
  if (!inMapScope(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok && url.protocol.startsWith('http') && inMapScope(url)) cache.put(req, fresh.clone());
      return fresh;
    } catch {
      const cached = await cache.match(req) || await cache.match('/map/index.html');
      if (cached) return cached;
      throw new Error('offline');
    }
  })());
});
