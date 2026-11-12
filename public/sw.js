/**
 * Push-only service worker.
 *
 * This app has no offline story and does not intend one -- a stale cache of
 * a live GPS dashboard would be actively misleading. The only reason a
 * service worker exists at all is that `push` events can only be received by
 * one: it is the one part of Web Push that cannot live in a page's own
 * script, because a page is not running when the notification it displays
 * arrives.
 *
 * Deliberately not versioned or cache-busted the way an app-shell worker
 * would be -- there is nothing here to invalidate.
 */

self.addEventListener('install', () => {
  // Replace whatever old worker is waiting immediately; there is no cached
  // content to lose by doing so.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

/** Long-short-long, about two seconds -- matches the in-app alarm. */
const ALERT_VIBRATION = [500, 150, 500, 150, 500, 150, 500];

self.addEventListener('push', (event) => {
  let payload = { title: 'Vehicle update', body: '' };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    // A push service is free to deliver plain text; fall back to it rather
    // than dropping the notification.
    payload.body = event.data ? event.data.text() : '';
  }

  const deviceId = payload.device_id;
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      // Every real-world push implementation sets these -- without an
      // icon, some platforms fall back to a generic/blank one rather than
      // failing outright, but it is cheap enough to always supply one.
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      // A geofence alert brings its own tag, so it never replaces (or is
      // replaced by) that vehicle's start/stop notification.
      tag: payload.tag || (deviceId ? `vehicle-${deviceId}` : undefined),
      // A repeat alert for the same vehicle replaces the last one rather
      // than stacking, but should still draw the user's eye each time.
      renotify: Boolean(deviceId),
      // Loud and hard to miss: never silent, a long vibration pattern on
      // phones that vibrate, and it stays on screen until dismissed. The
      // sound itself is the OS's notification sound -- a web push cannot
      // bring its own; an open dashboard tab plays its loud alarm too.
      silent: false,
      vibrate: ALERT_VIBRATION,
      requireInteraction: true,
      data: { deviceId, url: payload.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const deviceId = event.notification.data && event.notification.data.deviceId;
  const target = event.notification.data && event.notification.data.url;
  // A push can name where it opens (the summaries open Reports); a path on this site only.
  const url =
    typeof target === 'string' && target.startsWith('/') && !target.startsWith('//')
      ? target
      : deviceId
        ? `/devices/${encodeURIComponent(deviceId)}`
        : '/dashboard';

  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientsList) {
        // Reuse a tab that already has this app open rather than opening a
        // second one on top of it.
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
