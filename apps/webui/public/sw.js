const BUILD_ID = '__BUILD_ID__';
const PRECACHE_ASSETS = [];
const SHELL_CACHE = `harnesys-shell-${BUILD_ID}`;
const ASSET_CACHE = `harnesys-assets-${BUILD_ID}`;
const SHELL_PATHS = [
  '/index.html',
  '/offline.html',
  '/theme-init.js',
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

self.addEventListener('push', (event) => {
  event.waitUntil(handlePush(event));
});

async function handlePush(event) {
  const payload = parsePushPayload(event);
  const data = isPlainObject(payload.data) ? payload.data : {};
  const title = nonEmptyString(payload.title) ?? 'Harnesys';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const tag = nonEmptyString(payload.tag) ?? 'harnesys-notification';
  await self.registration.showNotification(title, {
    body,
    icon: '/web-app-manifest-192x192.png',
    badge: '/favicon-96x96.png',
    tag,
    data,
  });
  await updateAppBadge(data.unread);
}

function parsePushPayload(event) {
  if (!event.data) {
    return {};
  }
  try {
    const parsed = event.data.json();
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    try {
      return { body: event.data.text() };
    } catch {
      return {};
    }
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

async function updateAppBadge(unread) {
  if (!self.navigator || typeof unread !== 'number' || !Number.isFinite(unread)) {
    return;
  }
  try {
    if (unread > 0 && typeof self.navigator.setAppBadge === 'function') {
      await self.navigator.setAppBadge(Math.floor(unread));
    } else if (unread <= 0 && typeof self.navigator.clearAppBadge === 'function') {
      await self.navigator.clearAppBadge();
    }
  } catch {
    return;
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(handleNotificationClick(event));
});

async function handleNotificationClick(event) {
  const data = isPlainObject(event.notification.data) ? event.notification.data : {};
  const orgId = nonEmptyString(data.orgId);
  const targetUrl =
    nonEmptyString(data.url) ?? (orgId ? `/o/${encodeURIComponent(orgId)}/` : '/');
  const origin = self.location.origin;
  const absoluteTargetUrl = new URL(targetUrl, origin).href;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) {
    if (!matchesOrgWindow(client, origin, orgId)) {
      continue;
    }
    try {
      const focused = await client.focus();
      if (focused) {
        if ('navigate' in focused) {
          try {
            await focused.navigate(absoluteTargetUrl);
          } catch {
            // Keep the focused client on its current page if navigation is rejected.
          }
        }
        return;
      }
    } catch {
      continue;
    }
  }
  if (typeof self.clients.openWindow === 'function') {
    await self.clients.openWindow(absoluteTargetUrl);
  }
}

function matchesOrgWindow(client, origin, orgId) {
  let url;
  try {
    url = new URL(client.url);
  } catch {
    return false;
  }
  if (url.origin !== origin) {
    return false;
  }
  if (!orgId) {
    return true;
  }
  const encoded = encodeURIComponent(orgId);
  const prefix = `/o/${encoded}/`;
  return url.pathname === `/o/${encoded}` || url.pathname.startsWith(prefix);
}

const PUSH_DB_NAME = 'harnesys-push';
const PUSH_DB_STORE = 'pending';
const PUSH_PENDING_KEY = 'pending';
const PUSH_ORG_KEY_PREFIX = 'org:';

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(handlePushSubscriptionChange(event));
});

async function handlePushSubscriptionChange(event) {
  const subscription = await resubscribePush(event);
  const oldEndpoint = event.oldSubscription
    ? nonEmptyString(event.oldSubscription.endpoint)
    : null;
  if (!subscription) {
    await markOrgRegistrationsForReconcile(oldEndpoint);
    await notifyPushSubscriptionChanged();
    return;
  }
  const newJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : null;
  if (!isPlainObject(newJson) || !nonEmptyString(newJson.endpoint)) {
    return;
  }
  const records = await readOrgRegistrations();
  const targets = selectRegisteredTargets(records, oldEndpoint);
  let needsFallback = targets.length === 0;
  for (const record of targets) {
    const rotated = await rotateOrgRegistration(record, newJson);
    if (!rotated) {
      needsFallback = true;
    }
  }
  if (!needsFallback) {
    return;
  }
  try {
    await storePendingSubscription(subscription);
  } catch {
    // IndexedDB unavailable: still notify open clients to reconcile.
  }
  await notifyPushSubscriptionChanged();
}

function selectRegisteredTargets(records, oldEndpoint) {
  return records.filter(
    (record) =>
      record.state === 'registered' && (oldEndpoint === null || record.endpoint === oldEndpoint),
  );
}

async function markOrgRegistrationsForReconcile(oldEndpoint) {
  const records = await readOrgRegistrations();
  const targets = selectRegisteredTargets(records, oldEndpoint);
  if (targets.length === 0) {
    return;
  }
  try {
    await writePushStore((store) => {
      for (const record of targets) {
        store.put(
          {
            orgId: record.orgId,
            state: 'reconcile',
            subscription: record.subscription,
            storedAt: Date.now(),
          },
          `${PUSH_ORG_KEY_PREFIX}${record.orgId}`,
        );
      }
    });
  } catch {
    // IndexedDB unavailable: still notify open clients to reconcile.
  }
}

async function notifyPushSubscriptionChanged() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) {
    client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
  }
}

async function resubscribePush(event) {
  const manager = self.registration.pushManager;
  const oldOptions = event.oldSubscription ? event.oldSubscription.options : null;
  let subscription = null;
  if (oldOptions) {
    try {
      subscription = await manager.subscribe(oldOptions);
    } catch {
      subscription = null;
    }
  }
  if (!subscription) {
    try {
      subscription = await manager.getSubscription();
    } catch {
      subscription = null;
    }
  }
  return subscription;
}

async function rotateOrgRegistration(record, newJson) {
  let response;
  try {
    response = await fetch(
      `${self.location.origin}/api/orgs/${encodeURIComponent(record.orgId)}/notifications/push/rotate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: record.rotateToken, subscription: newJson }),
      },
    );
  } catch {
    return false;
  }
  if (response.status === 404 || response.status === 401) {
    try {
      await putOrgRegistration({
        orgId: record.orgId,
        state: 'reconcile',
        subscription: newJson,
        storedAt: Date.now(),
      });
    } catch {
      // Keep the pending fallback for the next app open.
    }
    return false;
  }
  if (!response.ok) {
    return false;
  }
  try {
    const body = await response.json();
    const rotateToken = isPlainObject(body) ? nonEmptyString(body.rotateToken) : null;
    const endpoint = nonEmptyString(newJson.endpoint);
    if (!rotateToken || !endpoint) {
      return false;
    }
    await putOrgRegistration({
      orgId: record.orgId,
      state: 'registered',
      endpoint,
      rotateToken,
      subscription: newJson,
      storedAt: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

function parseOrgRegistration(value) {
  if (!isPlainObject(value)) {
    return null;
  }
  const orgId = nonEmptyString(value.orgId);
  if (!orgId) {
    return null;
  }
  const storedAt = typeof value.storedAt === 'number' ? value.storedAt : 0;
  const state = value.state === undefined ? 'registered' : value.state;
  if (state === 'disabled') {
    return { orgId, state: 'disabled', storedAt };
  }
  if (state === 'reconcile') {
    if (!isPlainObject(value.subscription) || !nonEmptyString(value.subscription.endpoint)) {
      return null;
    }
    return { orgId, state: 'reconcile', subscription: value.subscription, storedAt };
  }
  if (state !== 'registered') {
    return null;
  }
  const endpoint = nonEmptyString(value.endpoint);
  const rotateToken = nonEmptyString(value.rotateToken);
  if (!endpoint || !rotateToken) {
    return null;
  }
  return {
    orgId,
    state: 'registered',
    endpoint,
    rotateToken,
    subscription: value.subscription,
    storedAt,
  };
}

async function readOrgRegistrations() {
  try {
    const db = await openPushDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(PUSH_DB_STORE, 'readonly');
        const store = tx.objectStore(PUSH_DB_STORE);
        const keysRequest = store.getAllKeys();
        const valuesRequest = store.getAll();
        tx.oncomplete = () => {
          const keys = keysRequest.result || [];
          const values = valuesRequest.result || [];
          const records = [];
          for (let index = 0; index < keys.length; index += 1) {
            const key = keys[index];
            if (typeof key !== 'string' || !key.startsWith(PUSH_ORG_KEY_PREFIX)) {
              continue;
            }
            const record = parseOrgRegistration(values[index]);
            if (record) {
              records.push(record);
            }
          }
          resolve(records);
        };
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

function openPushDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PUSH_DB_STORE)) {
        db.createObjectStore(PUSH_DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writePushStore(operation) {
  const db = await openPushDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PUSH_DB_STORE, 'readwrite');
      operation(tx.objectStore(PUSH_DB_STORE));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function storePendingSubscription(subscription) {
  await writePushStore((store) => {
    store.put({ subscription: subscription.toJSON(), storedAt: Date.now() }, PUSH_PENDING_KEY);
  });
}

async function putOrgRegistration(record) {
  await writePushStore((store) => {
    store.put(record, `${PUSH_ORG_KEY_PREFIX}${record.orgId}`);
  });
}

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
