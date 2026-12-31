/* Puduvai Raksha — Offline-First Service Worker  */
const SHELL_CACHE = 'raksha-shell-v20';
const DATA_CACHE = 'raksha-data-v1';
const TILE_CACHE = 'raksha-tiles-v1';
const MAX_TILES = 120;

const SHELL_FILES = [
  './',
  './assets/fonts/baloo-thambi2-tamil.woff2',
  './assets/fonts/baloo2-devanagari.woff2',
  './assets/fonts/baloo2.woff2',
  './assets/fonts/dm-sans.woff2',
  './assets/fonts/noto-sans-tamil.woff2',
  './assets/icons/ami-avatar.png',
  './assets/icons/ami-sm.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/logos/police.png',
  './assets/logos/rru.png',
  './assets/map-offline.json',
  './assets/map-puducherry.jpg',
  './assets/parking/landmark-botanical-garden.jpg',
  './assets/parking/landmark-clock-tower.jpg',
  './assets/parking/landmark-lighthouse.jpg',
  './assets/parking/map-p1.jpg',
  './assets/parking/map-p10.jpg',
  './assets/parking/map-p2.jpg',
  './assets/parking/map-p3.jpg',
  './assets/parking/map-p4.jpg',
  './assets/parking/map-p5.jpg',
  './assets/parking/map-p6.jpg',
  './assets/parking/map-p7.jpg',
  './assets/parking/map-p8.jpg',
  './assets/parking/map-p9.jpg',
  './assets/scene-m.svg',
  './assets/scene.svg',
  './assets/styles.css',
  './assets/vendor/leaflet/leaflet.css',
  './assets/vendor/leaflet/leaflet.js',
  './data/bootstrap.json',
  './index.html',
  './js/api.js',
  './js/app.js',
  './js/auth.js',
  './js/i18n.js',
  './js/store.js',
  './js/translate.js',
  './js/icons.js',
  './js/map.js',
  './js/offline-map.js',
  './js/parked.js',
  './js/qrcode.js',
  './js/views/admin.js',
  './js/views/dosdonts.js',
  './js/views/facilities.js',
  './js/views/home.js',
  './js/views/maps.js',
  './js/views/newyear.js',
  './js/views/safety.js',
  './js/views/shuttles.js',
  './manifest.webmanifest',
  './offline.html'
];

/* Strip redirected flag so Chrome never fails navigate requests with ERR_FAILED */
async function cleanResponse(res) {
  if (!res || !res.redirected) return res;
  const headers = new Headers(res.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  const body = res.status === 204 || res.status === 205 || res.status === 304 ? null : await res.arrayBuffer();
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function shellFallback(cache) {
  const res = (await cache.match('./')) || (await cache.match('./index.html'));
  return res ? cleanResponse(res) : null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL_FILES.map(async (f) => {
      const req = new Request(f, { cache: 'reload' });
      const res = await fetch(req);
      if (!res.ok) throw new Error(`Failed to cache ${f}: ${res.status}`);
      await cache.put(req, await cleanResponse(res));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const old = keys.filter((k) => ![SHELL_CACHE, DATA_CACHE, TILE_CACHE].includes(k));
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    // An earlier version was saved in this browser: reload its open pages so the new one shows at once.
    if (old.length) {
      const pages = await self.clients.matchAll({ type: 'window' });
      // Not awaited: the reload needs this step to finish first.
      pages.forEach((c) => { c.navigate(c.url).catch(() => {}); });
    }
  })());
});

/* Pages, scripts and styles: newest from the server, saved copy if there is no signal or it is slow */
async function freshFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  const net = fetch(req, { cache: 'no-cache' }).then(async (res) => {
    if (res && res.ok) {
      const clean = res.redirected ? await cleanResponse(res) : res;
      cache.put(req, clean.clone());
      return clean;
    }
    return res;
  });
  net.catch(() => {});
  const rawSaved = await cache.match(req, { ignoreSearch: true });
  const saved = rawSaved && rawSaved.redirected ? await cleanResponse(rawSaved) : rawSaved;
  if (!saved) {
    return net
      .then(async (res) => {
        if (req.mode === 'navigate' && res && res.status === 404) {
          return (await shellFallback(cache)) || res;
        }
        return res;
      })
      .catch(async () => (req.mode === 'navigate' && (await shellFallback(cache))) || new Response('', { status: 503 }));
  }
  const slow = new Promise((done) => setTimeout(() => done(saved), 3000));
  return Promise.race([
    net
      .then(async (r) => {
        if (r && r.ok) return r;
        if (req.mode === 'navigate' && r && r.status === 404) {
          return (await shellFallback(cache)) || saved;
        }
        return saved;
      })
      .catch(() => saved),
    slow,
  ]);
}

async function trimTileCache() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  if (keys.length > MAX_TILES) {
    const removeCount = keys.length - MAX_TILES;
    for (let i = 0; i < removeCount; i++) await cache.delete(keys[i]);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Live parking data and admin requests always go to the server, never through a saved copy.
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  if (url.hostname.includes('tile.openstreetmap.org')) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.ok) {
            cache.put(req, res.clone());
            trimTileCache();
          }
          return res;
        } catch {
          return new Response('', { status: 504 });
        }
      })
    );
    return;
  }

  if (url.origin === self.location.origin && (req.mode === 'navigate' || /\.(html|js|css|json|webmanifest)$/.test(url.pathname))) {
    event.respondWith(freshFirst(req));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) {
          fetch(req).then(async (res) => {
            if (res && res.ok && !res.redirected) {
              const c = await caches.open(SHELL_CACHE);
              c.put(req, res);
            }
          }).catch(() => {});
          return cached.redirected ? cleanResponse(cached) : cached;
        }
        return fetch(req)
          .then(async (res) => {
            if (res && res.ok) {
              const clean = res.redirected ? await cleanResponse(res) : res;
              const copy = clean.clone();
              caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
              return clean;
            }
            return res;
          })
          .catch(async () => {
            if (req.mode === 'navigate') {
              const off = await caches.match('./offline.html');
              return off ? cleanResponse(off) : new Response('', { status: 503 });
            }
            return new Response('', { status: 503 });
          });
      })
    );
  }
});
