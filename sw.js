const CACHE = 'mamamatcha-v25';
const FILES = ['./', './index.html', './app.js', './style.css', './sync.js', './firebase.js', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-192.png', './icon-maskable-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const put = (req, r) => { if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; };

  // Gambar menu: pakai cache dulu (cepat & offline), lalu perbarui di belakang layar
  if (url.pathname.includes('/img/')) {
    e.respondWith(caches.match(e.request).then(hit => {
      const net = fetch(e.request).then(r => put(e.request, r)).catch(() => null);
      return hit || net.then(r => r || Response.error());
    }));
    return;
  }
  // File aplikasi: utamakan internet supaya update cepat masuk, kalau offline pakai cache
  e.respondWith(
    fetch(e.request).then(r => put(e.request, r))
      .catch(() => caches.match(e.request, {ignoreSearch: true}).then(r => r || (url.pathname.includes('/owner') ? Response.error() : caches.match('./index.html'))))
  );
});
