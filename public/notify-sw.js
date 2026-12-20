// Підключається до згенерованого service worker: обробляє дотики по сповіщеннях і кнопках «Почати» / «Завершити».
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  if (!data.key) return;
  const msg = { type: 'routine-action', action: event.action || 'open', key: data.key };
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      if (list.length) {
        const c = list[0];
        if (c.focus) c.focus();
        c.postMessage(msg);
        return undefined;
      }
      const url = new URL(self.registration.scope);
      url.searchParams.set('act', msg.action);
      url.searchParams.set('key', msg.key);
      return self.clients.openWindow(url.href);
    }),
  );
});

// Web push від Worker: показує сповіщення «Routine VdM», навіть коли додаток закритий.
// Той самий tag, що й у локального нагадування, тож дубля на пристрої не буде.
self.addEventListener('push', (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch (e) { /* не JSON — покажемо типовий заголовок */ }
  const icon = new URL('pwa-192.png', self.registration.scope).href;
  event.waitUntil(
    self.registration.showNotification(m.title || 'Routine VdM', {
      body: m.body || '',
      tag: m.tag,
      icon,
      badge: icon,
      data: { key: m.key },
      ...(m.ring ? { renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 400] } : {}),
    }),
  );
});
