"use strict";
// Eski fotoğraf onarma: solmayı düzeltir, ince beyaz çizikleri bulup çevresinden doldurur. Model indirmez.
const AracEski = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, luma = (r, g, b) => r * .299 + g * .587 + b * .114;
  const make = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; return [c, x]; };
  const small = (src, n) => { const k = Math.min(1, n / Math.max(src.width, src.height)); let w = src.width, h = src.height, s = src; while (w * k < w / 2.2 && w > src.width * k * 2.2) { const [c, x] = make(w /= 2, h /= 2); x.drawImage(s, 0, 0, c.width, c.height); s = c; } const [c, x] = make(src.width * k, src.height * k); x.drawImage(s, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height); };
  const mid = a => a.length ? a.sort((p, q) => p - q)[a.length >> 1] : 0;

  /* ---- Solma ---- */
  // Her rengin en koyu ve en açık ucu ölçülür. Uçlar zaten yerindeyse null döner, fotoğrafa dokunulmaz.
  function solma(c) {
    const { data: D, width: w, height: h } = small(c, 320), n = w * h, H = [0, 1, 2, 3].map(() => new Uint32Array(256));
    for (let i = 0; i < D.length; i += 4) { for (let j = 0; j < 3; j++) H[j][D[i + j]]++; H[3][luma(D[i], D[i + 1], D[i + 2]) | 0]++; }
    const at = (H, q) => { let s = 0; for (let i = 0; i < 256; i++) if ((s += H[i]) >= n * q) return i; return 255; }, lo = at(H[3], .005), hi = at(H[3], .995), az = clamp((225 - (hi - lo)) / 60, 0, 1);
    if (az < .12 || hi - lo < 24) return null; // aralık yeterince geniş, ya da resim düz renk
    const L = [0, 1, 2].map(j => { // renk kayması da uçlardan düzelir, ama gerçek renk silinmesin diye sınırlı
      const a = lo + clamp(at(H[j], .005) - lo, -28, 28) * az, b = hi + clamp(at(H[j], .995) - hi, -34, 34) * az, k = clamp(233 / Math.max(1, b - a), 1, 2.6); return { a, k, b }; });
    const orta = clamp((at(H[3], .5) - lo) / (hi - lo), .02, .98), g = clamp(Math.log(clamp(orta, .36, .56)) / Math.log(orta), .8, 1.35), guc = .92 * az + .08 * Math.min(1, az * 2);
    return L.map(({ a, k }) => Uint8ClampedArray.from({ length: 256 }, (_, v) => { const t = clamp(((v - a) * k + 9) / 251, 0, 1), y = 255 * t ** g; return v + (y - v) * guc; }));
  }
  function boya(c, T) { const x = c.getContext("2d", { willReadFrequently: true }); for (let y = 0; y < c.height; y += 512) { const id = x.getImageData(0, y, c.width, Math.min(512, c.height - y)), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i] = T[0][d[i]]; d[i + 1] = T[1][d[i + 1]]; d[i + 2] = T[2][d[i + 2]]; } x.putImageData(id, 0, y); } }

  /* ---- Çizik bulma ---- */
  // Çizik: iki yanından belirgin açık, ince, düz, uçları boşta biten ve çevresinde benzeri olmayan iz.
  // Saç, bıyık, yazı, korkuluk ve pencere çıtası bu sınamalardan birinde takılır. Koyu ize hiç dokunulmaz: direk, tel ve kaş koyudur.
  function bul(c, yuzler = []) {
    const { data: D, width: w, height: h } = small(c, 1600), n = w * h, M = Math.max(w, h), Y = new Float32Array(n); for (let i = 0; i < n; i++) Y[i] = luma(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]);
    if (M < 700) return []; // küçük resimde çizik ile çıta, yol çizgisi ayırt edilemez, dokunulmaz
    const hist = new Uint32Array(256); for (const v of Y) hist[v | 0]++; let s = 0, ak = 255; while (ak > 0 && (s += hist[ak]) < n * .01) ak--; // kâğıt beyazı: çizikte boya kalkar, altından kâğıt görünür
    const R = 5, YON = [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]].map(([a, b]) => { const k = R / Math.hypot(a, b), p = Math.round(a * k), q = Math.round(b * k); return q * w + p; });
    let gr = 0, gn = 0; for (let y = 1; y < h - 1; y += 3) for (let x = 1 + y % 5; x < w - 1; x += 5) { const i = y * w + x; gr += Math.abs(Y[i] - (Y[i - 1] + Y[i + 1] + Y[i - w] + Y[i + w]) / 4); gn++; }
    const kum = gr / Math.max(1, gn), T = Math.max(13, kum * 3.2), on = new Uint8Array(n);
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) { const i = y * w + x, v = Y[i]; if (v < ak * .9) continue; for (const o of YON) if (v - Math.max(Y[i - o], Y[i + o]) > T) { on[i] = 1; break; } }
    const yogun = AI.box(Float32Array.from(on), w, h, Math.round(M * .014)); // çevredeki benzer izlerin yoğunluğu
    const gor = new Uint8Array(n), st = new Int32Array(n), al = [];
    for (let i0 = 0; i0 < n; i0++) { if (!on[i0] || gor[i0]) continue; let q = 0, top = 0; st[top++] = i0; gor[i0] = 1;
      while (q < top) { const i = st[q++], x = i % w; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, j = i + dy * w + dx; if (X < 0 || X >= w || j < 0 || j >= n || gor[j] || !on[j]) continue; gor[j] = 1; st[top++] = j; } }
      if (top < M * .02) continue; const a = st.slice(0, top); let mx = 0, my = 0; for (const i of a) { mx += i % w; my += i / w | 0; } mx /= top; my /= top;
      let xx = 0, yy = 0, xy = 0; for (const i of a) { const X = i % w - mx, Z = (i / w | 0) - my; xx += X * X; yy += Z * Z; xy += X * Z; } const an = .5 * Math.atan2(2 * xy, xx - yy), u = [Math.cos(an), Math.sin(an)], v = [-u[1], u[0]];
      let t0 = 1e9, t1 = -1e9; const P = a => { const X = a % w - mx, Z = (a / w | 0) - my; return [X * u[0] + Z * u[1], X * v[0] + Z * v[1]]; }; for (const i of a) { const [t] = P(i); if (t < t0) t0 = t; if (t > t1) t1 = t; }
      const boy = t1 - t0 + 1, kalin = top / boy; if (boy < Math.max(45, M * .055) || kalin > 6.5 || boy / kalin < 9) continue;
      // Eğrilik: çizik boyunca orta çizgi ikinci derece eğriyle çok iyi örtüşmeli
      const K = Math.min(48, Math.max(8, boy / 5 | 0)), orta = Array.from({ length: K }, () => []); for (const i of a) { const [t, z] = P(i); orta[Math.min(K - 1, (t - t0) / boy * K | 0)].push(z); }
      const dolu = orta.filter(l => l.length).length / K; if (dolu < .72) continue; const pts = orta.map((l, k) => l.length ? [(k + .5) / K * 2 - 1, mid(l)] : null).filter(Boolean);
      let S = [0, 0, 0, 0, 0], B = [0, 0, 0]; for (const [t, z] of pts) { let p = 1; for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) B[k] += p * z; p *= t; } }
      const det = (a, b, c, d, e, f, g, h, i) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g), d0 = det(S[0], S[1], S[2], S[1], S[2], S[3], S[2], S[3], S[4]) || 1, C = [det(B[0], S[1], S[2], B[1], S[2], S[3], B[2], S[3], S[4]) / d0, det(S[0], B[0], S[2], S[1], B[1], S[3], S[2], B[2], S[4]) / d0, det(S[0], S[1], B[0], S[1], S[2], B[1], S[2], S[3], B[2]) / d0];
      const yol = t => { const e = (t - t0) / boy * 2 - 1; return C[0] + C[1] * e + C[2] * e * e; }, sapma = Math.sqrt(pts.reduce((s, [t, z]) => s + (z - C[0] - C[1] * t - C[2] * t * t) ** 2, 0) / pts.length); if (sapma > 1.1 + boy * .004 || Math.abs(C[2]) > boy * .14) continue;
      const yer = (t, z) => { const X = Math.round(mx + t * u[0] + z * v[0]), Z = Math.round(my + t * u[1] + z * v[1]); return X < 0 || Z < 0 || X >= w || Z >= h ? -1 : Z * w + X; }, oku = (t, z) => { const i = yer(t, z); return i < 0 ? -1 : Y[i]; }, ic = [], fark = [], zemin = [], kat = q => (a => a[Math.min(a.length - 1, a.length * q | 0)]);
      let iyi = 0, say = 0, keskin = 0; for (let k = 1; k < K; k++) { const t = t0 + boy * k / K, z = yol(t), e = kalin / 2 + 3; let m = -1; for (let q = -2; q <= 2; q++) m = Math.max(m, oku(t, z + q)); const l = (oku(t, z - e) + oku(t, z - e - 2)) / 2, r = (oku(t, z + e) + oku(t, z + e + 2)) / 2; if (l < 0 || r < 0 || m < 0) continue; say++; ic.push(m); fark.push(l - r); zemin.push((l + r) / 2); if (m - Math.max(l, r) > T * .6) iyi++; const y = kalin / 2 + 1.6; if (Math.max(oku(t, z - y), oku(t, z + y)) - Math.max(l, r) < (m - Math.max(l, r)) * .45) keskin++; }
      if (say < 6 || iyi / say < .7 || keskin / say < .6) continue; ic.sort((p, q) => p - q); const parlak = mid(ic), kont = parlak - mid([...zemin]); if (kont < Math.max(30, kum * 5) || parlak < ak * .97) continue;
      if (kat(.9)(ic) - kat(.12)(ic) > Math.max(9, kont * .16)) continue; // çizik boyunca hep aynı beyazdır; ahşap, su parıltısı ve kumaş dalgalanır
      if (Math.abs(mid(fark)) > Math.max(9, kont * .3)) continue; // iki yanı birbirine benzemeli, yoksa nesnenin kenarıdır
      const say2 = orta.slice(1, -1).map(l => l.length).sort((p, q) => p - q); if (kat(.9)(say2) > Math.max(4, kat(.2)(say2) * 2.4)) continue; // kalınlığı da değişmemeli
      // Uçlar boşta bitmeli ya da fotoğrafın kenarına varmalı. Çerçeveye, korkuluğa bağlanan çizgi nesnedir.
      let uc = 0, bag = 0; for (const [t, y] of [[t0, -1], [t1, 1]]) { const z = yol(t); let ak2 = 0, dis = false; for (const d of [5, 8, 11]) { let en = 0; for (let q = -4; q <= 4; q++) { const i = yer(t + y * d, z + q); if (i < 0) dis = true; else if (Y[i] > parlak - kont * .25) en = 1; } ak2 += en; } if (dis) uc += .5; else ak2 > 1 ? bag++ : uc++; }
      if (bag || (uc === 1 && boy < M * .3)) continue;
      const eg = Math.abs(((an * 180 / Math.PI) % 90 + 90) % 90), dik = Math.min(eg, 90 - eg); if (dik < 4 && boy < M * .14) continue; // kısa ve tam yatay ya da dikey iz: çıta, çizgi, yazı
      // Yalnız mı: çevrede başka ince açık izler varsa saç, tel örgü ya da yazıdır. Çok uzun izde aranmaz.
      let cev = 0; const pay = kalin / (2 * Math.round(M * .014) + 1); for (const i of a) cev += yogun[i]; cev /= top; if (cev > pay * 2.1 + .012 && boy < M * .22) continue;
      if (yuzler.some(f => { const fx = f.x * w - f.w * w * .2, fy = f.y * h - f.h * h * .35, fw = f.w * w * 1.4, fh = f.h * h * 1.6; let ic = 0; for (const i of a) { const X = i % w, Z = i / w | 0; if (X > fx && X < fx + fw && Z > fy && Z < fy + fh) ic++; } return ic > top * .55; })) continue; // yüzün içinde kalan iz saç teli, gözlük ya da parıltı olabilir
      al.push({ a, u, v, mx, my, t0, t1, yol, kalin, boy, w, h, kont: Math.round(kont) });
    }
    return al;
  }
  /* ---- Doldurma ---- */
  // Her çizik pikseli sekiz yöndeki sağlam komşuların aynadaki karşılığıyla dolar; en yakın olan ağır basar. Doku ve kum böylece korunur.
  function doldur(c, l) {
    const x = c.getContext("2d", { willReadFrequently: true });
    for (const q of l) {
      const k = c.width / q.w, e = q.kalin / 2 + 1.6, pay = Math.ceil((e + 14) * k), at = (t, z) => [(q.mx + t * q.u[0] + z * q.v[0] + .5) * k, (q.my + t * q.u[1] + z * q.v[1] + .5) * k], N = Math.max(4, q.boy / 60 | 0);
      for (let s = 0; s < N; s++) { // parça parça: uzun çizikte bütün resim belleğe alınmasın
        const a = q.t0 - 3 + (q.boy + 5) * s / N, b = q.t0 - 3 + (q.boy + 5) * (s + 1) / N, P = [at(a, q.yol(a)), at((a + b) / 2, q.yol((a + b) / 2)), at(b, q.yol(b))], l0 = clamp(Math.floor(Math.min(...P.map(p => p[0]))) - pay, 0, c.width), t0 = clamp(Math.floor(Math.min(...P.map(p => p[1]))) - pay, 0, c.height), W = clamp(Math.ceil(Math.max(...P.map(p => p[0]))) + pay, 0, c.width) - l0, H = clamp(Math.ceil(Math.max(...P.map(p => p[1]))) + pay, 0, c.height) - t0; if (W < 3 || H < 3) continue;
        const id = x.getImageData(l0, t0, W, H), d = id.data, o = Uint8ClampedArray.from(d), m = new Float32Array(W * H), bu = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) { const gx = (l0 + X + .5) / k - .5 - q.mx, gy = (t0 + y + .5) / k - .5 - q.my, t = gx * q.u[0] + gy * q.u[1], z = Math.abs(gx * q.v[0] + gy * q.v[1] - q.yol(clamp(t, q.t0, q.t1))); if (t < q.t0 - 3 || t > q.t1 + 3) continue; m[y * W + X] = clamp((e - z) / .9, 0, 1); bu[y * W + X] = t >= a && t < b ? 1 : 0; }
        const YN = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]], en = Math.ceil(e * 6 * k);
        for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) { const i = y * W + X, g = m[i]; if (!g || !bu[i]) continue; let ag = 0; const r = [0, 0, 0];
          for (const [dx, dy] of YN) { let n = 1, xx = X + dx, yy = y + dy; while (n < en && xx >= 0 && yy >= 0 && xx < W && yy < H && m[yy * W + xx] > 0) { n++; xx += dx; yy += dy; } if (n >= en || xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            let px = X + dx * (2 * n - 1), py = y + dy * (2 * n - 1); if (px < 0 || py < 0 || px >= W || py >= H || m[py * W + px] > 0) { px = xx; py = yy; } const j = (py * W + px) * 4, u = (dx && dy ? .5 : 1) / n ** 3; ag += u; for (let c = 0; c < 3; c++) r[c] += o[j + c] * u; }
          if (ag) for (let c = 0; c < 3; c++) d[i * 4 + c] = o[i * 4 + c] + (r[c] / ag - o[i * 4 + c]) * g; }
        x.putImageData(id, l0, t0);
      }
    }
  }
  // c yerinde değişir. Dönen: {soldu, cizik}
  function onar(c, { cizik = true, yuzler = [] } = {}) {
    const l = cizik ? bul(c, yuzler) : []; if (l.length) doldur(c, l); const T = solma(c); if (T) boya(c, T); return { soldu: !!T, cizik: l.length };
  }
  return { onar, bul, solma, doldur };
})();
