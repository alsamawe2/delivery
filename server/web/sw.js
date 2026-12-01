// Service Worker: يستقبل إشعارات Web Push ويعرضها حتى لو كانت الصفحة مغلقة
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  const opts = {
    body: d.body || '', dir: 'rtl', lang: 'ar', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
    data: { url: d.url || './' }, vibrate: [150, 80, 150]
  };
  if (d.tag) { opts.tag = d.tag; opts.renotify = true; }
  e.waitUntil(self.registration.showNotification(d.title || 'مركز توصيل السماوة', opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  const base = (u) => u.split('#')[0];
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
    for (const c of list) {
      if (base(c.url) === base(target)) {
        try { if (target.includes('#') && c.navigate) await c.navigate(target); } catch (x) { /* المتصفح لا يسمح */ }
        return c.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
