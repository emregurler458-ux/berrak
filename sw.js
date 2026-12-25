// Önce ağ, olmazsa önbellek: uygulama internetsiz de açılır.
const CACHE = "berrak-6";
const FILES = ["./", "index.html", "manifest.webmanifest", "icon-180.png", "icon-512.png", "giris-bulanik.jpg", "giris-net.jpg", "kart-arka.jpg", "kart-gif.jpg", "kart-goz.jpg", "kart-isik.jpg", "kart-net.jpg", "kart-renkli.jpg", "kart-sabit.jpg", "kart-sil.jpg", "kart-urun.jpg", "kart-vesika.jpg", "ai.js", "studyo.js", "arac-foto.js", "arac-medya.js", "gorunum.css", "imza.woff2", "graf.js", "gifenc.esm.js", "tf.min.js", "model.js", "model-yuz.js", "model-arka.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith("berrak-") && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  // Büyük model dosyaları (.bin) ilk kullanımda iner, sonra hep cihazdan okunur
  if (e.request.url.endsWith(".bin")) { e.respondWith(caches.open("modeller-1").then(async c => { const h = await c.match(e.request); if (h) return h; const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(e.request, r.clone())); return r; })); return; }
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
