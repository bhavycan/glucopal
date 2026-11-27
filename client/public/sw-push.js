/* GlucoPal push handling, imported into the generated service worker. */
const AUTH_CACHE = 'glucopal-auth';

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'glucopal-token') return;
  event.waitUntil(caches.open(AUTH_CACHE).then((c) =>
    event.data.token ? c.put('/__token', new Response(event.data.token)) : c.delete('/__token')));
});

async function token() {
  const res = await (await caches.open(AUTH_CACHE)).match('/__token');
  return res ? res.text() : null;
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data.json(); } catch { data = { title: 'GlucoPal', body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'GlucoPal', {
    body: data.body || 'Did you take it?',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: `dose-${data.doseId}`,
    renotify: true,
    requireInteraction: true,
    data,
    actions: [
      { action: 'taken', title: 'Taken' },
      { action: 'snooze', title: 'Remind me in 15 min' },
      { action: 'skipped', title: 'Skipped' },
    ],
  }));
});

self.addEventListener('notificationclick', (event) => {
  const { doseId } = event.notification.data || {};
  event.notification.close();
  const action = event.action;
  event.waitUntil((async () => {
    if ((action === 'taken' || action === 'snooze') && doseId) {
      const t = await token();
      if (t) {
        const res = await fetch(`/api/doses/${doseId}/respond`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
          body: JSON.stringify({ action }),
        }).catch(() => null);
        if (res?.ok) return;
      }
    }
    // Skipped (needs a reason), a plain tap, or a failed request: open the app on that dose.
    const url = doseId ? `/today?dose=${doseId}${action === 'skipped' ? '&skip=1' : ''}` : '/today';
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) { await win.navigate(url).catch(() => {}); return win.focus(); }
    return self.clients.openWindow(url);
  })());
});
