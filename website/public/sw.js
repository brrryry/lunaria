// Lunaria Progressive Web App Service Worker
// Handles static shell caching, offline navigation fallback, and Web Push notifications.
// SECURITY: Never caches /api/* responses so financial data stays out of CacheStorage.

const CACHE_VERSION = 'lunaria-pwa-v1';
const OFFLINE_URL = '/offline';
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  '/logo.png',
  '/favicon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then(function (cache) {
        return cache.addAll(PRECACHE_ASSETS);
      })
      .then(function () {
        return self.skipWaiting();
      })
      .catch(function () {
        // Non-fatal if an optional asset fails during install
        return self.skipWaiting();
      }),
  );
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

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache API calls or OAuth callbacks (sensitive financial & session data)
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
    return;
  }

  // Navigation requests: network-first with branded offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match(OFFLINE_URL).then(function (cached) {
          return (
            cached ||
            new Response('Lunaria is offline. Please reconnect and refresh.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        });
      }),
    );
    return;
  }

  // Static Next.js assets & PWA icons: stale-while-revalidate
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
              return cached;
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
    event.notification.data?.url,
    self.location.origin,
  );

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i];
          if ('focus' in client) {
            client.navigate(targetUrl);
            return client.focus();
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      }),
  );
});
