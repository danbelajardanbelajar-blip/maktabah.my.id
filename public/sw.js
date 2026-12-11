// al Maktabah as Sunniyyah — offline shell. The app page is fetched from the network first (so a new
// release is used at once) and taken from the cache only without a connection; built assets and fonts
// are cached as they load. Book pages are NOT cached here: the reader keeps them in IndexedDB.
const SHELL = 'maktabah-shell-v1', ASSETS = 'maktabah-assets-v1', MAX_ASSETS = 150;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.add('/')).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== SHELL && key !== ASSETS) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(key);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !fonts) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && url.pathname === '/') (await caches.open(SHELL)).put('/', response.clone());
        return response;
      } catch {
        return (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }
  if (fonts || url.pathname.startsWith('/assets/') || /\.(?:png|svg|ico|woff2?|ttf)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok || response.type === 'opaque') {
        const cache = await caches.open(ASSETS);
        await cache.put(request, response.clone());
        void trim(cache);
      }
      return response;
    })());
  }
});
