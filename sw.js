// Uygulama dosyaları cihazdan açılır, internet beklenmez. Yeni sürüm arka planda iner ve sonraki açılışta gelir.
const CACHE = "berrak-22", HEAVY = "agir-1";
const FILES = ["./","index.html","uygulama.js","manifest.webmanifest","simge-180.png","simge-512.png","ai.js","studyo.js","arac-foto.js","arac-medya.js","gorunum.css","imza.woff2","yazi.woff2","kesfet.js","graf.js","gifenc.esm.js","arac-foto2.js","arac-video2.js","arac-paylas.js","depo.js","arac-duzelt.js","arac-eski.js","arac-toplu.js","hizli.js","doku.js","heic.js","LICENSES.txt"];
// Yapay zeka dosyaları açılışı bekletmesin diye ayrı iner ve sürümler arasında silinmez
const BIG = ["tf.min.js","model.js","model-yuz.js","model-arka.js","tf-backend-wasm.min.js","tfjs-backend-wasm-simd.wasm"];
// Örnek fotoğraflar açılıştan sonra iner; internetsizken de gezilebilsin diye
const ORNEK = ["duzelt","arka","galata","cikart","maket","vesika","urun","net","ikirenk","sil","profil","cizim","belge","renkli","yuz","bulanik","isik","sipsak","gizle","sicak","pus","slayt"].flatMap(a => [`o-${a}-1.jpg`, `o-${a}-2.jpg`]).concat("o-slayt.mp4", "o-sena.jpg", "o-kutu-sena.jpg", "o-kutu-arka.jpg", "o-kutu-sil.jpg", "o-kutu-net.jpg", "o-kutu-renkli.jpg");
const local = /^(.+\.)?localhost$|^127\.0\.0\.1$/.test(location.hostname);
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
self.addEventListener("message", e => { if (e.data === "agir") e.waitUntil((async () => { const c = await caches.open(CACHE); for (const f of ORNEK) if (!await c.match(f)) await c.add(f).catch(() => {}); await big(true).catch(() => {}); })()); });
const first = async (name, req, e) => { // önce cihazdaki kopya, yoksa ağ
  const c = await caches.open(name), h = await c.match(req, { ignoreSearch: true }); if (h) return h;
  const r = await fetch(req); if (r.ok && r.status === 200) e.waitUntil(c.put(req, r.clone()).catch(() => {})); return r; // sayfa ilerlemeyi görsün diye kopyanın yazılması beklenmez
};
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.endsWith(".bin")) return e.respondWith(first("modeller-1", e.request, e));
  if (local) return e.respondWith(fetch(e.request).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
  e.respondWith(first(BIG.includes(u.pathname.split("/").pop()) ? HEAVY : CACHE, e.request, e));
});
