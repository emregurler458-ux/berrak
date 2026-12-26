// Paylaşım araçları: yana kayan gönderi, fotoğraf şeridi, eski dijital makine. Hepsi cihazda çalışır.
const AracPaylas = (() => {
  "use strict";
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const make = (w, h, read) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const x = c.getContext("2d", read ? { willReadFrequently: true } : undefined); x.imageSmoothingQuality = "high"; return [c, x]; };
  const free = c => { c.width = c.height = 1; }; // iPhone kanvas belleğini geç bırakıyor

  /* ---- Yana kayan gönderi: tek geniş resim, yan yana n eşit kare ---- */
  function kaydir(src, n, W, H, dolgu) {
    n = clamp(Math.round(+n) || 2, 2, 5); const tum = AracFoto.fit(src, W * n, H, dolgu ? "blur" : "crop"), l = [];
    for (let i = 0; i < n; i++) { const [c, x] = make(W, H); x.drawImage(tum, i * W, 0, W, H, 0, 0, W, H); l.push(c); }
    free(tum); return l;
  }

  /* ---- Fotoğraf şeridi: kabinde çekilmiş gibi alt alta ---- */
  const KAGIT = { beyaz: ["#fdfcfa", "#2c2a30"], pembe: ["#f5c2ca", "#4d1624"], siyah: ["#1c1a1b", "#f7f2ee"] };
  function serit(l, { kagit = "beyaz", gri = false, not = "" } = {}) {
    const [zemin, yazi] = KAGIT[kagit] || KAGIT.beyaz, w = 960, h = 720, m = 66, g = 34, alt = 190, W = w + 2 * m, H = m + l.length * (h + g) - g + alt, [c, x] = make(W, H);
    x.fillStyle = zemin; x.fillRect(0, 0, W, H);
    l.forEach((b, i) => { const k = Math.max(w / b.width, h / b.height), sw = w / k, sh = h / k; x.drawImage(b, (b.width - sw) / 2, (b.height - sh) * .32, sw, sh, m, m + i * (h + g), w, h); }); // dik fotoğrafta yüz çoğunlukla üst yarıdadır
    if (gri) for (let i = 0; i < l.length; i++) { const d = x.getImageData(m, m + i * (h + g), w, h), p = d.data; for (let q = 0; q < p.length; q += 4) { const v = (p[q] * .3 + p[q + 1] * .59 + p[q + 2] * .11) / 255, s = clamp(v + (v - .5) * .22 * (1 - Math.abs(2 * v - 1)), 0, 1) * 255; p[q] = Math.min(255, s * 1.01 + 2); p[q + 1] = s; p[q + 2] = s * .985; } x.putImageData(d, m, m + i * (h + g)); }
    not = String(not).replace(/\s+/g, " ").trim();
    if (not) { let f = 74; const yaz = () => { x.font = `${f}px Georgia, 'Noto Serif', serif`; }; yaz(); const t = x.measureText(not).width; if (t > w) { f = f * w / t * .99; yaz(); } x.fillStyle = yazi; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(not, W / 2, H - alt / 2 - 4, w); }
    return c;
  }

  /* ---- Eski dijital makine ---- */
  // Tarih, eski makinelerdeki gibi yedi çizgili rakamlarla yazılır
  const PARCA = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g" };
  function rakam(x, s, h) { // toplam genişliği döndürür, x verilirse çizer
    const w = h * .52, k = h * .11, a = h * .2; let p = 0;
    const cizgi = (x1, y1, x2, y2) => { x.beginPath(); x.moveTo(p + x1, y1); x.lineTo(p + x2, y2); x.stroke(); };
    for (const r of s) {
      if (r === " ") { p += w * .7; continue; }
      if (r === "'" || r === ".") { if (x) { x.lineWidth = k; r === "'" ? cizgi(k, 0, k * .6, h * .2) : cizgi(k * .5, h, k * .6, h); } p += k * 1.4 + a * .5; continue; }
      if (x) { x.lineWidth = k; const e = k * .55, o = h / 2, L = { a: [e, 0, w - e, 0], b: [w, e, w, o - e], c: [w, o + e, w, h - e], d: [e, h, w - e, h], e: [0, o + e, 0, h - e], f: [0, e, 0, o - e], g: [e, o, w - e, o] }; for (const q of PARCA[r] || "") cizgi(...L[q]); }
      p += w + a;
    }
    return p - a;
  }
  const AYLAR = ["oca", "şub", "mar", "nis", "may", "haz", "tem", "ağu", "eyl", "eki", "kas", "ara"], DUZ = { sub: "şub", agu: "ağu" };
  // 26/12/2026, 26,12,2026 ve 26 Aralık 2026 de okunur
  const tarihSade = s => String(s || "").toLocaleLowerCase("tr").replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, " ").replace(/[a-zçğıöşü]+/g, a => { a = a.slice(0, 3); const n = AYLAR.indexOf(DUZ[a] || a); return n < 0 ? "" : " " + String(n + 1).padStart(2, "0") + " "; }).replace(/[/,:]/g, ".").replace(/[’‘`´]/g, "'").replace(/[–—]/g, "-").replace(/[^0-9 '.\-]/g, "").replace(/\s+/g, " ").trim().slice(0, 12);
  const bugun = (d = new Date()) => [d.getDate(), d.getMonth() + 1].map(v => String(v).padStart(2, "0")).join(" ") + " '" + String(d.getFullYear() % 100).padStart(2, "0");
  function dijital(src, { flas = true, tarih = "" } = {}) {
    const k = Math.min(1, 2048 / Math.max(src.width, src.height)), W = Math.max(1, Math.round(src.width * k)), H = Math.max(1, Math.round(src.height * k)), [c, x] = make(W, H, true);
    // Küçük algılayıcı: ayrıntı biraz yumuşar
    const [y, yx] = make(W * .62, H * .62); yx.drawImage(src, 0, 0, y.width, y.height); x.drawImage(src, 0, 0, W, H); x.globalAlpha = .55; x.drawImage(y, 0, 0, W, H); x.globalAlpha = 1; free(y);
    const im = x.getImageData(0, 0, W, H), p = im.data, R = Math.hypot(W, H) / 2, egri = new Float32Array(256); let t = 2463534242;
    for (let i = 0; i < 256; i++) { const v = i / 255; egri[i] = clamp(v * 1.06 + (v - .5) * .16 * (1 - Math.abs(2 * v - 1)) - .012, 0, 1.2) * 255; }
    for (let j = 0, q = 0; j < H; j++) for (let i = 0; i < W; i++, q += 4) {
      const u = (i - W / 2) / R, v = (j - H * .47) / R, r2 = u * u + v * v, isik = flas ? 1.27 - .78 * Math.min(1, r2 * 1.15) : 1.03 - .2 * r2;
      let r = egri[p[q]] * isik, g = egri[p[q + 1]] * isik, b = egri[p[q + 2]] * isik; const l = r * .3 + g * .59 + b * .11, n = Math.max(0, 1 - l / 255);
      r = l + (r - l) * 1.12 + 3 - n * 5; g = l + (g - l) * 1.12 + n * 2; b = l + (b - l) * 1.12 + n * 9 - 2; // gölge soğuk, açık yer hafif sıcak
      t ^= t << 13; t ^= t >>> 17; t ^= t << 5; const kum = ((t & 255) + (t >>> 8 & 255) - 255) / 255, renk = ((t >>> 16 & 255) - 127) / 127, a = 4 + n * 13;
      p[q] = r + kum * a + renk * n * 5; p[q + 1] = g + kum * a; p[q + 2] = b + kum * a - renk * n * 6;
    }
    x.putImageData(im, 0, 0); tarih = tarihSade(tarih);
    if (tarih) {
      const h = Math.max(8, Math.min(W, H) * .042), w = rakam(null, tarih, h), e = Math.min(W, H) * .06; x.save(); x.translate(W - e - w, H - e - h); x.transform(1, 0, -.08, 1, 0, 0); x.lineCap = "round";
      x.shadowColor = "rgba(255,80,10,.9)"; x.shadowBlur = h * .35; x.strokeStyle = "#ff8a2a"; rakam(x, tarih, h); x.shadowBlur = 0; x.strokeStyle = "#ffb25a"; x.globalAlpha = .55; rakam(x, tarih, h); x.restore();
    }
    return c;
  }
  return { kaydir, serit, dijital, bugun, tarihSade };
})();
