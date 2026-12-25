// Uygulama dosyaları cihazdan açılır, internet beklenmez. Yeni sürüm arka planda iner ve sonraki açılışta gelir.
const CACHE = "berrak-10", HEAVY = "agir-1";
const FILES = ["./","index.html","manifest.webmanifest","icon-180.png","icon-512.png","giris-bulanik.jpg","giris-net.jpg","kart-arka.jpg","kart-gif.jpg","kart-goz.jpg","kart-isik.jpg","kart-net.jpg","kart-renkli.jpg","kart-sabit.jpg","kart-sil.jpg","kart-urun.jpg","kart-vesika.jpg","ai.js","studyo.js","arac-foto.js","arac-medya.js","gorunum.css","imza.woff2","graf.js","gifenc.esm.js","arac-foto2.js","arac-video2.js","depo.js","arac-duzelt.js","hizli.js","LICENSES.txt"];
// Yapay zeka dosyaları açılışı bekletmesin diye ayrı iner ve sürümler arasında silinmez
const BIG = ["tf.min.js","model.js","model-yuz.js","model-arka.js"];
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
async function big(net) {
  const c = await caches.open(HEAVY);
  for (const f of BIG) { if (await c.match(f)) continue; const h = await caches.match(f); if (h) await c.put(f, h); else if (net) await c.add(f); }
}
self.addEventListener("activate", e => e.waitUntil((async () => {
  await big(false).catch(() => {});
  for (const n of await caches.keys()) if ((n.startsWith("berrak-") && n !== CACHE) || (n.startsWith("agir-") && n !== HEAVY)) await caches.delete(n);
  await self.clients.claim();
})()));
self.addEventListener("message", e => { if (e.data === "agir") e.waitUntil(big(true).catch(() => {})); });
const first = async (name, req) => { // önce cihazdaki kopya, yoksa ağ
  const c = await caches.open(name), h = await c.match(req, { ignoreSearch: true }); if (h) return h;
  const r = await fetch(req); if (r.ok && r.status === 200) await c.put(req, r.clone()).catch(() => {}); return r;
};
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.endsWith(".bin")) return e.respondWith(first("modeller-1", e.request));
  if (local) return e.respondWith(fetch(e.request).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
  e.respondWith(first(BIG.includes(u.pathname.split("/").pop()) ? HEAVY : CACHE, e.request));
});
