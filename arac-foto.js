"use strict";
// Fotoğraf araçları: cilt, diş, belge tarama, boyuta sığdırma, filigran, arka plan değiştirme
const AracFoto = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const soft = (v, lo, hi) => { v = clamp((v - lo) / (hi - lo), 0, 1); return v * v * (3 - 2 * v); };
  const luma = (r, g, b) => r * .299 + g * .587 + b * .114;
  const FULL = { x: 0, y: 0, w: 1, h: 1 };
  const make = (w, h) => {
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; return [c, x];
  };
  const free = c => { c.width = c.height = 1; }; // iPhone kanvas belleğini geç bırakıyor

  // Kaynağın bir parçasını istenen boya getirir. Çok küçültürken yarı yarıya iner, yoksa kırılma olur.
  function scaled(src, sx, sy, sw, sh, w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); let s = src;
    while (sw > w * 2.2 && sh > h * 2.2) {
      const [c, x] = make(sw / 2, sh / 2); x.drawImage(s, sx, sy, sw, sh, 0, 0, c.width, c.height);
      if (s !== src) free(s); s = c; sx = sy = 0; sw = c.width; sh = c.height;
    }
    const [c, x] = make(w, h); x.drawImage(s, sx, sy, sw, sh, 0, 0, w, h); if (s !== src) free(s); return c;
  }
  const pixels = c => c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  // Küçük haritayı büyük resme yumuşak geçişle taşımak için sıra numaraları
  function steps(n, m) {
    const i = new Int32Array(n), f = new Float32Array(n);
    for (let k = 0; k < n; k++) { const p = clamp((k + .5) * m / n - .5, 0, m - 1), q = Math.min(Math.max(0, m - 2), p | 0); i[k] = q; f[k] = p - q; }
    return { i, f };
  }
  function mixRow(map, w, h, y, fy, out) {
    const a = y * w, b = Math.min(h - 1, y + 1) * w; for (let i = 0; i < w; i++) out[i] = map[a + i] + (map[b + i] - map[a + i]) * fy;
  }

  /* ---- Yüz ölçüleri ---- */
  // p: gözler boyunca, q: çeneye doğru. İkisi de göz aralığı biriminde.
  function frame(f, W, H, R) {
    const at = p => [(p[0] - R.x) / R.w * W, (p[1] - R.y) / R.h * H], [a, b, n, m1, m2] = f.pts.map(at);
    const ex = (a[0] + b[0]) / 2, ey = (a[1] + b[1]) / 2, dx = (m1[0] + m2[0]) / 2 - ex, dy = (m1[1] + m2[1]) / 2 - ey, d = Math.hypot(b[0] - a[0], b[1] - a[1]), em = Math.hypot(dx, dy);
    const S = Math.max(d, em / 1.1); if (!(S > 0)) return null;
    let v; if (d > em * .45) { v = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; if (dx * v[0] + dy * v[1] < 0) v = [-v[0], -v[1]]; } else v = [dx / em, dy / em]; // yandan bakışta gözler güvenilir değil
    const u = [v[1], -v[0]], F = { S, ex, ey, u, v };
    F.to = z => { const X = (z[0] - ex) / S, Y = (z[1] - ey) / S; return [X * u[0] + Y * u[1], X * v[0] + Y * v[1]]; };
    F.from = (p, q) => [ex + (p * u[0] + q * v[0]) * S, ey + (p * u[1] + q * v[1]) * S];
    F.a = F.to(a); F.b = F.to(b); F.n = F.to(n); F.m1 = F.to(m1); F.m2 = F.to(m2);
    F.p0 = clamp(F.to(at([f.x + f.w / 2, f.y + f.h / 2]))[0] * .6, -.45, .45); // başın ortası
    return F;
  }
  // Yanak rengi: kişinin kendi teni ölçülür, hazır renk aralığı kullanılmaz
  function cheeks(c, F) {
    const box = around([F.from(-.75, -.1), F.from(.75, -.1), F.from(-.75, 1), F.from(.75, 1), F.from(F.n[0], F.n[1])], .15 * F.S, c.width, c.height); if (!box) return null;
    const [l, t, w, h] = box, k = Math.min(1, 160 / Math.max(w, h)), s = scaled(c, l, t, w, h, w * k, h * k), D = pixels(s), sw = s.width, sh = s.height; free(s);
    const med = a => a.sort((x, y) => x - y)[a.length >> 1];
    const patch = (p, q, r) => {
      const [X, Y] = F.from(p, q), cx = (X - l) / w * sw, cy = (Y - t) / h * sh, rr = Math.max(1.2, r * F.S / w * sw), ch = [[], [], []];
      for (let y = Math.max(0, Math.floor(cy - rr)); y < Math.min(sh, cy + rr); y++) for (let x = Math.max(0, Math.floor(cx - rr)); x < Math.min(sw, cx + rr); x++)
        if ((x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 < rr * rr) for (let j = 0; j < 3; j++) ch[j].push(D[(y * sw + x) * 4 + j]);
      if (ch[0].length < 3) return null;
      const crs = ch[0].map((r, i) => r / (r + ch[1][i] + ch[2][i] + 6)), rgb = ch.map(med), sum = rgb[0] + rgb[1] + rgb[2] + 6, cr = rgb[0] / sum, cg = rgb[1] / sum;
      return { rgb, cr, cg, Y: luma(...rgb), dev: med(crs.map(v => Math.abs(v - cr))) };
    };
    const n = patch(F.n[0], F.n[1] - .14, .09), all = [patch(-.52, .62, .16), patch(.52, .62, .16)].filter(Boolean), far = (a, b) => Math.hypot(a.cr - b.cr, a.cg - b.cg) + Math.abs(Math.log((a.Y + 4) / (b.Y + 4))) * .02;
    if (!all.length) return n ? [n] : null;
    // Yandan bakışta yanaklardan biri arka plana denk gelir, buruna benzeyen kalır
    if (all.length === 2 && n && far(all[0], all[1]) > .045) return [far(all[0], n) < far(all[1], n) ? all[0] : all[1]];
    return all;
  }
  function around(pts, m, W, H) {
    const X = pts.map(p => p[0]), Y = pts.map(p => p[1]), l = Math.max(0, Math.floor(Math.min(...X) - m)), t = Math.max(0, Math.floor(Math.min(...Y) - m));
    const w = Math.min(W, Math.ceil(Math.max(...X) + m)) - l, h = Math.min(H, Math.ceil(Math.max(...Y) + m)) - t; return w >= 6 && h >= 6 ? [l, t, w, h] : null;
  }
  // Göz, kaş, dudak ve burun deliklerinde 0, uzakta 1
  function keepOut(F, p, q) {
    let k = 1; const hole = (cx, cy, rx, ry) => { const e = ((p - cx) / rx) ** 2 + ((q - cy) / ry) ** 2; if (e < 1.5) k *= soft(e, 1, 1.5); };
    hole(F.a[0], F.a[1], .34, .19); hole(F.b[0], F.b[1], .34, .19);
    hole(F.a[0] * 1.06, F.a[1] - .36, .43, .14); hole(F.b[0] * 1.06, F.b[1] - .36, .43, .14);
    hole(F.n[0], F.n[1] + .12, .27, .1);
    hole((F.m1[0] + F.m2[0]) / 2, (F.m1[1] + F.m2[1]) / 2 + .04, Math.abs(F.m1[0] - F.m2[0]) / 2 + .08, .21);
    return k;
  }

  /* ---- Cilt ---- */
  // tur: "" yumuşatma, "leke" sivilce ve leke, "par" parlama. Üçü de aynı ten haritasını kullanır
  function skin(c, faces, s, R = FULL, tur = "") {
    s = clamp(+s || 0, 0, 1); if (!s || !faces || !faces.length) return c;
    const W = c.width, H = c.height, all = faces.map(f => frame(f, W, H, R)).filter(F => F && F.S >= 12);
    for (const F of all) smoothFace(c, F, all, s, tur);
    return c;
  }
  const FACE = [.42, 1.22, 1.47], NECK = [2.05, .8, .8]; // merkez q, yarıçap p, yarıçap q
  function smoothFace(c, F, all, s, tur) {
    const S = F.S, ring = []; for (const [q, rp, rq] of [FACE, NECK]) for (let i = 0; i < 24; i++) ring.push(F.from(F.p0 + Math.cos(i * Math.PI / 12) * rp, q + Math.sin(i * Math.PI / 12) * rq));
    const roi = around(ring, 1, c.width, c.height); if (!roi) return;
    const refs = cheeks(c, F); if (!refs) return;
    const [l, t, w, h] = roi, k = Math.min(1, 400 / Math.max(w, h), all.length > 2 ? 70 / S : 1), sc = scaled(c, l, t, w, h, w * k, h * k), D = pixels(sc), mw = sc.width, mh = sc.height, n = mw * mh, Sk = S * mw / w; free(sc);
    const near = all.filter(G => G === F || Math.hypot(G.ex - F.ex, G.ey - F.ey) < 3.6 * S + 2 * G.S);
    // 1) Nerede: yüz ve boyun, yanağa benzeyen yerler
    const Y = new Float32Array(n), sim = new Float32Array(n), geo = new Float32Array(n);
    const tol = refs.map(r => Math.min(.06, .032 + r.dev * 2.5));
    for (let y = 0, i = 0; y < mh; y++) for (let x = 0; x < mw; x++, i++) {
      const r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2]; Y[i] = luma(r, g, b);
      const z = [l + (x + .5) * w / mw, t + (y + .5) * h / mh], [p, q] = F.to(z), ell = E => 1 - soft(((p - F.p0) / E[1]) ** 2 + ((q - E[0]) / E[2]) ** 2, .68, 1);
      let m = Math.max(ell(FACE), ell(NECK)); if (m <= 0) continue;
      for (const G of near) { const [gp, gq] = G === F ? [p, q] : G.to(z); if (Math.abs(gp) < 1.6 && gq > -.8 && gq < 1.8) m *= keepOut(G, gp, gq); }
      geo[i] = m; const sum = r + g + b + 6; let best = 0, diff = 1;
      refs.forEach((e, j) => { const lr = Math.log2((Y[i] + 4) / (e.Y + 4)), z = Math.hypot(r / sum - e.cr, g / sum - e.cg), v = (1 - soft(z, tol[j], tol[j] * 2.3)) * (1 - soft(-lr, .7, 1.35)) * (1 - soft(lr, .5, 1)); if (v > best) best = v; if (z < diff) diff = z; });
      sim[i] = best; geo[i] *= 1 - soft(diff, .07, .12); // ruj, kumaş gibi bambaşka renkler
    }
    // Sivilce ve lekeler ten sayılsın diye benzerlik biraz yayılır
    const near1 = AI.box(sim, mw, mh, Math.max(1, Math.round(Sk * .045))), M = new Float32Array(n); let any = 0;
    for (let i = 0; i < n; i++) { M[i] = geo[i] * soft(near1[i], .4, .8); any += M[i]; } if (any < 12) return;
    const Yr = refs.reduce((a, r) => a + r.Y, 0) / refs.length, T = [];
    if (tur) (tur === "leke" ? spots : shine)(D, Y, geo, sim, M, mw, mh, Sk, refs, T);
    else {
    // 2) Ne kadar: kenar koruyan süzgeç, ölçüsü kişinin kendi parlaklığına göre
    const eps = (.075 * Yr + 1.5) ** 2, r = Math.max(2, Math.round(Sk * .11)), bx = a => AI.box(a, mw, mh, r), mul = f => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = f(i); return bx(a); };
    const wt = mul(i => M[i] + 1e-4), mY = mul(i => (M[i] + 1e-4) * Y[i]), vY = mul(i => (M[i] + 1e-4) * Y[i] * Y[i]);
    for (let i = 0; i < n; i++) { mY[i] /= wt[i]; vY[i] = Math.max(0, vY[i] / wt[i] - mY[i] * mY[i]); }
    for (let j = 0; j < 3; j++) {
      const mc = mul(i => (M[i] + 1e-4) * D[i * 4 + j]), cv = mul(i => (M[i] + 1e-4) * D[i * 4 + j] * Y[i]);
      for (let i = 0; i < n; i++) { mc[i] /= wt[i]; const a = (cv[i] / wt[i] - mc[i] * mY[i]) / (vY[i] + eps); cv[i] = a * M[i]; mc[i] = (mc[i] - a * mY[i]) * M[i]; }
      const wm = j ? T.w : (T.w = bx(M)), A = bx(cv), B = bx(mc), o = T[j] = new Float32Array(n);
      for (let i = 0; i < n; i++) if (M[i] > 0) o[i] = (A[i] * Y[i] + B[i]) / Math.max(1e-6, wm[i]) - D[i * 4 + j];
    }
    // Belirgin çizgi, ben ve saç teli yerinde kalsın
    for (let i = 0; i < n; i++) if (M[i] > 0) { const d = Math.abs(luma(T[0][i], T[1][i], T[2][i])) / (Yr + 4), g = 1 - soft(d, .13, .3); for (let j = 0; j < 3; j++) T[j][i] *= g; }
    }
    // 3) Leke çoğunlukla gider, gözenek yalnızca biraz azalır
    const fine = !tur && k < .8, K = new Float32Array(n), r1 = Math.max(1, Math.round(Sk * .013)), lo = new Int32Array(mh).fill(mw), hi = new Int32Array(mh).fill(-1);
    for (let j = 0; j < 3; j++) { if (tur) { for (let i = 0; i < n; i++) T[j][i] *= s; continue; } const b = AI.box(T[j], mw, mh, r1), o = T[j]; for (let i = 0; i < n; i++) o[i] = s * M[i] * (b[i] * .82 + (o[i] - b[i]) * .3); }
    if (fine) for (let i = 0; i < n; i++) K[i] = M[i] * s * .32;
    for (let y = 0, i = 0; y < mh; y++) for (let x = 0; x < mw; x++, i++) if (K[i] > .02 || Math.abs(T[0][i]) > .15 || Math.abs(T[1][i]) > .15 || Math.abs(T[2][i]) > .15) { if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x; }
    // 4) Düzeltme haritası tam boya eklenir, ince doku fotoğrafın kendisinden gelir
    const x2 = c.getContext("2d", { willReadFrequently: true }), sx = steps(w, mw), sy = steps(h, mh), maps = [...T, Y, K], row = maps.map(() => new Float32Array(mw + 1)), lim = 1 / (.1 * Yr + 2);
    let y0 = 0, y1 = mh - 1, x0 = mw, x1 = -1; while (y0 < mh && hi[y0] < 0) y0++; while (y1 >= 0 && hi[y1] < 0) y1--; if (y1 < y0) return;
    for (let y = y0; y <= y1; y++) { x0 = Math.min(x0, lo[y]); x1 = Math.max(x1, hi[y]); }
    const px = v => clamp(Math.floor(v * w / mw), 0, w), py = v => clamp(Math.floor(v * h / mh), 0, h), L = px(x0 - 1), RR = px(x1 + 2), top = py(y0 - 1), end = py(y1 + 2); if (RR <= L) return;
    for (let y = top; y < end; y += 512) {
      const sh = Math.min(512, end - y), id = x2.getImageData(l + L, t + y, RR - L, sh), d = id.data;
      for (let q = 0; q < sh; q++) {
        const m = sy.i[y + q], m2 = Math.min(mh - 1, m + 1), a = Math.max(L, px(Math.min(lo[m], lo[m2]) - 1)), b = Math.min(RR, px(Math.max(hi[m], hi[m2]) + 2)); if (b <= a) continue;
        for (let j = 0; j < (fine ? 5 : 3); j++) { mixRow(maps[j], mw, mh, m, sy.f[y + q], row[j]); row[j][mw] = row[j][mw - 1]; }
        const [r0, g0, b0, y0, k0] = row; let o = (q * (RR - L) + a - L) * 4;
        for (let x = a; x < b; x++, o += 4) { const i = sx.i[x], f = sx.f[x]; let z = 0;
          if (fine) { const e = d[o] * .299 + d[o + 1] * .587 + d[o + 2] * .114 - y0[i] - (y0[i + 1] - y0[i]) * f, g = 1 - e * e * lim * lim; if (g > 0) z = -e * g * (k0[i] + (k0[i + 1] - k0[i]) * f); } // gözenek: küçük farklar biraz azalır, kıl ve kenar kalır
          d[o] += r0[i] + (r0[i + 1] - r0[i]) * f + z; d[o + 1] += g0[i] + (g0[i + 1] - g0[i]) * f + z; d[o + 2] += b0[i] + (b0[i + 1] - b0[i]) * f + z; }
      }
      x2.putImageData(id, l + L, t + y);
    }
  }

  // Sivilce ve leke: çevresinin her yönünden koyu ya da kızıl olan küçük yuvarlak yer. Kırışık ve saç teli çizgidir, kendi doğrultusunda aynı renkte sürer; ona dokunulmaz
  function spots(D, Y, geo, sim, M, w, h, Sk, refs, T) {
    const n = w * h, H = new Float32Array(n), ten = refs.reduce((a, r) => a + r.Y, 0) / refs.length + 4, red = new Float32Array(n), YON = [[1, 0], [.707, .707], [0, 1], [-.707, .707]];
    for (let i = 0; i < n; i++) red[i] = (D[i * 4] - D[i * 4 + 1]) / (Y[i] + 8);
    for (const ro of [.05, .085, .13]) {
      const d = Math.round(ro * Sk); if (d < 2) continue; const r = Math.max(1, Math.round(d * .38)), a = AI.box(Y, w, h, r), q = AI.box(red, w, h, r), G = new Float32Array(n), kay = YON.map(([x, y]) => Math.round(y * d) * w + Math.round(x * d));
      for (let y = d; y < h - d; y++) for (let x = d; x < w - d; x++) { const i = y * w + x; if (M[i] < .15) continue; let dk = 1, kz = 1, bos = false;
        for (const o of kay) { const e = i - o, g = i + o; if (geo[e] < .2 || geo[g] < .2) { bos = true; break; } dk = Math.min(dk, (Math.min(a[e], a[g]) - a[i]) / ten); kz = Math.min(kz, q[i] - Math.max(q[e], q[g])); }
        if (!bos) G[i] = Math.max(soft(dk, .02, .06), soft(kz, .03, .08)) * soft(M[i], .15, .4); }
      const b = AI.box(G, w, h, Math.max(1, Math.round(d * .7))); for (let i = 0; i < n; i++) H[i] = Math.max(H[i], Math.min(1, b[i] * 4.5));
    }
    const yum = AI.box(H, w, h, 1), r = Math.max(3, Math.round(Sk * .15)), g = new Float32Array(n), wt = new Float32Array(n), r1 = Math.max(1, Math.round(Sk * .02));
    for (let i = 0; i < n; i++) wt[i] = M[i] * (1 - yum[i]) ** 2 + 1e-4; const ws = AI.box(wt, w, h, r);
    for (let j = 0; j < 3; j++) { for (let i = 0; i < n; i++) g[i] = D[i * 4 + j] * wt[i]; const m = AI.box(g, w, h, r); for (let i = 0; i < n; i++) g[i] = D[i * 4 + j]; const a = AI.box(g, w, h, r1), o = T[j] = new Float32Array(n); for (let i = 0; i < n; i++) if (yum[i] > .01) o[i] = (m[i] / ws[i] - a[i] - (g[i] - a[i]) * .85) * yum[i] * Math.min(1, M[i] * 2.5); }
  }
  // Parlama: tenden hem açık hem renksiz yer. Işığın yönü kalsın diye tümü değil, fazlası alınır
  function shine(D, Y, geo, sim, M, w, h, Sk, refs, T) {
    const n = w * h, e = refs.reduce((a, r) => r.Y > a.Y ? r : a), r = Math.max(1, Math.round(Sk * .03)), yay = AI.box(sim, w, h, Math.max(2, Math.round(Sk * .2))), G = new Float32Array(n), c = [0, 1, 2].map(j => { const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = D[i * 4 + j]; return AI.box(g, w, h, r); });
    for (let i = 0; i < n; i++) { if (!geo[i]) continue; const y = luma(c[0][i], c[1][i], c[2][i]), sum = c[0][i] + c[1][i] + c[2][i] + 6; G[i] = geo[i] * soft(yay[i], .2, .5) * soft(y / (e.Y + 4), 1.08, 1.4) * soft(e.cr - c[0][i] / sum, .004, .03); }
    const m = AI.box(AI.box(G, w, h, r), w, h, r);
    for (let j = 0; j < 3; j++) { const o = T[j] = new Float32Array(n); for (let i = 0; i < n; i++) if (m[i] > .01) { const y = luma(c[0][i], c[1][i], c[2][i]), hedef = y - Math.max(0, y - 1.1 * e.Y) * .6; o[i] = (e.rgb[j] / (e.Y + .001) * hedef * .4 + c[j][i] * hedef / (y + .001) * .6 - c[j][i]) * m[i]; } }
  }

  /* ---- Diş ---- */
  function teeth(c, faces, s, R = FULL) {
    s = clamp(+s || 0, 0, 1); if (!s || !faces) return c;
    for (const f of faces) { const F = frame(f, c.width, c.height, R); if (F && F.S >= 16) whiten(c, F, s); }
    return c;
  }
  function whiten(c, F, s) {
    const a = F.from(...F.m1), b = F.from(...F.m2), mw = Math.hypot(b[0] - a[0], b[1] - a[1]); if (mw < 10) return;
    let u = [(b[0] - a[0]) / mw, (b[1] - a[1]) / mw], v = [-u[1], u[0]]; if (v[0] * F.v[0] + v[1] * F.v[1] < 0) v = [-v[0], -v[1]];
    const cx = (a[0] + b[0]) / 2 + v[0] * .07 * mw, cy = (a[1] + b[1]) / 2 + v[1] * .07 * mw, rx = .52 * mw, ry = Math.min(.3 * mw, .36 * F.S);
    const refs = cheeks(c, F); if (!refs) return; const red = refs.reduce((k, e) => k + (e.rgb[0] - e.rgb[1]) / (e.Y + 4), 0) / refs.length; if (red < .04) return; // siyah beyaz fotoğrafta sarılık yok
    const roi = around([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => { const p = Math.cos(i * Math.PI / 6) * rx, q = Math.sin(i * Math.PI / 6) * ry; return [cx + p * u[0] + q * v[0], cy + p * u[1] + q * v[1]]; }), 2, c.width, c.height); if (!roi) return;
    const [l, t, w, h] = roi, k = Math.min(1, 300 / Math.max(w, h)), sc = scaled(c, l, t, w, h, w * k, h * k), D = pixels(sc), W = sc.width, H = sc.height, n = W * H, mk = mw * W / w; free(sc);
    const r0 = Math.min(red * .62, .17), r1 = Math.min(red * .86, .24);
    const tooth = (r, g, b, Y) => (1 - soft((r - g) / (Y + 4), r0, r1)) * (1 - soft((Math.max(r, g) - Math.min(g, b)) / (Math.max(r, g) + 1), .44, .62));
    const E = new Float32Array(n), P = new Float32Array(n), Q = new Float32Array(n); let mean = 0, cnt = 0;
    for (let i = 0; i < n; i++) { const X = l + (i % W + .5) * w / W - cx, y = t + ((i / W | 0) + .5) * h / H - cy; P[i] = (X * u[0] + y * u[1]) / rx; Q[i] = (X * v[0] + y * v[1]) / ry; E[i] = P[i] ** 2 + Q[i] ** 2; if (E[i] < 1) { mean += luma(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); cnt++; } }
    if (cnt < 20) return; mean /= cnt;
    const T = new Float32Array(n), on = new Uint8Array(n), stack = new Int32Array(n);
    for (let i = 0; i < n; i++) if (E[i] < 1) { const j = i * 4, Y = luma(D[j], D[j + 1], D[j + 2]); T[i] = tooth(D[j], D[j + 1], D[j + 2], Y) * soft(Y, Math.max(24, mean * .85), Math.max(40, mean * 1.05)) * (1 - soft(E[i], .8, 1)); if (T[i] > .35) on[i] = 1; }
    // Parça parça denetle: dudak parıltısı ince, çene ve bıyık parıltısı bölgenin üst ya da alt sınırına yapışık olur
    const good = []; let area = 0, pl = 9, pr = -9;
    for (let i0 = 0; i0 < n; i0++) if (on[i0] === 1) {
      let top = 0, from = 0, edge = 0; stack[top++] = i0; on[i0] = 2;
      while (from < top) { const i = stack[from++], x = i % W; if (E[i] > .68 && Math.abs(Q[i]) > .55) edge++;
        for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && on[j] === 1) { on[j] = 2; stack[top++] = j; } }
      if (top < Math.max(3, cnt * .002) || edge > top * .1) continue;
      for (let q = 0; q < top; q++) { const i = stack[q]; good.push(i); pl = Math.min(pl, P[i]); pr = Math.max(pr, P[i]); } area += top;
    }
    const wide = (pr - pl) * rx / mw; if (area < cnt * .03 || wide < .2 || area / (wide * mk) < .045 * mk) return;
    const M = new Float32Array(n); for (const i of good) M[i] = 1;
    const ok = AI.box(M, W, H, 1); for (let i = 0; i < n; i++) T[i] = ok[i] > 0 ? T[i] : 0; const B = AI.box(T, W, H, 1);
    const x = c.getContext("2d", { willReadFrequently: true }), id = x.getImageData(l, t, w, h), d = id.data, sx = steps(w, W), sy = steps(h, H), row = new Float32Array(W + 1);
    for (let y = 0, o = 0; y < h; y++) { mixRow(B, W, H, sy.i[y], sy.f[y], row); row[W] = row[W - 1];
      for (let q = 0; q < w; q++, o += 4) { const i = sx.i[q]; let g = row[i] + (row[i + 1] - row[i]) * sx.f[q]; if (g < .02) continue;
        const r = d[o], e = d[o + 1], b = d[o + 2], Y = luma(r, e, b); g *= tooth(r, e, b, Y) * s; if (g < .01) continue;
        const yel = Math.max(0, (r + e) / 2 - b) * .62 * g, rd = Math.max(0, r - e) * .4 * g, gain = 1 + .13 * g * (1 - soft(Y, 185, 240)); // sarılığın bir kısmı kalır, yoksa takma diş gibi durur
        const nr = r - rd, nb = b + yel, fix = Y / Math.max(1, luma(nr, e, nb)) * gain;
        d[o] = Math.min(Math.max(r, 244), nr * fix); d[o + 1] = Math.min(Math.max(e, 244), e * fix); d[o + 2] = Math.min(Math.max(b, 242), nb * fix); } }
    x.putImageData(id, l, t);
  }

  /* ---- Belge ---- */
  const area4 = q => { let a = 0; for (let i = 0; i < q.length; i++) { const [x, y] = q[i], [X, Y] = q[(i + 1) % q.length]; a += x * Y - X * y; } return a / 2; };
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  function findQuad(c) {
    const inset = [[.08, .08], [.92, .08], [.92, .92], [.08, .92]], k = Math.min(1, 240 / Math.max(c.width, c.height)), sc = scaled(c, 0, 0, c.width, c.height, c.width * k, c.height * k), D = pixels(sc), W = sc.width, H = sc.height, n = W * H; free(sc);
    if (W < 16 || H < 16) return inset;
    // Kağıt hem parlak hem renksizdir
    let L = new Float32Array(n); for (let i = 0; i < n; i++) { const r = D[i * 4], g = D[i * 4 + 1], b = D[i * 4 + 2]; L[i] = luma(r, g, b) * .5 + Math.min(r, g, b) * .5; } L = AI.box(L, W, H, 1);
    const hist = new Float64Array(256); let sum = 0; for (const v of L) { hist[v | 0]++; sum += v | 0; }
    let w0 = 0, s0 = 0, best = -1, th = 0, gap = 0, end = 0; // Otsu eşiği. Arada boşluk varsa ortası alınır.
    for (let t = 0; t < 255; t++) { w0 += hist[t]; s0 += t * hist[t]; const w1 = n - w0; if (!w0 || !w1) continue; const m = (sum - s0) / w1 - s0 / w0, v = w0 * w1 * m * m; if (v > best * (1 + 1e-9)) { best = v; th = end = t; gap = m; } else if (v >= best * (1 - 1e-9)) end = t; }
    if (gap < 18) return inset; th = (th + end) / 2 + .5;
    let m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = L[i] > th ? 1 : 0;
    m = AI.box(m, W, H, 1).map(v => v > .999 ? 1 : 0); m = AI.box(m, W, H, 1); // ince köprüleri kopar
    const seen = new Uint8Array(n), st = new Int32Array(n); let big = null;
    for (let i0 = 0; i0 < n; i0++) if (m[i0] > .01 && !seen[i0]) { let top = 0, from = 0; st[top++] = i0; seen[i0] = 1;
      while (from < top) { const i = st[from++], x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !seen[j] && m[j] > .01) { seen[j] = 1; st[top++] = j; } }
      if (!big || top > big.length) big = st.slice(0, top); }
    if (!big || big.length < n * .1) return inset;
    // Dış bükey çevre: her satırın iki ucu yeter
    const lo = new Int32Array(H).fill(W), hi = new Int32Array(H).fill(-1); for (const i of big) { const y = i / W | 0, x = i - y * W; if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x; }
    const pts = []; for (let y = 0; y < H; y++) if (hi[y] >= 0) pts.push([lo[y], y], [lo[y], y + 1], [hi[y] + 1, y], [hi[y] + 1, y + 1]);
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = P => { const o = []; for (const p of P) { while (o.length > 1 && cross(o[o.length - 2], o[o.length - 1], p) <= 0) o.pop(); o.push(p); } o.pop(); return o; }, hull = [...half(pts), ...half([...pts].reverse())];
    const ext = f => hull.reduce((a, p) => f(p) > f(a) ? p : a), q1 = [ext(p => -p[0] - p[1]), ext(p => p[0] - p[1]), ext(p => p[0] + p[1]), ext(p => p[1] - p[0])];
    let q2 = [...hull]; while (q2.length > 4) { let bi = 0, ba = Infinity; for (let i = 0; i < q2.length; i++) { const a = Math.abs(cross(q2[(i || q2.length) - 1], q2[i], q2[(i + 1) % q2.length])); if (a < ba) { ba = a; bi = i; } } q2.splice(bi, 1); }
    const hA = Math.abs(area4(hull)), off = q => q.length === 4 ? Math.abs(Math.abs(area4(q)) - hA) : Infinity; let q = off(q2) < off(q1) ? q2 : q1; // çok dönük kağıtta ikinci yol tutar
    const order = q => { const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4; q = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)); let i = 0; q.forEach((p, j) => { if (p[0] + p[1] < q[i][0] + q[i][1]) i = j; }); return [0, 1, 2, 3].map(j => q[(i + j) % 4]); };
    const sane = q => { const A = area4(q) / n; if (!(A >= .15 && A <= .98)) return false; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], d = q[(i + 2) % 4], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(d[0] - b[0], d[1] - b[1]); if (l1 < Math.min(W, H) * .15 || cross(a, b, d) < l1 * l2 * .34) return false; } return true; }; // köşe 20 ile 160 derece arası
    q = order(q); if (!sane(q)) return inset; const qA = area4(q); if (hA > qA * 1.2 || big.length < qA * .6) return inset;
    q = refine(q, L, W, H, sane);
    return q.map(p => [clamp(p[0] / W, 0, 1), clamp(p[1] / H, 0, 1)]);
  }
  // Köşeleri pikselden ince oturt: her kenarda en sert geçişler bulunur, çizgi geçirilir, çizgiler kesiştirilir
  function refine(q, L, W, H, sane) {
    const at = (x, y) => { x = clamp(x - .5, 0, W - 1.001); y = clamp(y - .5, 0, H - 1.001); const i = x | 0, j = y | 0, f = x - i, g = y - j, o = j * W + i; return (L[o] * (1 - f) + L[o + 1] * f) * (1 - g) + (L[o + W] * (1 - f) + L[o + W + 1] * f) * g; };
    const lines = q.map((a, s) => { const b = q[(s + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], v = [u[1], -u[0]], P = []; // v dışarı bakar
      for (let i = 0; i < 48; i++) { const t = (.08 + .84 * i / 47) * len, X = a[0] + u[0] * t, Y = a[1] + u[1] * t; let g = 0, gd = 0, mx = 0;
        for (let d = -3.5; d <= 3.5; d += .5) { const x = X + v[0] * d, y = Y + v[1] * d; if (x < 1.5 || y < 1.5 || x > W - 1.5 || y > H - 1.5) continue; const e = Math.max(0, at(x - v[0] * .5, y - v[1] * .5) - at(x + v[0] * .5, y + v[1] * .5)); g += e * e; gd += e * e * d; mx = Math.max(mx, e); }
        if (mx > 5) P.push([t, gd / g]); }
      if (P.length < 16) return { a, u };
      const ds = P.map(p => p[1]).sort((x, y) => x - y), md = ds[ds.length >> 1]; let n = 0, st = 0, sd = 0, tt = 0, td = 0; // sapan noktalar atılır
      for (const [t, d] of P) if (Math.abs(d - md) < 1.8) { n++; st += t; sd += d; tt += t * t; td += t * d; }
      const den = n * tt - st * st, k = den > 1e-6 ? (n * td - st * sd) / den : 0, d0 = (sd - k * st) / n;
      return { a: [a[0] + v[0] * d0, a[1] + v[1] * d0], u: [u[0] + v[0] * k, u[1] + v[1] * k] }; });
    const out = lines.map((B, i) => { const A = lines[(i + 3) % 4], den = A.u[0] * B.u[1] - A.u[1] * B.u[0]; if (Math.abs(den) < .1) return q[i]; const t = ((B.a[0] - A.a[0]) * B.u[1] - (B.a[1] - A.a[1]) * B.u[0]) / den, p = [A.a[0] + A.u[0] * t, A.a[1] + A.u[1] * t]; return Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) < 7 ? p : q[i]; });
    return sane(out) ? out : q;
  }
  // Birim kareyi dörtgene taşıyan dönüşüm
  function homography([p0, p1, p2, p3]) {
    const sx = p0[0] - p1[0] + p2[0] - p3[0], sy = p0[1] - p1[1] + p2[1] - p3[1], a1 = p1[0] - p2[0], a2 = p3[0] - p2[0], b1 = p1[1] - p2[1], b2 = p3[1] - p2[1], den = a1 * b2 - a2 * b1 || 1e-9;
    const g = (sx * b2 - a2 * sy) / den, h = (a1 * sy - sx * b1) / den;
    return [p1[0] - p0[0] + g * p1[0], p3[0] - p0[0] + h * p3[0], p0[0], p1[1] - p0[1] + g * p1[1], p3[1] - p0[1] + h * p3[1], p0[1], g, h];
  }
  function flatten(c, quad, mode = "photo") {
    const q = quad.map(p => [p[0] * c.width, p[1] * c.height]), dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2; const long0 = Math.max(w, h, 1), k = Math.min(1, 2200 / long0); w *= k; h *= k;
    const lg = Math.max(w, h), sh = Math.max(1, Math.min(w, h)); if (Math.abs(lg / sh / Math.SQRT2 - 1) <= .08) { if (w > h) h = w / Math.SQRT2; else w = h / Math.SQRT2; } // A4
    const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
    // Yalnızca gereken parça, gerekiyorsa önceden küçültülerek okunur
    const l = clamp(Math.floor(Math.min(...q.map(p => p[0]))) - 1, 0, c.width - 1), t = clamp(Math.floor(Math.min(...q.map(p => p[1]))) - 1, 0, c.height - 1), r = clamp(Math.ceil(Math.max(...q.map(p => p[0]))) + 1, l + 1, c.width), b = clamp(Math.ceil(Math.max(...q.map(p => p[1]))) + 1, t + 1, c.height);
    const near = Math.max(dist(q[0], q[1]), dist(q[2], q[3]), dist(q[1], q[2]), dist(q[3], q[0])), z = k < .8 ? Math.min(1, 2300 / long0, 3000 / near) : 1, sc = scaled(c, l, t, r - l, b - t, (r - l) * z, (b - t) * z), sw = sc.width, sH = sc.height, S = new Uint32Array(pixels(sc).buffer); free(sc);
    const M = homography(q.map(p => [(p[0] - l) * sw / (r - l), (p[1] - t) * sH / (b - t)])), [out, x] = make(W, H), id = x.createImageData(W, H), O = new Uint32Array(id.data.buffer), xm = sw - 1, ym = sH - 1;
    for (let y = 0, o = 0; y < H; y++) { const v = (y + .5) / H, X0 = M[1] * v + M[2], Y0 = M[4] * v + M[5], Z0 = M[7] * v + 1;
      for (let i = 0; i < W; i++, o++) { const u = (i + .5) / W, d = 1 / (M[6] * u + Z0); let X = (M[0] * u + X0) * d - .5, Y = (M[3] * u + Y0) * d - .5; X = X < 0 ? 0 : X > xm ? xm : X; Y = Y < 0 ? 0 : Y > ym ? ym : Y;
        const xi = X | 0, yi = Y | 0, fx = (X - xi) * 256 | 0, fy = (Y - yi) * 256 | 0, p = yi * sw + xi, dx = xi < xm ? 1 : 0, dy = yi < ym ? sw : 0, A = S[p], B = S[p + dx], C = S[p + dy], D = S[p + dy + dx];
        const wd = fx * fy >> 8, wb = fx - wd, wc = fy - wd, wa = 256 - fx - fy + wd; // iki kanal birden hesaplanır
        const lo = (A & 0xff00ff) * wa + (B & 0xff00ff) * wb + (C & 0xff00ff) * wc + (D & 0xff00ff) * wd + 0x800080, hi = (A >>> 8 & 0xff00ff) * wa + (B >>> 8 & 0xff00ff) * wb + (C >>> 8 & 0xff00ff) * wc + (D >>> 8 & 0xff00ff) * wd + 0x800080;
        O[o] = lo >>> 8 & 0xff00ff | hi & 0xff00ff00; } }
    if (mode !== "photo") clean(id.data, W, H, mode, x, id);
    x.putImageData(id, 0, 0); return out;
  }
  // Kayan pencerede en büyük ya da en küçük değer (dir 1 ya da -1)
  function extreme(a, w, h, r, dir) {
    const pass = (a, n, m, st, ln) => { const o = new Float32Array(a.length), q = new Int32Array(n + 1); for (let k = 0; k < m; k++) { const s = k * ln; let f = 0, e = 0;
      for (let i = 0; i < n + r; i++) { if (i < n) { const v = a[s + i * st] * dir; while (e > f && a[s + q[e - 1] * st] * dir <= v) e--; q[e++] = i; } const j = i - r; if (j < 0) continue; while (q[f] < j - r) f++; o[s + j * st] = a[s + q[f] * st]; } } return o; };
    return pass(pass(a, w, h, 1, w), h, w, w, 1);
  }
  function clean(D, W, H, mode, x, id) {
    const col = mode === "color", k = Math.min(1, 320 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), n = w * h, N = W * H;
    // Kağıdın parlaklığı küçük kopyada bulunur: önce en büyük, sonra en küçük, sonra bulanık
    const sum = [0, 1, 2, 3].map(() => new Float32Array(n)); { const st = Math.max(1, Math.floor(.34 / k)), mx = new Int32Array(W); for (let i = 0; i < W; i++) mx[i] = Math.min(w - 1, i * w / W | 0);
      for (let y = 0; y < H; y += st) { const m = Math.min(h - 1, y * h / H | 0) * w; for (let i = 0; i < W; i += st) { const o = (y * W + i) * 4, p = m + mx[i]; sum[0][p] += D[o]; sum[1][p] += D[o + 1]; sum[2][p] += D[o + 2]; sum[3][p]++; } } }
    for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) sum[j][i] /= sum[3][i] || 1;
    const r = Math.max(2, Math.round(Math.max(w, h) * .05)), src = col ? sum.slice(0, 3) : [sum[0].map((v, i) => luma(v, sum[1][i], sum[2][i]))];
    const P = src.map(a => AI.box(extreme(extreme(a, w, h, r, 1), w, h, r, -1), w, h, 1));
    const top = P.map(a => Math.max(40, Float32Array.from(a).sort()[Math.floor(n * .85)])), tY = col ? luma(...top) : top[0];
    for (let i = 0; i < n; i++) {
      if (!col) { P[0][i] = Math.max(P[0][i], top[0] * .3); continue; }
      const Y = Math.max(1, luma(P[0][i], P[1][i], P[2][i])); let far = 0; for (let j = 0; j < 3; j++) far = Math.max(far, Math.abs(P[j][i] / Y - top[j] / tY)); far = soft(far, .15, .32); // geniş renkli alan gölge değildir, rengi kalsın
      for (let j = 0; j < 3; j++) P[j][i] = Math.max(P[j][i] + (top[j] - P[j][i]) * far, top[j] * .3);
    }
    const G = P.map(a => a.map(v => 1020 / v)), sx = steps(W, w), sy = steps(H, h), rows = G.map(() => new Float32Array(w + 1)), lut = new Uint8ClampedArray(2048), MAX = 2047; // tablo: kağıt = 1020
    if (mode === "bw") {
      const hist = new Uint32Array(2048), st = Math.max(1, Math.sqrt(N / 3e5) | 0); let cnt = 0;
      for (let y = 0; y < H; y += st) for (let i = 0; i < W; i += st) { const o = (y * W + i) * 4, p = Math.min(h - 1, y * h / H | 0) * w + Math.min(w - 1, i * w / W | 0); hist[Math.min(MAX, luma(D[o], D[o + 1], D[o + 2]) * G[0][p] | 0)]++; cnt++; }
      let ink = 0, acc = 0; while (ink < MAX && (acc += hist[ink]) < cnt * .01) ink++; // mürekkebin koyuluğu
      const th = clamp(1 - .42 * (1 - ink / 1020), .6, .82); for (let i = 0; i <= MAX; i++) lut[i] = 255 * soft(i / 1020, th - .09, th + .07);
    } else for (let i = 0; i <= MAX; i++) { const v = clamp((i / 1020 - .05) / .86, 0, 1); lut[i] = 255 * (v * .7 + v * v * (3 - 2 * v) * .3); }
    for (let y = 0, o = 0; y < H; y++) {
      G.forEach((a, j) => { mixRow(a, w, h, sy.i[y], sy.f[y], rows[j]); rows[j][w] = rows[j][w - 1]; }); const [a, b, e] = rows;
      if (col) for (let i = 0; i < W; i++, o += 4) { const m = sx.i[i], f = sx.f[i]; D[o] = lut[Math.min(MAX, D[o] * (a[m] + (a[m + 1] - a[m]) * f) | 0)]; D[o + 1] = lut[Math.min(MAX, D[o + 1] * (b[m] + (b[m + 1] - b[m]) * f) | 0)]; D[o + 2] = lut[Math.min(MAX, D[o + 2] * (e[m] + (e[m + 1] - e[m]) * f) | 0)]; }
      else for (let i = 0; i < W; i++, o += 4) { const m = sx.i[i]; D[o] = D[o + 1] = D[o + 2] = lut[Math.min(MAX, (D[o] * .299 + D[o + 1] * .587 + D[o + 2] * .114) * (a[m] + (a[m + 1] - a[m]) * sx.f[i]) | 0)]; }
    }
  }

  /* ---- Boyuta sığdırma ---- */
  function cover(src, W, H) { const k = Math.max(W / src.width, H / src.height), w = Math.min(src.width, W / k), h = Math.min(src.height, H / k); return scaled(src, (src.width - w) / 2, (src.height - h) / 2, w, h, W, H); }
  function fit(src, W, H, fill = "crop") {
    W = Math.max(1, Math.round(W)); H = Math.max(1, Math.round(H)); if (fill === "crop") return cover(src, W, H);
    const [c, x] = make(W, H); x.fillStyle = fill === "black" ? "#000" : "#fff"; x.fillRect(0, 0, W, H);
    if (fill === "blur") {
      const k = Math.min(1, 48 / Math.max(W, H)); let b = cover(src, W * k, H * k);
      for (let i = 0; i < 3; i++) { const d = scaled(b, 0, 0, b.width, b.height, b.width / 2, b.height / 2), u = scaled(d, 0, 0, d.width, d.height, b.width, b.height); free(d); free(b); b = u; }
      while (b.width * 2 < W || b.height * 2 < H) { const u = scaled(b, 0, 0, b.width, b.height, Math.min(W, b.width * 2), Math.min(H, b.height * 2)); free(b); b = u; } // ikişer kat büyüyünce kare iz kalmaz
      x.drawImage(b, 0, 0, W, H); free(b); x.fillStyle = "rgba(0,0,0,.22)"; x.fillRect(0, 0, W, H);
    }
    const k = Math.min(W / src.width, H / src.height), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k)), s = scaled(src, 0, 0, src.width, src.height, w, h);
    x.drawImage(s, Math.round((W - w) / 2), Math.round((H - h) / 2)); free(s); return c;
  }

  /* ---- Filigran ---- */
  function watermark(ctx, W, H, text) {
    text = String(text == null ? "" : text).trim(); if (!text) return;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip(); ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 6);
    const fs = Math.max(8, Math.min(W, H) * .045); ctx.font = `bold ${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; ctx.lineWidth = Math.max(1, fs * .07);
    ctx.globalCompositeOperation = "source-over"; ctx.shadowColor = "transparent"; ctx.globalAlpha = .28; ctx.strokeStyle = "#111"; ctx.fillStyle = "#fff";
    const tw = ctx.measureText(text).width, dx = tw + fs * 2.4, dy = fs * 3.6, X = (W * Math.cos(Math.PI / 6) + H * .5) / 2, Y = (W * .5 + H * Math.cos(Math.PI / 6)) / 2, rows = Math.ceil(Y / dy), cols = Math.ceil((X + tw / 2) / dx) + 1;
    for (let r = -rows; r <= rows; r++) for (let q = -cols; q <= cols; q++) { const x = (q + (r & 1 ? .5 : 0)) * dx, y = r * dy; if (Math.abs(x) - tw / 2 > X) continue; ctx.strokeText(text, x, y); ctx.fillText(text, x, y); }
    ctx.restore();
  }

  /* ---- Arka plan değiştirme ---- */
  function replaceBg(cut, bg) {
    const W = cut.width, H = cut.height, out = cover(bg, W, H), o = out.getContext("2d"), k = Math.min(1, 400 / Math.max(W, H)), sc = scaled(cut, 0, 0, W, H, W * k, H * k), bc = scaled(out, 0, 0, W, H, W * k, H * k), C = pixels(sc), G = pixels(bc), w = sc.width, h = sc.height, n = w * h; free(sc); free(bc);
    // Kenarın gerçek rengi: yakındaki tam opak piksellerin ortalaması. Yakında yoksa daha geniş bakılır.
    const op = new Float32Array(n); for (let i = 0; i < n; i++) op[i] = soft(C[i * 4 + 3], 225, 252);
    const chan = (d, j, m) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + j] * (m ? m[i] : 1); return a; }, w1 = AI.box(op, w, h, 2), w2 = AI.box(op, w, h, 8), F = [], B = [], trust = new Float32Array(n);
    for (let j = 0; j < 3; j++) { const m = chan(C, j, op), a = AI.box(m, w, h, 2), b = AI.box(m, w, h, 8); for (let i = 0; i < n; i++) { const g = w1[i] * 8 + w2[i] + 1e-6; a[i] = (a[i] * 8 + b[i]) / g; if (!j) trust[i] = soft(w1[i] * 8 + w2[i], .01, .12); } F.push(a); B.push(AI.box(chan(G, j), w, h, 4)); }
    const maps = [...F, ...B, trust], rows = maps.map(() => new Float32Array(w + 1)), sx = steps(W, w), sy = steps(H, h), [s, x] = make(W, Math.min(256, H));
    for (let y = 0; y < H; y += 256) { const sh = Math.min(256, H - y); x.clearRect(0, 0, W, s.height); x.drawImage(cut, 0, y, W, sh, 0, 0, W, sh); const id = x.getImageData(0, 0, W, sh), d = id.data; let hit = false;
      for (let q = 0; q < sh; q++) { let ready = false;
        for (let i = 0, p = q * W * 4; i < W; i++, p += 4) { const al = d[p + 3]; if (!al || al === 255) continue;
          if (!ready) { maps.forEach((m, j) => { mixRow(m, w, h, sy.i[y + q], sy.f[y + q], rows[j]); rows[j][w] = rows[j][w - 1]; }); ready = hit = true; }
          const m = sx.i[i], f = sx.f[i], e = 1 - al / 255, at = r => r[m] + (r[m + 1] - r[m]) * f, t = at(rows[6]) * Math.min(.9, .3 + e), z = .22 * e; // saydamlaştıkça eski arka planın payı artar
          for (let j = 0; j < 3; j++) { const v = d[p + j] + (at(rows[j]) - d[p + j]) * t; d[p + j] = v + (at(rows[3 + j]) - v) * z + .5 | 0; }
          d[p + 3] = Math.max(0, (al / 255 - .05) / .95) * 255 + .5 | 0; } }
      if (hit) x.putImageData(id, 0, 0); o.drawImage(s, 0, 0, W, sh, 0, y, W, sh); }
    free(s); return out;
  }

  return { skin, teeth, findQuad, flatten, fit, watermark, replaceBg };
})();
