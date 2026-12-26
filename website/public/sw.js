// Lunaria Service Worker for Web Push Notifications
self.addEventListener('push', function (event) {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const title = payload.title || 'Lunaria Notification';
    const options = {
      body: payload.body || payload.message || '',
      icon: payload.icon || '/favicon.ico',
      badge: payload.badge || '/favicon.ico',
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
        icon: '/favicon.ico',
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
