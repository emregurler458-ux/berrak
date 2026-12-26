// iPhone fotoğrafı (HEIC/HEIF). Tarayıcı açamayınca yüklenir: kutuları burada okur, görüntüyü cihazın kendi çözücüsüne (WebCodecs) çözdürür.
// Kaynak: ISO/IEC 14496-12 (kutular), 23008-12 (HEIF), 14496-15 (hvcC), H.265 (SPS). Dışarıdan kod alınmadı.
const YOK = "Bu cihaz iPhone'un bu fotoğraf biçimini (HEIC) açamıyor. iPhone'da Ayarlar, Kamera, Biçimler bölümünde En Uyumlu seçilirse yeni çekilen fotoğraflar burada açılır.";
const BOZUK = "Bu iPhone fotoğrafı açılamadı. Dosya yarım inmiş ya da bozuk olabilir, yeniden gönderip dene.";
const TUHAF = "Bu HEIC dosyasının türü açılamıyor. Fotoğrafı JPG olarak kaydedip onu seç.";
const hata = m => Object.assign(new Error(m), { sade: true });

/* ---------- Kutular ---------- */
function* kutular(b, p, son) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (p + 8 <= son) {
    let n = v.getUint32(p), h = 8; const t = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
    if (n === 1) { if (p + 16 > son) return; n = v.getUint32(p + 8) * 4294967296 + v.getUint32(p + 12); h = 16; } else if (!n) n = son - p;
    if (n < h) return; yield { t, p: p + h, son: Math.min(son, p + n) }; p += n;
  }
}
const oku = (b, p, n) => { if (p + n > b.length) throw hata(BOZUK); let s = 0; for (let i = 0; i < n; i++) s = s * 256 + b[p + i]; return s; };

export function coz(b) {
  const D = { oge: new Map(), ref: new Map(), ana: 0 }, oge = id => { let o = D.oge.get(id); if (!o) D.oge.set(id, o = { id, tur: "", yer: [], oz: [] }); return o; };
  const meta = [...kutular(b, 0, b.length)].find(k => k.t === "meta"); if (!meta) throw hata(BOZUK);
  const M = {}; for (const k of kutular(b, meta.p + 4, meta.son)) M[k.t] ??= k;
  if (!M.pitm || !M.iinf || !M.iloc || !M.iprp) throw hata(BOZUK);
  D.ana = oku(b, M.pitm.p + 4, b[M.pitm.p] ? 4 : 2);
  for (const k of kutular(b, M.iinf.p + (b[M.iinf.p] ? 8 : 6), M.iinf.son)) if (k.t === "infe" && b[k.p] >= 2) { const n = b[k.p] === 2 ? 2 : 4, q = k.p + 4 + n + 2; oge(oku(b, k.p + 4, n)).tur = String.fromCharCode(...b.subarray(q, q + 4)); }
  if (M.iref) for (const k of kutular(b, M.iref.p + 4, M.iref.son)) { const n = b[M.iref.p] ? 4 : 2, l = []; for (let i = 0, c = oku(b, k.p + n, 2); i < c; i++) l.push(oku(b, k.p + n + 2 + i * n, n)); D.ref.set(k.t + oku(b, k.p, n), l); }
  { // her ögenin dosyadaki yeri
    let p = M.iloc.p; const s = b[p], a = b[p + 4], c = b[p + 5], N = s < 2 ? 2 : 4, O = a >> 4, L = a & 15, B = c >> 4, X = s ? c & 15 : 0; p += 6;
    let n = oku(b, p, N); p += N; const say = q => { const r = oku(b, p, q); p += q; return r; };
    while (n--) { const o = oge(say(N)), yol = s ? say(2) & 15 : 0; say(2); const taban = say(B); for (let e = say(2); e--;) { say(X); const of = say(O), boy = say(L), ek = yol === 1 ? M.idat?.p ?? NaN : 0, son = yol === 1 ? M.idat?.son : b.length, bas = ek + taban + of; o.yer.push(yol < 2 ? [bas, boy ? bas + boy : son] : null); } }
  }
  { // özellikler: sıra önemli, döndürme ve çevirme yazıldıkları sırayla uygulanır
    const P = []; let ipma = []; for (const k of kutular(b, M.iprp.p, M.iprp.son)) { if (k.t === "ipco") P.push(...kutular(b, k.p, k.son)); if (k.t === "ipma") ipma.push(k); }
    for (const k of ipma) { const s = b[k.p], uzun = b[k.p + 3] & 1, N = s ? 4 : 2; let p = k.p + 8, n = oku(b, k.p + 4, 4); while (n-- && p < k.son) { const o = oge(oku(b, p, N)); p += N; for (let c = b[p++]; c--;) { const i = uzun ? oku(b, p, 2) & 32767 : b[p] & 127; p += uzun ? 2 : 1; if (P[i - 1]) o.oz.push(P[i - 1]); } } }
  }
  return D;
}
function veri(b, o) { const l = (o?.yer || []).map(y => { if (!y || !(y[0] < y[1]) || y[1] > b.length) throw hata(BOZUK); return b.subarray(...y); }); if (!l.length) throw hata(BOZUK); if (l.length === 1) return l[0]; const r = new Uint8Array(l.reduce((a, q) => a + q.length, 0)); let p = 0; for (const q of l) { r.set(q, p); p += q.length; } return r; }
const ozellik = (o, t) => o.oz.find(k => k.t === t);
const boyu = (b, o) => { const k = ozellik(o, "ispe"); return k ? [oku(b, k.p + 4, 4), oku(b, k.p + 8, 4)] : null; };

/* ---------- Renk ---------- */
const ANA = { 1: "bt709", 5: "bt470bg", 6: "smpte170m", 9: "bt2020", 12: "smpte432" }, GAMA = { 1: "bt709", 6: "smpte170m", 8: "linear", 13: "iec61966-2-1", 14: "bt709", 15: "bt709", 16: "pq", 18: "hlg" }, MAT = { 0: "rgb", 1: "bt709", 5: "bt470bg", 6: "smpte170m", 9: "bt2020-ncl" };
// SPS içindeki renk bilgisi (VUI): [ana renkler, gama, matris, tam aralık]
export function spsRenk(nal) {
  const r = []; for (let i = 2, z = 0; i < nal.length; i++) { if (z >= 2 && nal[i] === 3) { z = 0; continue; } z = nal[i] ? 0 : z + 1; r.push(nal[i]); }
  let p = 0; const u = n => { let v = 0; while (n--) { if (p >= r.length * 8) throw 0; v = v * 2 + (r[p >> 3] >> (7 - (p & 7)) & 1); p++; } return v; }, ue = () => { let n = 0; while (!u(1)) if (++n > 32) throw 0; return 2 ** n - 1 + u(n); };
  try {
    u(4); const kat = u(3); u(1); p += 96; const alt = []; if (kat) { for (let i = 0; i < 8; i++) { const q = [u(1), u(1)]; if (i < kat) alt.push(q); } for (const [a, c] of alt) p += a * 88 + c * 8; }
    ue(); if (ue() === 3) u(1); ue(); ue(); if (u(1)) { ue(); ue(); ue(); ue(); } ue(); ue(); const poc = ue() + 4; for (let i = u(1) ? 0 : kat; i <= kat; i++) { ue(); ue(); ue(); }
    ue(); ue(); ue(); ue(); ue(); ue();
    if (u(1) && u(1)) for (let s = 0; s < 4; s++) for (let m = 0; m < 6; m += s === 3 ? 3 : 1) if (!u(1)) ue(); else { if (s > 1) ue(); for (let i = Math.min(64, 1 << (4 + (s << 1))); i--;) ue(); }
    u(2); if (u(1)) { u(8); ue(); ue(); u(1); }
    for (let i = 0, n = ue(), once = 0; i < n; i++) if (i && u(1)) { u(1); ue(); let c = 0; for (let j = 0; j <= once; j++) if (u(1) || u(1)) c++; once = c; } else { const a = ue() + ue(); for (let j = 0; j < a; j++) { ue(); u(1); } once = a; }
    if (u(1)) for (let n = ue(); n--;) u(poc + 1);
    u(2); if (!u(1)) return null; if (u(1) && u(8) === 255) u(32); if (u(1)) u(1); if (!u(1)) return null; u(3); const tam = !!u(1); return u(1) ? [u(8), u(8), u(8), tam] : [2, 2, 2, tam];
  } catch { return null; }
}
function renkBul(b, sirali, hvcC) {
  let ana, gama, mat, tam; const al = (a, g, m, t) => { ana ??= ANA[a]; gama ??= GAMA[g]; mat ??= MAT[m]; tam ??= t; };
  const colr = sirali.flatMap(o => o.oz.filter(k => k.t === "colr")), tur = k => String.fromCharCode(...b.subarray(k.p, k.p + 4));
  for (const k of colr) if (tur(k) === "nclx") al(oku(b, k.p + 4, 2), oku(b, k.p + 6, 2), oku(b, k.p + 8, 2), !!(b[k.p + 10] >> 7));
  for (const k of colr) if (/prof|rICC/.test(tur(k))) { // renk profilinin kırmızısı hangi renk uzayı olduğunu söyler; iPhone Display P3 kullanır
    const q = k.p + 4; for (let i = 0, n = Math.min(100, oku(b, q + 128, 4)); i < n; i++) if (oku(b, q + 132 + i * 12, 4) === 0x7258595A) { const x = oku(b, q + oku(b, q + 136 + i * 12, 4) + 8, 4) / 65536; ana ??= x > .64 ? "bt2020" : x > .48 ? "smpte432" : "bt709"; gama ??= "iec61966-2-1"; } }
  if (hvcC) { let p = hvcC.p + 23; for (let n = b[p - 1]; n--;) { const t = b[p] & 63; let c = oku(b, p + 1, 2); p += 3; while (c--) { const L = oku(b, p, 2); if (t === 33) { const v = spsRenk(b.subarray(p + 2, p + 2 + L)); if (v) al(...v); } p += 2 + L; } } al(1, 13, 6, false); } // hiçbir yerde yazmıyorsa H.265'in ve HEIF'in kendi varsayılanı
  return { ...(ana ? { primaries: ana } : {}), ...(gama ? { transfer: gama } : {}), ...(mat ? { matrix: mat } : {}), ...(tam != null ? { fullRange: tam } : {}) };
}
// Çözücü dosyada yazan rengi kullanmadıysa kare, doğru renk bilgisiyle yeniden sarılır
async function renkle(f, R) {
  const c = f.colorSpace || {}; if (!f.format || Object.keys(R).every(k => c[k] === R[k])) return f;
  try { const d = new Uint8Array(f.allocationSize()), y = await f.copyTo(d), v = f.visibleRect; const n = new VideoFrame(d, { format: f.format, codedWidth: v.width, codedHeight: v.height, timestamp: f.timestamp, layout: y, colorSpace: { ...c.toJSON?.(), ...R } }); f.close(); return n; } catch { return f; }
}

/* ---------- Çözme ---------- */
function adlar(b, o) {
  const h = ozellik(o, "hvcC"); if (h) {
    const q = h.p, uy = oku(b, q + 2, 4); let ters = 0; for (let i = 0; i < 32; i++) if (uy / 2 ** i & 1) ters += 2 ** (31 - i);
    const ek = [...b.subarray(q + 6, q + 12)]; while (ek.length && !ek.at(-1)) ek.pop();
    const sev = "." + (b[q + 1] & 32 ? "H" : "L") + b[q + 12] + ek.map(v => "." + v.toString(16).toUpperCase()).join(""), pr = b[q + 1] & 31;
    const ad = (p, u) => "hvc1." + ["", "A", "B", "C"][b[q + 1] >> 6] + p + "." + u.toString(16).toUpperCase() + sev;
    // Tek kare profili (3) çoğu cihazda ayrıca yazmaz; aynı dosyayı Main (1) ya da Main 10 (2) çözücü de açar
    return [ad(pr, ters), ...(uy & 0x40000000 ? [ad(1, 6)] : []), ...(uy & 0x20000000 ? [ad(2, 4)] : [])];
  }
  const a = ozellik(o, "av1C"); if (a) { const x = b[a.p + 1], y = b[a.p + 2], bit = y & 64 ? (y & 32 && x >> 5 === 2 ? 12 : 10) : 8; return [`av01.${x >> 5}.${String(x & 31).padStart(2, "0")}${y & 128 ? "H" : "M"}.${String(bit).padStart(2, "0")}`]; }
  throw hata(TUHAF);
}
async function cozucu(b, o, R) {
  if (typeof VideoDecoder === "undefined") throw hata(YOK); const h = ozellik(o, "hvcC"), [w, y] = boyu(b, o) || [512, 512];
  for (const codec of adlar(b, o)) for (const renk of [R, null]) { const k = { codec, codedWidth: w, codedHeight: y, ...(h ? { description: b.slice(h.p, h.son) } : {}), ...(renk && Object.keys(renk).length ? { colorSpace: renk } : {}) }; try { if ((await VideoDecoder.isConfigSupported(k)).supported) return k; } catch { /* sıradaki ad denenir */ } }
  throw hata(h ? YOK : TUHAF);
}
// Parçaları çözer; her kare gelir gelmez çizilip bırakılır, büyük fotoğrafta bellek dolmaz
async function parcala(b, l, R, ciz) {
  if (l[0].tur === "jpeg") { for (const [i, o] of l.entries()) { const m = await createImageBitmap(new Blob([veri(b, o)], { type: "image/jpeg" })); ciz(m, i); m.close(); } return; }
  const kod = o => ozellik(o, "hvcC") || ozellik(o, "av1C"), ayni = (p, q) => p === q || (p && q && p.son - p.p === q.son - q.p && b.subarray(p.p, p.son).every((v, i) => v === b[q.p + i]));
  let bas = 0; while (bas < l.length) { let son = bas + 1; while (son < l.length && ayni(kod(l[bas]), kod(l[son]))) son++;
    const k = await cozucu(b, l[bas], R), is = []; let bekle = null, bitti, red, gelen = 0; const olay = new Promise((ok, no) => { bitti = ok; red = no; }), kur = () => { clearTimeout(bekle); bekle = setTimeout(() => red(hata(BOZUK)), 12000); };
    const d = new VideoDecoder({ output: f => { gelen++; kur(); is.push(renkle(f, R).then(f => { try { ciz(f, f.timestamp); } finally { f.close(); } })); }, error: e => { console.warn("heic", e); red(hata(BOZUK)); } });
    try { d.configure(k); kur(); (async () => { for (let i = bas; i < son; i++) { while (d.decodeQueueSize > 12) await Promise.race([new Promise(r => setTimeout(r, 30)), new Promise(r => d.addEventListener?.("dequeue", r, { once: true }))]); if (d.state === "closed") return; d.decode(new EncodedVideoChunk({ type: "key", timestamp: i, data: veri(b, l[i]) })); } await d.flush(); await Promise.all(is); bitti(); })().catch(e => red(e.message === BOZUK ? e : hata(BOZUK)));
      await olay; if (gelen < son - bas) throw hata(BOZUK); }
    finally { clearTimeout(bekle); if (d.state !== "closed") d.close(); } bas = son; }
}

// enCok: piksel sınırı, kenar: en uzun kenar sınırı. Büyük fotoğraf hiç tam boy tutulmaz, parçalar küçülerek yerleşir.
export const ac = (...a) => acic(...a).catch(e => { if (e.sade) throw e; console.warn("heic", e); throw hata(BOZUK); });
async function acic(blob, enCok = 32e6, kenar = 16384) {
  const b = new Uint8Array(await blob.arrayBuffer()), D = coz(b); let o = D.oge.get(D.ana), n = 0; if (!o) throw hata(BOZUK); const don = [o];
  while (o.tur === "iden" && n++ < 4) { o = D.oge.get(D.ref.get("dimg" + o.id)?.[0]); if (!o) throw hata(BOZUK); don.unshift(o); }
  let W, H, C = 1, l = [o];
  if (o.tur === "grid") { const g = veri(b, o), u = g[1] & 1 ? 4 : 2, sat = g[2] + 1; C = g[3] + 1; W = oku(g, 4, u); H = oku(g, 4 + u, u); l = (D.ref.get("dimg" + o.id) || []).map(i => D.oge.get(i)); if (l.length < sat * C || l.some(q => !q)) throw hata(BOZUK); l.length = sat * C; }
  if (!["hvc1", "hev1", "av01", "jpeg"].includes(l[0].tur)) throw hata(TUHAF);
  const [tw, th] = boyu(b, l[0]) || [W, H]; if (l === undefined || !tw || !th) throw hata(BOZUK); W ??= tw; H ??= th; if (W * H > 4e8 || !W || !H || W > tw * C || H > th * (l.length / C)) throw hata(BOZUK);
  // Dönüş: kareler doğrudan dönmüş yerine çizilir, ikinci bir büyük kopya gerekmez
  const k = Math.min(1, kenar / Math.max(W, H), Math.sqrt(enCok / (W * H))), pw = k < 1 ? Math.max(1, Math.floor(tw * k)) : tw, ph = k < 1 ? Math.max(1, Math.floor(th * k)) : th; let w = k < 1 ? Math.max(1, Math.round(W * pw / tw)) : W, h = k < 1 ? Math.max(1, Math.round(H * ph / th)) : H, m = new DOMMatrix();
  for (const q of don) for (const z of q.oz) {
    const s = (a, c, d, e, x, y) => m = new DOMMatrix([a, c, d, e, x, y]).multiply(m);
    if (z.t === "irot") for (let i = b[z.p] & 3; i--;) { s(0, -1, 1, 0, 0, w); [w, h] = [h, w]; } // saatin tersine çeyrek dönüş
    if (z.t === "imir") b[z.p] & 1 ? s(-1, 0, 0, 1, w, 0) : s(1, 0, 0, -1, 0, h);
    if (z.t === "clap") { const v = [0, 1, 2, 3].map(i => (oku(b, z.p + i * 8, 4) | 0) / (oku(b, z.p + i * 8 + 4, 4) || 1)), kx = pw / tw, ky = ph / th, cw = Math.round(v[0] * kx), ch = Math.round(v[1] * ky); if (cw > 0 && ch > 0 && cw <= w && ch <= h) { s(1, 0, 0, 1, -Math.round((w - cw) / 2 + v[2] * kx), -Math.round((h - ch) / 2 + v[3] * ky)); w = cw; h = ch; } }
  }
  const c = new OffscreenCanvas(w, h), x = c.getContext("2d"); if (!x) throw hata("Bu fotoğraf için bellek yetmedi. Açık uygulamaları kapatıp yeniden dene."); x.imageSmoothingQuality = "high"; x.setTransform(m);
  await parcala(b, l, renkBul(b, [D.oge.get(D.ana), o, l[0]], ozellik(l[0], "hvcC")), (f, i) => x.drawImage(f, i % C * pw, (i / C | 0) * ph, pw, ph));
  const e = [...D.oge.values()].find(q => q.tur === "Exif"); let exif = null; if (e) try { const v = veri(b, e); exif = v.slice(4 + oku(v, 0, 4)); } catch { /* tarih olmadan da açılır */ }
  return { bmp: c.transferToImageBitmap(), kucuk: k < 1, exif };
}
