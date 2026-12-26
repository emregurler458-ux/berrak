"use strict";
// Nesne silmede dolgunun dokusu. Model 512 piksellik kaba bir dolgu verir; büyük alanda yeri yumuşak ve kumsuz kalır.
// Burada dolgu yol gösterir: çevredeki gerçek dokudan ona ve birbirine en iyi uyan parçalar seçilir, dikişsiz birleştirilir, kum ve ince ayrıntı tam boyda gelir.
// ai.js bunu ayrı işçide çalıştırır, sayfa donmaz. Rastgelelik sabit: aynı fotoğraf hep aynı sonucu verir.
const DOKU = (() => {
  // Alan ortalamasıyla küçültür: d (RGBA) -> 3 kanallı kayan nokta
  function indir(d, W, H, w, h) {
    const o = new Float32Array(w * h * 3), X = new Int32Array(w + 1), Y = new Int32Array(h + 1); for (let i = 0; i <= w; i++) X[i] = Math.round(i * W / w); for (let i = 0; i <= h; i++) Y[i] = Math.round(i * H / h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = Math.min(X[x], W - 1), b = Math.max(a + 1, X[x + 1]), c = Math.min(Y[y], H - 1), e = Math.max(c + 1, Y[y + 1]); let r = 0, g = 0, u = 0; for (let j = c; j < e; j++) for (let i = (j * W + a) * 4, s = (j * W + b) * 4; i < s; i += 4) { r += d[i]; g += d[i + 1]; u += d[i + 2]; } const n = (b - a) * (e - c), q = (y * w + x) * 3; o[q] = r / n; o[q + 1] = g / n; o[q + 2] = u / n; }
    return o;
  }
  const yari = (a, w, h) => { const W = w + 1 >> 1, H = h + 1 >> 1, o = new Float32Array(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const x1 = Math.min(w - 1, 2 * x + 1), y1 = Math.min(h - 1, 2 * y + 1); for (let c = 0; c < 3; c++) o[(y * W + x) * 3 + c] = (a[(2 * y * w + 2 * x) * 3 + c] + a[(2 * y * w + x1) * 3 + c] + a[(y1 * w + 2 * x) * 3 + c] + a[(y1 * w + x1) * 3 + c]) / 4; } return { a: o, w: W, h: H }; };
  // 1-2-1 yumuşatma: büyütünce kareler belli olmasın
  const yumusat = (a, w, h) => { const t = new Float32Array(a.length), o = new Float32Array(a.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3, l = x ? i - 3 : i, r = x < w - 1 ? i + 3 : i; for (let c = 0; c < 3; c++) t[i + c] = (a[l + c] + 2 * a[i + c] + a[r + c]) / 4; } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3, u = y ? i - w * 3 : i, d = y < h - 1 ? i + w * 3 : i; for (let c = 0; c < 3; c++) o[i + c] = (t[u + c] + 2 * t[i + c] + t[d + c]) / 4; } return o; };
  // px: silinen yerin çevresi (W x H, RGBA). kaba: modelin çıktısı (N x N, RGBA). delik: silinecek yer (N x N, 0/1). yumus: birleşme payı (N x N, 0..1)
  // Döner: {x, y, w, h, d}: px içindeki yeri ve saydam kenarlı RGBA yama
  function doku(px, W, H, kaba, delik, yumus, N) {
    let tohum = 7; const rnd = () => { tohum = tohum + 0x6D2B79F5 | 0; let t = Math.imul(tohum ^ tohum >>> 15, 1 | tohum); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    // Çalışma boyları: 0 = en çok 512, sonra her biri yarısı
    const uz = Math.max(W, H), k0 = Math.min(1, N / uz), w0 = Math.max(8, Math.round(W * k0)), h0 = Math.max(8, Math.round(H * k0)), L = [{ a: indir(px, W, H, w0, h0), w: w0, h: h0 }], K = [{ a: indir(kaba, N, N, w0, h0), w: w0, h: h0 }], D = [new Uint8Array(w0 * h0)];
    for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) D[0][y * w0 + x] = delik[Math.min(N - 1, (y + .5) * N / h0 | 0) * N + Math.min(N - 1, (x + .5) * N / w0 | 0)] ? 1 : 0;
    { const a = L[0].a, b = K[0].a, m = D[0]; for (let i = 0; i < m.length; i++) if (!m[i]) for (let c = 0; c < 3; c++) b[i * 3 + c] = a[i * 3 + c]; } // deliğin dışı fotoğrafın kendisi
    // Kaynakta delik hiç yok sayılır: deliğe dolgu konur, kenardan nesnenin rengi sızmaz
    const S0 = L[0].a.slice(); for (let i = 0; i < D[0].length; i++) if (D[0][i]) for (let c = 0; c < 3; c++) S0[i * 3 + c] = K[0].a[i * 3 + c]; L[0].a = S0;
    for (let l = 1; l < 3; l++) { const p = L[l - 1], q = K[l - 1]; L.push(yari(p.a, p.w, p.h)); K.push(yari(q.a, q.w, q.h)); const { w, h } = L[l], m = new Uint8Array(w * h); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (D[l - 1][y * p.w + x]) m[(y >> 1) * w + (x >> 1)] = 1; D.push(m); }
    // --- 1. Parça seçimi: önce küçük boyda (128) çevrenin tamamına bakılır, sonra iki kat büyüğünde ince ayarlanır.
    const { w, h } = L[2], m = D[2]; let x0 = w, x1 = -1, y0 = h, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } if (x1 < 0) return null;
    const adim = Math.max(2, Math.min(6, Math.round(Math.max(x1 - x0, y1 - y0) / 9))), nx = Math.ceil((x1 - x0 + 1) / adim) + 1, ny = Math.ceil((y1 - y0 + 1) / adim) + 1, I = { nx, ny, ox: new Int32Array(nx * ny), oy: new Int32Array(nx * ny), tamam: new Uint8Array(nx * ny), sira: null };
    if (!sec(L[2], K[2], m, x0, y0, adim, I, rnd, true)) return null;
    for (let t = 0; t < nx * ny; t++) { I.ox[t] *= 2; I.oy[t] *= 2; } if (!sec(L[1], K[1], D[1], x0 * 2, y0 * 2, adim * 2, I, rnd, false)) return null;
    const a = adim * 2; return birlestir(px, W, H, yumus, N, L, K, D, { w: L[1].w, h: L[1].h, P: a * 2, adim: a, nx, ny, ox: I.ox, oy: I.oy, tamam: I.tamam, bx: i => x0 * 2 - a + i * a, by: j => y0 * 2 - a + j * a, sira: I.sira });
  }
  // Parçalar yarı yarıya örtüşür; her parça bilinen kenara ve komşularına en iyi uyan yerden alınır. Dördüncü kanal dokunun gücüdür: düz yer dokulu yerin yerine geçmesin.
  function sec(p, k, m, x0, y0, adim, I, rnd, ilk) {
    const { w, h } = p, { nx, ny, ox, oy, tamam } = I, P = adim * 2, NP = P * P, bx = i => x0 - adim + i * adim, by = j => y0 - adim + j * adim, dk = 3;
    const dort = (a, d) => { const b = yumusat(yumusat(a, w, h), w, h), g = new Float32Array(w * h * 3), S = new Float32Array(w * h * 4), B = new Float32Array(w * h * 4); for (let i = 0; i < g.length; i += 3) g[i] = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) * d; const q = yumusat(yumusat(g, w, h), w, h); for (let i = 0, j = 0; i < S.length; i += 4, j += 3) { S[i] = a[j]; S[i + 1] = a[j + 1]; S[i + 2] = a[j + 2]; B[i] = b[j]; B[i + 1] = b[j + 1]; B[i + 2] = b[j + 2]; S[i + 3] = B[i + 3] = q[j]; } return [S, B]; };
    const [S, B] = dort(p.a, dk), [, G] = dort(k.a, dk * 1.2);
    const T = new Int32Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += m[y * w + x]; T[(y + 1) * (w + 1) + x + 1] = T[y * (w + 1) + x + 1] + s; } }
    const say = (x, y, u, v) => T[v * (w + 1) + u] - T[y * (w + 1) + u] - T[v * (w + 1) + x] + T[y * (w + 1) + x], uygun = (x, y) => x >= 0 && y >= 0 && x + P <= w && y + P <= h && !say(x, y, x + P, y + P), yer = []; for (let y = 0; y + P <= h; y++) for (let x = y & 1; x + P <= w; x += 2) if (uygun(x, y)) yer.push(y * w + x); if (yer.length < 40) return null; // çevrede örnek alınacak yer yok: model sonucu kalır
    if (ilk) { const uzak = new Float32Array(nx * ny); I.sira = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const t = j * nx + i, x = Math.max(0, bx(i)), y = Math.max(0, by(j)), u = Math.min(w, bx(i) + P), v = Math.min(h, by(j) + P), d = u > x && v > y ? say(x, y, u, v) : 0; if (!d) continue; uzak[t] = d / ((u - x) * (v - y)) * 2 + Math.min(i, j, nx - 1 - i, ny - 1 - j); I.sira.push(t); } I.sira.sort((a, b) => uzak[a] - uzak[b] || a - b); } // dıştan içe
    const sira = I.sira, yon = 15000, tekrar = 300, tavan = 2500, sapka = Float32Array.from({ length: P }, (_, i) => 1 - Math.abs(i + .5 - adim) / adim), satir = []; for (let k = 0; k < 4; k++) for (let v = [0, 2, 1, 3][k]; v < P; v += 4) satir.push(v);
    const tu = new Int32Array(NP), tt = new Float32Array(NP * 4), tw = new Float32Array(NP), gu = new Int32Array(NP), gt = new Float32Array(NP * 4), ga = Math.max(1, adim >> 2); let nt = 0, ng = 0, X = 0, Y = 0, ben = 0, top = 1;
    const hedef = q => { ben = q; const ci = q % nx, cj = q / nx | 0; X = bx(ci); Y = by(cj); nt = ng = 0; top = 0;
      for (const v of satir) { const y = Y + v; if (y < 0 || y >= h) continue; for (let u = v & 1; u < P; u += 2) { const x = X + u; if (x < 0 || x >= w) continue; const p = y * w + x, sw = sapka[u] * sapka[v]; let a = 0, b = 0, c = 0, d = 0, k = 0;
          if (!m[p]) { k = sw * 1.5; a = S[p * 4] * k; b = S[p * 4 + 1] * k; c = S[p * 4 + 2] * k; d = S[p * 4 + 3] * k; }
          else { const di = u < adim ? -1 : 1, dj = v < adim ? -1 : 1; for (let e = 1; e < 4; e++) { const i = ci + (e & 1 ? di : 0), j = cj + (e & 2 ? dj : 0); if (i < 0 || j < 0 || i >= nx || j >= ny) continue; const t = j * nx + i; if (!tamam[t]) continue; const uu = u - (e & 1 ? di * adim : 0), vv = v - (e & 2 ? dj * adim : 0), s = (Math.min(h - 1, y + oy[t]) * w + Math.min(w - 1, x + ox[t])) * 4, f = sapka[uu] * sapka[vv] * sw * 4; a += S[s] * f; b += S[s + 1] * f; c += S[s + 2] * f; d += S[s + 3] * f; k += f; }
            if (!(v % ga) && !((u + (v / ga & 1)) % (2 * ga))) { gu[ng] = (v * w + u) * 4; for (let e = 0; e < 4; e++) gt[ng * 4 + e] = G[p * 4 + e]; ng++; } }
          if (k > .02) { tu[nt] = (v * w + u) * 4; tw[nt] = k; tt[nt * 4] = a / k; tt[nt * 4 + 1] = b / k; tt[nt * 4 + 2] = c / k; tt[nt * 4 + 3] = d / k; nt++; top += k; } } } rg = ng ? 8 * 36 / ng * NP / 576 : 0; bol = top + ng * rg + .001; }; let rg = 0, bol = 1;
    const bedel = (x, y, sinir) => { const o = (y * w + x) * 4; let s = 0; const dy = (y - Y) / h, ek = yon * dy * dy, lim = (sinir - ek) * bol; if (lim <= 0) return Infinity;
      for (let i = 0, n = 0; i < ng; i++, n += 4) { const j = o + gu[i], a = gt[n] - B[j], b = gt[n + 1] - B[j + 1], c = gt[n + 2] - B[j + 2], e = gt[n + 3] - B[j + 3], d = a * a + b * b + c * c + e * e; s += rg * (d < tavan ? d : tavan); if (s > lim) return Infinity; }
      for (let i = 0, n = 0; i < nt; i++, n += 4) { const j = o + tu[i], a = tt[n] - S[j], b = tt[n + 1] - S[j + 1], c = tt[n + 2] - S[j + 2], e = tt[n + 3] - S[j + 3]; s += tw[i] * (a * a + b * b + c * c + e * e); if ((i & 7) === 7 && s > lim) return Infinity; }
      s = s / bol + ek; if (s >= sinir) return Infinity; // aynı yer başka bir parçada kullanıldıysa tekrar belli olur
      for (const t of sira) if (tamam[t] && t !== ben) { if (ox[t] === x - X && oy[t] === y - Y) continue; const u = P - Math.abs(bx(t % nx) + ox[t] - x), v = P - Math.abs(by(t / nx | 0) + oy[t] - y); if (u > 0 && v > 0) s += tekrar * u * v / NP; } return s; };
    const TUR = ilk ? 2 : 1; let en, ex, ey; const dene = (x, y, k) => { if (!uygun(x, y)) return; const s = bedel(x, y, en / k) * k; if (s < en) { en = s; ex = x; ey = y; } };
    for (let tur = 0; tur < TUR; tur++) for (const q of sira) { hedef(q); const i = q % nx, j = q / nx | 0; en = Infinity; ex = X + ox[q]; ey = Y + oy[q];
      if (tamam[q]) dene(ex, ey, 1);
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const u = i + a, v = j + b; if ((a || b) && u >= 0 && v >= 0 && u < nx && v < ny && tamam[v * nx + u]) dene(X + ox[v * nx + u], Y + oy[v * nx + u], .9); }
      if (ilk) for (let n = tur ? tur : rnd() * 3 | 0; n < yer.length; n += 3) dene(yer[n] % w, yer[n] / w | 0, 1);
      for (let r = ilk ? 1 : 2; r >= 1; r--) for (let n = 0; n < 3; n++) { const cx = ex, cy = ey; for (let b = -r; b <= r; b += r) for (let a = -r; a <= r; a += r) if (a || b) dene(cx + a, cy + b, 1); if (cx === ex && cy === ey) break; }
      if (en === Infinity) { ex = yer[0] % w; ey = yer[0] / w | 0; } ox[q] = ex - X; oy[q] = ey - Y; tamam[q] = 1; }
    return true;
  }
  // Küçük boyu tam 512'lik ızgaraya büyütür
  const buyut = (p, w, h) => { if (p.w === w && p.h === h) return p.a; const o = new Float32Array(w * h * 3), X = new Int32Array(w), F = new Float32Array(w); for (let x = 0; x < w; x++) { const u = Math.max(0, Math.min(p.w - 1.001, (x + .5) * p.w / w - .5)); X[x] = (u | 0) * 3; F[x] = u - (u | 0); }
    for (let y = 0; y < h; y++) { const v = Math.max(0, Math.min(p.h - 1.001, (y + .5) * p.h / h - .5)), b = v | 0, f = v - b, i = b * p.w * 3, j = i + p.w * 3, A = p.a; for (let x = 0, q = y * w * 3; x < w; x++, q += 3) { const k = i + X[x], l = j + X[x], e = F[x], m = (1 - e) * (1 - f), n = e * (1 - f), r = (1 - e) * f, s = e * f; o[q] = A[k] * m + A[k + 3] * n + A[l] * r + A[l + 3] * s; o[q + 1] = A[k + 1] * m + A[k + 4] * n + A[l + 1] * r + A[l + 4] * s; o[q + 2] = A[k + 2] * m + A[k + 5] * n + A[l + 2] * r + A[l + 5] * s; } } return o; };
  // --- 2. Birleştirme. 512'lik ızgarada: parçalar + model dolgusu, geçişleri dikişsiz olacak biçimde renk düzeltmesi. Sonra tam boyda en ince ayrıntı ve kum.
  function birlestir(px, W, H, yumus, N, L, K, D, q) {
    const { nx, ny, adim, ox, oy, tamam, P } = q, w0 = L[0].w, h0 = L[0].h, z = w0 / q.w, zy = h0 / q.h, S0 = L[0].a, C0 = K[0].a, m0 = D[0], nt = nx * ny, A2 = buyut(L[2], w0, h0);
    // Tam boyda ince ayar: ince desen (dokuma, derz) parça sınırında kaymasın. Aynı yerden gelen komşular birlikte kayar.
    const fx = W / w0, fy = H / h0, FX = new Int32Array(nt), FY = new Int32Array(nt), OX = new Int32Array(nt), OY = new Int32Array(nt), oldu = new Uint8Array(nt);
    { const PX = P * z * fx, PY = P * zy * fy, ax = PX / 2, ay = PY / 2, r = Math.ceil(Math.max(z * fx, zy * fy)), n = 18, tu = new Int32Array(n * n * 2), tt = new Float32Array(n * n * 3), tw = new Float32Array(n * n), sp = (u, a) => 1 - Math.abs(u - a) / a;
      for (const t of q.sira) { const ci = t % nx, cj = t / nx | 0; let bx = Math.round(ox[t] * z * fx), by = Math.round(oy[t] * zy * fy), es = -1; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const i = ci + a, j = cj + b, k = j * nx + i; if (i >= 0 && j >= 0 && i < nx && j < ny && oldu[k] && ox[k] === ox[t] && oy[k] === oy[t]) es = k; }
        if (es >= 0) { FX[t] = FX[es]; FY[t] = FY[es]; oldu[t] = 1; continue; }
        const X = q.bx(ci) * z * fx, Y = q.by(cj) * zy * fy; let m = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = (i + .5 + (j * 7 % 5 - 2) * .15) * PX / n, v = (j + .5 + (i * 3 % 5 - 2) * .15) * PY / n, x = Math.round(X + u), y = Math.round(Y + v); if (x < 0 || y < 0 || x >= W || y >= H) continue; const w1 = sp(u, ax) * sp(v, ay); let a = 0, b = 0, c = 0, k = 0;
          if (!m0[Math.min(h0 - 1, y / fy | 0) * w0 + Math.min(w0 - 1, x / fx | 0)]) { const p = (y * W + x) * 4; k = w1 * 1.5; a = px[p] * k; b = px[p + 1] * k; c = px[p + 2] * k; }
          else { const di = u < ax ? -1 : 1, dj = v < ay ? -1 : 1; for (let e = 1; e < 4; e++) { const i = ci + (e & 1 ? di : 0), j = cj + (e & 2 ? dj : 0), s = j * nx + i; if (i < 0 || j < 0 || i >= nx || j >= ny || !oldu[s]) continue; const g = sp(u - (e & 1 ? di * ax : 0), ax) * sp(v - (e & 2 ? dj * ay : 0), ay) * w1 * 4, p = (Math.max(0, Math.min(H - 1, y + FY[s])) * W + Math.max(0, Math.min(W - 1, x + FX[s]))) * 4; a += px[p] * g; b += px[p + 1] * g; c += px[p + 2] * g; k += g; } }
          if (k > .03) { tu[m * 2] = x; tu[m * 2 + 1] = y; tw[m] = k; tt[m * 3] = a / k; tt[m * 3 + 1] = b / k; tt[m * 3 + 2] = c / k; m++; } }
        let en = Infinity, ex = bx, ey = by; if (m > 20) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { let s = 0; for (let i = 0; i < m && s < en; i++) { const x = tu[i * 2] + bx + dx, y = tu[i * 2 + 1] + by + dy; if (x < 0 || y < 0 || x >= W || y >= H) { s = Infinity; break; } const p = (y * W + x) * 4, a = tt[i * 3] - px[p], b = tt[i * 3 + 1] - px[p + 1], c = tt[i * 3 + 2] - px[p + 2]; s += tw[i] * (a * a + b * b + c * c); } if (s < en) { en = s; ex = bx + dx; ey = by + dy; } }
        FX[t] = ex; FY[t] = ey; oldu[t] = 1; } }
    for (let t = 0; t < nt; t++) { OX[t] = Math.round(FX[t] / fx); OY[t] = Math.round(FY[t] / fy); }
    // Bir noktayı kaplayan en çok dört parçanın payı; aynı yerden gelenler tek sayılır. Döner: ayrıntıyı soldurmayan kazanç.
    const Wt = new Float32Array(4), Id = new Int32Array(4), B0 = q.bx(0) + adim, B1 = q.by(0) + adim; let n = 0;
    // Dört köşesi aynı yerden gelen gözde hesap gerekmez
    const goz = new Int32Array((nx + 1) * (ny + 1)).fill(-1); for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const t = j * nx + i; if ([t, t + 1, t + nx, t + nx + 1].every(e => tamam[e] && FX[e] === FX[t] && FY[e] === FY[t])) goz[t] = t; }
    const agirlik = (u, v) => { const gx = (u - B0) / adim, gy = (v - B1) / adim, ii = Math.floor(gx), jj = Math.floor(gy), fu = gx - ii, fv = gy - jj; let T = 0, s = 0; n = 0; if (ii >= 0 && jj >= 0 && ii < nx && jj < ny && goz[jj * nx + ii] >= 0) { n = Wt[0] = 1; Id[0] = goz[jj * nx + ii]; return 1; } for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const i = ii + a, j = jj + b; if (i < 0 || j < 0 || i >= nx || j >= ny) continue; const t = j * nx + i; if (tamam[t] !== 1) continue; const r = (a ? fu : 1 - fu) * (b ? fv : 1 - fv), k = r * r * r; if (k < 1e-5) continue; let e = 0; while (e < n && (FX[Id[e]] !== FX[t] || FY[Id[e]] !== FY[t])) e++; T += k; if (e < n) Wt[e] += k; else { Wt[n] = k; Id[n++] = t; } }
      if (!n) return 0; for (let g = 0; g < n; g++) { Wt[g] /= T; s += Wt[g] * Wt[g]; } return 1 / Math.sqrt(s); };
    const R0 = C0.slice(), sx = v => v < 0 ? 0 : v >= w0 ? w0 - 1 : v, sy = v => v < 0 ? 0 : v >= h0 ? h0 - 1 : v;
    for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { const p = y * w0 + x; if (!m0[p]) continue; const nr = agirlik((x + .5) / z, (y + .5) / zy), i = p * 3; if (!n) continue; R0[i] = R0[i + 1] = R0[i + 2] = 0;
      for (let g = 0; g < n; g++) { const t = Id[g], a = Wt[g], j = (sy(y + OY[t]) * w0 + sx(x + OX[t])) * 3; for (let k = 0; k < 3; k++) R0[i + k] += a * (A2[j + k] + nr * (S0[j + k] - A2[j + k])); } }
    duzle(R0, C0, S0, m0, w0, h0, OX, OY, z, zy, agirlik, () => n, Wt, Id);
    // Yamanın tam boydaki yeri
    let x0 = N, x1 = -1, y0 = N, y1 = -1; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (yumus[y * N + x] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor((x0 - 1) * W / N)); x1 = Math.min(W, Math.ceil((x1 + 2) * W / N)); y0 = Math.max(0, Math.floor((y0 - 1) * H / N)); y1 = Math.min(H, Math.ceil((y1 + 2) * H / N));
    const w = x1 - x0, h = y1 - y0, o = new Uint8ClampedArray(w * h * 4), ince = W > w0 || H > h0, R = new Float32Array(3);
    const ekle = (A, X, Y, k) => { let u = (X + .5) / fx - .5, v = (Y + .5) / fy - .5; u = u < 0 ? 0 : u > w0 - 1.001 ? w0 - 1.001 : u; v = v < 0 ? 0 : v > h0 - 1.001 ? h0 - 1.001 : v; const a = u | 0, b = v | 0, e = u - a, f = v - b, i = (b * w0 + a) * 3, j = i + w0 * 3, m = (1 - e) * (1 - f) * k, p = e * (1 - f) * k, r = (1 - e) * f * k, s = e * f * k; R[0] += A[i] * m + A[i + 3] * p + A[j] * r + A[j + 3] * s; R[1] += A[i + 1] * m + A[i + 4] * p + A[j + 1] * r + A[j + 4] * s; R[2] += A[i + 2] * m + A[i + 5] * p + A[j + 2] * r + A[j + 5] * s; };
    for (let y = 0; y < h; y++) { const Y = y + y0, v = Math.max(0, Math.min(N - 1.001, (Y + .5) * N / H - .5)), b = v | 0, f = v - b; for (let x = 0; x < w; x++) { const X = x + x0, u = Math.max(0, Math.min(N - 1.001, (X + .5) * N / W - .5)), a = u | 0, e = u - a, i = b * N + a, al = (yumus[i] * (1 - e) + yumus[i + 1] * e) * (1 - f) + (yumus[i + N] * (1 - e) + yumus[i + N + 1] * e) * f; if (al <= 0) continue;
      R[0] = R[1] = R[2] = 0; ekle(R0, X, Y, 1);
      if (ince) { const nr = agirlik((X + .5) / fx / z, (Y + .5) / fy / zy); for (let g = 0; g < n; g++) { const t = Id[g], w = Wt[g] * nr; if (w < .03) continue; const SX = Math.max(0, Math.min(W - 1, X + FX[t])), SY = Math.max(0, Math.min(H - 1, Y + FY[t])), k = (SY * W + SX) * 4; R[0] += w * px[k]; R[1] += w * px[k + 1]; R[2] += w * px[k + 2]; ekle(S0, SX, SY, -w); } }
      const k = (y * w + x) * 4; o[k] = R[0]; o[k + 1] = R[1]; o[k + 2] = R[2]; o[k + 3] = al >= 1 ? 255 : al * 255 + .5; } }
    return { x: x0, y: y0, w, h, d: o };
  }
  // Renk düzeltmesi (Poisson): parçaların kendi iç geçişleri korunur, kenarda fotoğrafa oturur. Düzeltme yumuşak olduğu için dörtte bir boyda çözülür.
  function duzle(R0, C0, S0, m0, w0, h0, OX, OY, z, zy, agirlik, durum, Wt, Id) {
    const F = 4, a = Math.ceil(w0 / F), b = Math.ceil(h0 / F), M = new Uint8Array(a * b), V = new Float32Array(a * b * 3), hx = new Float32Array(a * b * 3), hy = new Float32Array(a * b * 3), Q = new Float32Array(3), sx = v => v < 0 ? 0 : v >= w0 ? w0 - 1 : v, sy = v => v < 0 ? 0 : v >= h0 ? h0 - 1 : v;
    for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) if (m0[y * w0 + x]) M[(y / F | 0) * a + (x / F | 0)] = 1;
    const ort = (A, X, Y, k) => { for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) { const p = (sy(Y + j) * w0 + sx(X + i)) * 3; Q[0] += A[p] * k; Q[1] += A[p + 1] * k; Q[2] += A[p + 2] * k; } }, al = (A, X, Y, H, p, k) => { Q[0] = Q[1] = Q[2] = 0; ort(A, X, Y, k / 16); H[p] += Q[0]; H[p + 1] += Q[1]; H[p + 2] += Q[2]; };
    for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) { const p = y * a + x, i = p * 3; al(M[p] ? R0 : C0, x * F, y * F, V, i, 1); // başlangıç: birleşik görüntü
      for (const [H, dx, dy] of [[hx, 1, 0], [hy, 0, 1]]) { if (x + dx >= a || y + dy >= b || !(M[p] || M[p + dx + dy * a])) continue; agirlik((x + .5 + dx / 2) * F / z, (y + .5 + dy / 2) * F / zy); const n = durum(); if (!n) { al(C0, (x + dx) * F, (y + dy) * F, H, i, 1); al(C0, x * F, y * F, H, i, -1); } for (let g = 0; g < n; g++) { const t = Id[g], X = x * F + OX[t], Y = y * F + OY[t], k = Wt[g]; al(S0, X + dx * F, Y + dy * F, H, i, k); al(S0, X, Y, H, i, -k); } } }
    const ilk = V.slice(), hucre = []; for (let p = 0; p < M.length; p++) if (M[p]) hucre.push(p); const om = 1.85;
    for (let t = 0; t < 90; t++) for (const p of hucre) { const x = p % a, i = p * 3; let r = 0, g = 0, u = 0, c = 0; if (x) { r += V[i - 3] + hx[i - 3]; g += V[i - 2] + hx[i - 2]; u += V[i - 1] + hx[i - 1]; c++; } if (x < a - 1) { r += V[i + 3] - hx[i]; g += V[i + 4] - hx[i + 1]; u += V[i + 5] - hx[i + 2]; c++; } if (p >= a) { const j = i - a * 3; r += V[j] + hy[j]; g += V[j + 1] + hy[j + 1]; u += V[j + 2] + hy[j + 2]; c++; } if (p < a * (b - 1)) { const j = i + a * 3; r += V[j] - hy[i]; g += V[j + 1] - hy[i + 1]; u += V[j + 2] - hy[i + 2]; c++; } V[i] += om * (r / c - V[i]); V[i + 1] += om * (g / c - V[i + 1]); V[i + 2] += om * (u / c - V[i + 2]); }
    for (let i = 0; i < V.length; i++) V[i] -= ilk[i]; // yalnız fark büyütülür
    for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) { const p = y * w0 + x; if (!m0[p]) continue; const u = Math.max(0, Math.min(a - 1.001, (x + .5) / F - .5)), v = Math.max(0, Math.min(b - 1.001, (y + .5) / F - .5)), c = u | 0, d = v | 0, e = u - c, f = v - d, i = (d * a + c) * 3, j = i + a * 3; for (let k = 0; k < 3; k++) R0[p * 3 + k] += (V[i + k] * (1 - e) + V[i + 3 + k] * e) * (1 - f) + (V[j + k] * (1 - e) + V[j + 3 + k] * e) * f; }
  }
  return { doku };
})();
if (typeof document === "undefined" && typeof self !== "undefined" && self.postMessage) self.onmessage = ({ data: m }) => { try { const r = DOKU.doku(...m.a); self.postMessage({ id: m.id, r }, r ? [r.d.buffer] : []); } catch (e) { self.postMessage({ id: m.id, hata: String(e?.message || e) }); } };
if (typeof module !== "undefined") module.exports = DOKU;
