// Offline copy of the app. The page opens from the cache at once, and the
// worker gets new files in the background for the next start.
const CACHE = 'class-inventory-v1';
const FILES = [
  './', 'style.css', 'app.js', 'model.js', 'scanner.js', 'worker.js', 'manifest.webmanifest',
  'vendor/zxing_reader.js', 'vendor/zxing_reader.wasm', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  // Other apps on the same github.io address have their own caches. Keep them.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('class-inventory-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const key = request.mode === 'navigate' ? self.registration.scope : request.url;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(key);
      const fresh = fetch(key, { cache: 'no-cache' }).then(async (r) => {
        if (r.ok) await cache.put(key, r.clone());
        return r;
      });
      if (!cached) return fresh;
      e.waitUntil(fresh.catch(() => {}));
      return cached;
    }),
  );
});
