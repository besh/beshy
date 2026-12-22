// Beshy phone service worker: opens the app when the computer is unreachable, and shows notifications.
const SHELL = 'beshy-shell-2';
const FILES = ['/', '/m/m.css', '/m/m.js', '/m/pad.js', '/view.js', '/vendor/three.module.js', '/vendor/GLTFLoader.js', '/vendor/OrbitControls.js',
  '/vendor/RoomEnvironment.js', '/vendor/BufferGeometryUtils.js', '/m/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// App files come from the computer when it answers within 3 seconds, else from the copy kept here. Models and data are never kept.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !FILES.includes(u.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const net = fetch(e.request).then((r) => { if (r.ok) cache.put(u.pathname, r.clone()); return r; });
    const kept = await cache.match(u.pathname);
    if (!kept) return net;
    net.catch(() => {});
    return Promise.race([net.then((r) => (r.ok ? r : kept)).catch(() => kept), new Promise((r) => setTimeout(() => r(kept.clone()), 3000))]);
  })());
});

// The push itself is empty. What happened is asked from the computer, so the push service never sees it.
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let events = [];
    try {
      const r = await fetch('/api/events', { signal: AbortSignal.timeout(8000) });
      if (r.ok) events = (await r.json()).events;
    } catch (err) { /* the computer is out of reach: say what is known */ }
    if (!events.length) events = [{ title: 'Beshy', body: 'Something finished on your computer.', url: '/#/queue', tag: 'beshy' }];
    for (const n of events) await self.registration.showNotification(n.title, { body: n.body, tag: n.tag, icon: '/m/icon-192.png', badge: '/m/badge.png', data: n.url });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data || '/', location.origin).href;
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({ type: 'window' }))[0];
    if (!w) return self.clients.openWindow(url);
    w.postMessage({ go: new URL(url).hash });
    return w.focus();
  })());
});
