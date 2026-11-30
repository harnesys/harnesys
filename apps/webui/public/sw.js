const BUILD_ID = '__BUILD_ID__';
const PRECACHE_ASSETS = [];
const SHELL_CACHE = `harnesys-shell-${BUILD_ID}`;
const ASSET_CACHE = `harnesys-assets-${BUILD_ID}`;
const SHELL_PATHS = [
  '/index.html',
  '/offline.html',
  '/site.webmanifest',
  '/favicon.svg',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/web-app-manifest-192x192.png',
  '/web-app-manifest-512x512.png',
  '/web-app-manifest-192x192-maskable.png',
  '/web-app-manifest-512x512-maskable.png',
];
const STATIC_FILE = /\.(?:css|js|mjs|woff2?|ttf|otf|png|jpe?g|svg|webp|avif|ico|webmanifest|wasm)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([precache(SHELL_CACHE, SHELL_PATHS), precache(ASSET_CACHE, PRECACHE_ASSETS)]),
  );
});

async function precache(cacheName, paths) {
  if (paths.length === 0) {
    return;
  }
  const cache = await caches.open(cacheName);
  await Promise.all(paths.map((path) => cache.add(path).catch(() => undefined)));
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) {
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') {
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(assetResponse(request));
    return;
  }
  if (STATIC_FILE.test(url.pathname)) {
    event.respondWith(freshFallbackResponse(request));
  }
});

async function navigationResponse(request) {
  const pathname = new URL(request.url).pathname;
  if (pathname === '/offline.html') {
    return fetch(request);
  }
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(SHELL_CACHE);
    const shell = (await cache.match('/index.html')) ?? (await cache.match('/offline.html'));
    if (shell) {
      return shell;
    }
    throw error;
  }
}

async function assetResponse(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function freshFallbackResponse(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);
  if (cached) {
    return cached;
  }
  const response = await network;
  if (response) {
    return response;
  }
  return new Response('', { status: 504, statusText: 'offline' });
}
