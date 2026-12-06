// Imported into the generated service worker: handles taps on notification buttons («Почати» / «Завершити»).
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
