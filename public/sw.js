// Cielo service worker. The server fills in the build id and the file list (see server.js);
// every build gets its own cache, so a new deploy never mixes old and new files.
const BUILD = '__BUILD__';
const PRECACHE = "__PRECACHE__";
const CACHE = `cielo-${BUILD}`;
const VERSIONED = `/v/${BUILD}/`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = Array.isArray(PRECACHE) ? PRECACHE : [];
    // 'reload' skips the HTTP cache so the precache is never filled with stale bytes.
    await cache.addAll(['/', ...urls].map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('cielo-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheKey, accept) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok && (!accept || (await accept(res.clone())))) await cache.put(cacheKey, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw' || url.pathname === '/sw.js') return;

  // The page: always try the network (new deploys), fall back to the cached shell offline.
  // Only keep HTML that belongs to this build, or an old worker would cache files it does not have.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, '/', async (res) => (await res.text()).includes(VERSIONED)));
    return;
  }
  // Satellite elements: fresh when possible, the last copy when offline.
  if (url.pathname === '/api/tle') {
    event.respondWith(networkFirst(request, '/api/tle'));
    return;
  }
  // Files of this build never change: cache first.
  if (url.pathname.startsWith(VERSIONED)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      const res = await fetch(request);
      if (res.ok) await cache.put(request, res.clone());
      return res;
    })());
    return;
  }
  // Anything else (manifest, favicon, old build ids): network first, cache as a fallback.
  event.respondWith(networkFirst(request, request));
});
