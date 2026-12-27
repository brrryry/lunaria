// Lunaria Progressive Web App Service Worker
// Handles static shell caching, offline navigation fallback, controlled updates, and Web Push.
// SECURITY: Never caches /api/* responses so financial data stays out of CacheStorage.

const CACHE_VERSION = 'lunaria-pwa-v2';
const OFFLINE_URL = '/offline';
const OPTIONAL_PRECACHE_ASSETS = [
  '/logo.png',
  '/favicon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async function (cache) {
      // Offline fallback page is required; icons are best-effort so one missing icon doesn't abort install
      await cache.add(OFFLINE_URL);
      await Promise.allSettled(
        OPTIONAL_PRECACHE_ASSETS.map(function (asset) {
          return cache.add(asset);
        }),
      );
    }),
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (key) {
              return key !== CACHE_VERSION;
            })
            .map(function (key) {
              return caches.delete(key);
            }),
        );
      })
      .then(function () {
        return self.clients.claim();
      }),
  );
});

async function offlineFallbackResponse() {
  const cached = await caches.match(OFFLINE_URL);
  return (
    cached ||
    new Response('Lunaria is offline. Please reconnect and refresh.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  );
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache API calls or OAuth callbacks (sensitive financial & session data)
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
    return;
  }

  // Navigation requests: network-first with branded offline fallback (also handles 502/503/504 proxy restarts)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response && response.status >= 502) {
            return offlineFallbackResponse();
          }
          return response;
        })
        .catch(function () {
          return offlineFallbackResponse();
        }),
    );
    return;
  }

  // Static Next.js assets & PWA icons: stale-while-revalidate with safe 504 fallback
  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/logo.png' ||
    url.pathname === '/favicon.png' ||
    url.pathname === '/manifest.webmanifest';

  if (isStaticAsset) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(function (cache) {
        return cache.match(request).then(function (cached) {
          const networkFetch = fetch(request)
            .then(function (response) {
              if (response && response.ok) {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(function () {
              return (
                cached ||
                new Response('', {
                  status: 504,
                  statusText: 'Offline',
                })
              );
            });
          return cached || networkFetch;
        });
      }),
    );
  }
});

// Web Push Notification handler
self.addEventListener('push', function (event) {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const title = payload.title || 'Lunaria Notification';
    const options = {
      body: payload.body || payload.message || '',
      icon: payload.icon || '/icons/icon-192.png',
      badge: payload.badge || '/icons/icon-192.png',
      tag: payload.tag || 'lunaria-alert',
      renotify: true,
      data: {
        url: payload.url || '/',
        ...(payload.data || {}),
      },
    };

    event.waitUntil(self.registration.showNotification(title, options));
  } catch (err) {
    const text = event.data.text();
    event.waitUntil(
      self.registration.showNotification('Lunaria Notification', {
        body: text,
        icon: '/icons/icon-192.png',
      }),
    );
  }
});

// Re-sync rotated/expired push subscriptions automatically
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    (async function () {
      try {
        let appServerKey =
          event.oldSubscription &&
          event.oldSubscription.options &&
          event.oldSubscription.options.applicationServerKey;

        if (!appServerKey) {
          const keyRes = await fetch('/api/notifications/push/vapid-public-key', {
            credentials: 'include',
          });
          if (!keyRes.ok) return;
          const keyData = await keyRes.json();
          if (!keyData || !keyData.publicKey) return;
          const padding = '='.repeat((4 - (keyData.publicKey.length % 4)) % 4);
          const base64 = (keyData.publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
          const raw = atob(base64);
          const arr = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
          appServerKey = arr;
        }

        const newSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        });
        const subJson = newSub.toJSON();

        await fetch('/api/notifications/push/subscribe', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            platform: 'web',
            token: newSub.endpoint,
            endpoint: newSub.endpoint,
            keys: subJson.keys,
            userAgent: self.navigator ? self.navigator.userAgent : 'service-worker',
          }),
        });
      } catch (_) {
        // Best-effort re-subscription
      }
    })(),
  );
});

function resolveSafeNotificationUrl(rawUrl, origin) {
  try {
    const candidate = typeof rawUrl === 'string' && rawUrl ? rawUrl : '/';
    if (candidate.includes('\\')) {
      return origin + '/';
    }
    const resolved = new URL(candidate, origin);
    if (
      (resolved.protocol === 'http:' || resolved.protocol === 'https:') &&
      resolved.origin === origin
    ) {
      return resolved.href;
    }
  } catch (_) {}
  return origin + '/';
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const targetUrl = resolveSafeNotificationUrl(
    event.notification.data && event.notification.data.url,
    self.location.origin,
  );
  const parsedTarget = new URL(targetUrl);

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async function (clientList) {
        if (clientList.length > 0) {
          const client =
            clientList.find(function (c) {
              return c.focused;
            }) || clientList[0];

          let clientUrl = null;
          try {
            if (client.url) {
              clientUrl = new URL(client.url);
            }
          } catch (_) {}

          // For hash routes on the same page (e.g. /#transactions), message the SPA instead of reloading
          if (
            clientUrl &&
            clientUrl.origin === parsedTarget.origin &&
            clientUrl.pathname === parsedTarget.pathname &&
            parsedTarget.hash
          ) {
            client.postMessage({ type: 'LUNARIA_NAVIGATE', url: targetUrl, hash: parsedTarget.hash });
          } else if ('navigate' in client) {
            await Promise.resolve(client.navigate(targetUrl)).catch(function () {});
          }

          if ('focus' in client) {
            return client.focus();
          }
        }

        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      }),
  );
});
