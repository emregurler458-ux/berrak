// Önce ağ, olmazsa önbellek: güncelleme hemen gelir, çekmeyen otoparkta da açılır.
const DEPO = 'alo-cenap';
const DOSYALAR = ['./', 'stil.css', 'uygulama.js', 'tarif.js', 'manifest.webmanifest', 'icon.svg',
  'icon-180.png', 'icon-512.png', 'overpass-latin.woff2', 'overpass-latin-ext.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(DEPO).then((d) => d.addAll(DOSYALAR)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const depo = await caches.open(DEPO);
    try {
      // Çekim zayıfsa sonsuza dek bekleme.
      const yanit = await fetch(e.request, { signal: AbortSignal.timeout(3000) });
      if (yanit.ok) await depo.put(e.request, yanit.clone());
      return yanit;
    } catch {
      return (await depo.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
