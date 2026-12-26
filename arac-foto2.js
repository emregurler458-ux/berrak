// Fotoğraf araçları 2: çıkartma, ruj, kırmızı göz, göz parlatma, sis alma, minyatür, ayna, bölme, anlık fotoğraf, iki renk
const AracFoto2 = (() => {
  "use strict";
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const soft = (v, lo, hi) => { v = clamp((v - lo) / (hi - lo), 0, 1); return v * v * (3 - 2 * v); };
  const luma = (r, g, b) => r * .299 + g * .587 + b * .114;
  const FULL = { x: 0, y: 0, w: 1, h: 1 };
  // read: pikselleri okunacak küçük kanvas. Ötekiler ekran kartında kalsın diye işaretlenmez.
  const make = (w, h, read) => {
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const x = c.getContext("2d", read ? { willReadFrequently: true } : undefined); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; return [c, x];
  };
  const free = c => { c.width = c.height = 1; }; // iPhone kanvas belleğini geç bırakıyor
  const hex = s => { s = String(s || "").replace("#", ""); if (s.length === 3) s = s.replace(/./g, "$&$&"); const n = parseInt(s, 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const css = a => "rgb(" + a.map(v => clamp(Math.round(v), 0, 255)).join(",") + ")";

  // Kaynağın bir parçasını istenen boya getirir. Çok küçültürken yarı yarıya iner, yoksa kırılma olur.
  function scaled(src, sx, sy, sw, sh, w, h, read) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); let s = src;
    while (sw > w * 2.2 && sh > h * 2.2) {
      const [c, x] = make(sw / 2, sh / 2); x.drawImage(s, sx, sy, sw, sh, 0, 0, c.width, c.height);
      if (s !== src) free(s); s = c; sx = sy = 0; sw = c.width; sh = c.height;
    }
    const [c, x] = make(w, h, read); x.drawImage(s, sx, sy, sw, sh, 0, 0, w, h); if (s !== src) free(s); return c;
  }
  // Parçanın küçük kopyasındaki pikseller
  function peek(c, l, t, w, h, max) {
    const k = Math.min(1, max / Math.max(w, h)), s = scaled(c, l, t, w, h, w * k, h * k, true), o = { W: s.width, H: s.height, D: s.getContext("2d").getImageData(0, 0, s.width, s.height).data }; free(s); return o;
  }
  // Kanvasın kendi ayarlarını bozmadan üstüne çizer
  function paint(c, f) {
    const x = c.getContext("2d"); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.shadowColor = "transparent"; x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; f(x, c.width, c.height); x.restore();
  }
  const seeThrough = D => { for (let i = 3; i < D.length; i += 4) if (D[i] < 250) return true; return false; };
  // Karışım kipleri saydam yere de boya sürer: saydam resimde eski saydamlık geri konur
  function blend(c, D, f) {
    let old = null; if (seeThrough(D)) { let x; [old, x] = make(c.width, c.height); x.drawImage(c, 0, 0); }
    paint(c, (x, W, H) => { f(x, W, H); if (old) { x.globalCompositeOperation = "destination-in"; x.drawImage(old, 0, 0); } }); if (old) free(old); return c;
  }

  /* ---- Yüz ölçüleri ---- */
  function frame(f, W, H, R) {
    if (!f || !f.pts || f.pts.length < 5) return null;
    const [a, b, n, m1, m2] = f.pts.map(p => [(p[0] - R.x) / R.w * W, (p[1] - R.y) / R.h * H]), ex = (a[0] + b[0]) / 2, ey = (a[1] + b[1]) / 2;
    const dx = (m1[0] + m2[0]) / 2 - ex, dy = (m1[1] + m2[1]) / 2 - ey, d = Math.hypot(b[0] - a[0], b[1] - a[1]), em = Math.hypot(dx, dy), S = Math.max(d, em / 1.1); if (!(S > 0 && S < 1e5)) return null;
    let v; if (d > em * .45) { v = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; if (dx * v[0] + dy * v[1] < 0) v = [-v[0], -v[1]]; } else v = [dx / em, dy / em];
    const u = [v[1], -v[0]], from = (p, q) => [ex + (p * u[0] + q * v[0]) * S, ey + (p * u[1] + q * v[1]) * S];
    return { S, u, v, a, b, n, m1, m2, from };
  }
  const med = a => a.sort((x, y) => x - y)[a.length >> 1];
  function area(l, t, r, b, W, H) { l = Math.max(0, Math.floor(l)); t = Math.max(0, Math.floor(t)); r = Math.min(W, Math.ceil(r)); b = Math.min(H, Math.ceil(b)); return r - l >= 5 && b - t >= 5 ? [l, t, r - l, b - t] : null; }
  // Kişinin kendi teni: iki yanak ve burun üstü, ortancaları alınır
  function skinRef(c, F) {
    const nx = F.n[0] - F.v[0] * .14 * F.S, ny = F.n[1] - F.v[1] * .14 * F.S, out = [];
    for (const [x, y, r] of [[...F.from(-.52, .62), .15], [...F.from(.52, .62), .15], [nx, ny, .09]]) {
      const R = r * F.S, b = area(x - R, y - R, x + R, y + R, c.width, c.height); if (!b) continue;
      const { D } = peek(c, ...b, 16), ch = [[], [], []]; for (let i = 0; i < D.length; i += 4) for (let j = 0; j < 3; j++) ch[j].push(D[i + j]); const p = ch.map(med); p.Y = luma(...p); out.push(p);
    }
    if (!out.length) return null; if (out.length < 3) return out[out.length - 1];
    // Yandan bakışta yanaklardan biri arka plana denk gelir: buruna benzemeyen atılır
    const far = p => Math.abs(Math.log((p[0] + 8) / (p[1] + 8)) - Math.log((out[2][0] + 8) / (out[2][1] + 8))) + Math.abs(Math.log((p.Y + 8) / (out[2].Y + 8))) * .3, ok = out.slice(0, 2).filter(p => far(p) < .3);
    if (!ok.length) return out[2]; const m = [0, 1, 2].map(j => ok.reduce((s, p) => s + p[j], 0) / ok.length); m.Y = luma(...m); return m;
  }
  const LG = new Float32Array(256); for (let i = 0; i < 256; i++) LG[i] = Math.log(i + 8);
  // Haritadan ara değer okur
  function look(M, w, h, x, y) {
    x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y; const i = x | 0, j = y | 0, f = x - i, g = y - j, o = j * w + i, a = M[o] + (M[o + 1] - M[o]) * f, b = M[o + w] + (M[o + w + 1] - M[o + w]) * f; return a + (b - a) * g;
  }
  // Birbirine değen parçalar. each(liste) false dönerse parça silinir.
  function parts(on, W, H, each) {
    const n = W * H, seen = new Uint8Array(n), st = new Int32Array(n);
    for (let i0 = 0; i0 < n; i0++) if (on[i0] && !seen[i0]) { let top = 0, q = 0; st[top++] = i0; seen[i0] = 1;
      while (q < top) { const i = st[q++], x = i % W; if (x && on[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; st[top++] = i - 1; } if (x < W - 1 && on[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; st[top++] = i + 1; }
        if (i >= W && on[i - W] && !seen[i - W]) { seen[i - W] = 1; st[top++] = i - W; } if (i < n - W && on[i + W] && !seen[i + W]) { seen[i + W] = 1; st[top++] = i + W; } }
      each(st.slice(0, top)); }
  }

  /* ---- Çıkartma ---- */
  // Makasla kesilmiş gibi düzgün kenar: tüy tırtığı yumuşar, fotoğrafın kenarında yarım kalmış ince şeritler atılır
  function trim(d, w, h, k, side) {
    const n = w * h, a = new Float32Array(n), r = Math.max(1, Math.round(3 * k)), R = Math.max(2, Math.round(9 * k)); for (let i = 0; i < n; i++) a[i] = soft(d[i * 4 + 3], 70, 190);
    const edge = l => l.some(i => { const x = i % w, y = i / w | 0; return (side[0] && y < 2) || (side[1] && x > w - 3) || (side[2] && y > h - 3) || (side[3] && x < 2); });
    // Dışarısı en yakın kenarın devamı sayılır; yoksa kadrajda kesilen gövdenin altı yuvarlanır
    const blur = (s, r) => { const W = w + 2 * r, H = h + 2 * r, q = new Float32Array(W * H), o = new Float32Array(n); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) q[y * W + x] = s[clamp(y - r, 0, h - 1) * w + clamp(x - r, 0, w - 1)]; const b = AI.box(q, W, H, r); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = b[(y + r) * W + x + r]; return o; };
    const core = blur(a, R).map(v => v > .97 ? 1 : 0), wide = blur(core, R + 1), thin = new Uint8Array(n); for (let i = 0; i < n; i++) thin[i] = a[i] > .3 && wide[i] < .004 ? 1 : 0;
    // Gövde de aynı kenardan çıkıyorsa ince parça artıktır; gövde kenara değmiyorsa o ince parça çiçeğin sapı, masanın ya da kişinin bacağıdır
    const yan = i => { const x = i % w, y = i / w | 0; return [side[0] && y < 2, side[1] && x > w - 3, side[2] && y > h - 3, side[3] && x < 2]; }, govde = [0, 0, 0, 0]; for (let i = 0; i < n; i++) if (a[i] > .3 && !thin[i]) yan(i).forEach((v, j) => { if (v) govde[j]++; });
    const artik = l => { const c = [0, 0, 0, 0]; for (const i of l) yan(i).forEach((v, j) => { if (v) c[j]++; }); return c.some((v, j) => v && govde[j] > R); };
    parts(thin, w, h, l => { if (l.length < R * R || !artik(l)) return; for (const i of l) a[i] = 0; });
    const on = new Uint8Array(n), all = []; for (let i = 0; i < n; i++) on[i] = a[i] > .05 ? 1 : 0; parts(on, w, h, l => all.push(l)); const big = Math.max(0, ...all.map(l => l.length)); // kenarda kopuk kalan küçük parça da gider
    for (const l of all) if (l.length < big * .03 && edge(l)) for (const i of l) a[i] = 0;
    const s = blur(blur(a, r), Math.max(1, r - 1)); for (let i = 0; i < n; i++) s[i] = Math.max(soft(s[i], .46, .66), thin[i] ? a[i] : 0); return s;
  }
  function sticker(cut, px = 512, line = .028) {
    px = Math.max(16, Math.round(px)); const W = cut.width, H = cut.height, s = peek(cut, 0, 0, W, H, 256); let x0 = s.W, y0 = s.H, x1 = -1, y1 = -1;
    for (let y = 0, o = 3; y < s.H; y++) for (let x = 0; x < s.W; x++, o += 4) if (s.D[o] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const kx = W / s.W, ky = H / s.H, l = Math.max(0, Math.floor((x0 - 1) * kx)), t = Math.max(0, Math.floor((y0 - 1) * ky)), w = Math.min(W, Math.ceil((x1 + 2) * kx)) - l, h = Math.min(H, Math.ceil((y1 + 2) * ky)) - t;
    const r = clamp(line, 0, .15) * px, room = px - 2 * (r + px * .031), k = room / Math.max(w, h), body = scaled(cut, l, t, w, h, w * k, h * k), bw = body.width, bh = body.height;
    // Siluet: belli belirsiz saydam kirler üst üste binip beyaz sis yapmasın diye saydamlık netleştirilir
    const [sil, sx] = make(bw, bh, true); sx.drawImage(body, 0, 0); const id = sx.getImageData(0, 0, bw, bh), d = id.data; x0 = bw; y0 = bh; x1 = y1 = -1;
    const keep = trim(d, bw, bh, px / 512, [t <= 1, l + w >= W - 1, t + h >= H - 1, l <= 1]);
    for (let y = 0, o = 0; y < bh; y++) for (let x = 0; x < bw; x++, o += 4) { const a = keep[o >> 2] * 255; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = a; if (a > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0) { free(body); free(sil); return null; } sx.putImageData(id, 0, 0); paint(body, x => { x.globalCompositeOperation = "destination-in"; x.drawImage(sil, 0, 0); });
    const X = Math.round((px - (x1 + 1 - x0)) / 2 - x0), Y = Math.round((px - (y1 + 1 - y0)) / 2 - y0);
    // Dış çizgi iki kat boyda damgalanır, küçülünce kenarı pürüzsüz olur
    const [ring, rx] = make(px * 2, px * 2), dot = (R, n) => { for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; rx.drawImage(sil, (X + Math.cos(a) * R) * 2, (Y + Math.sin(a) * R) * 2, bw * 2, bh * 2); } };
    if (r > 0) { dot(r, clamp(Math.ceil(r * 3.6), 24, 72)); if (r > 3) dot(r * .55, 14); } dot(0, 1);
    const [out, x] = make(px, px), edge = scaled(ring, 0, 0, px * 2, px * 2, px, px); free(ring); free(sil);
    // Gölge: küçük kopya koyulaştırılıp geri büyütülür
    const n = Math.max(8, Math.round(px / 4)), a = scaled(edge, 0, 0, px, px, n, n), b = scaled(a, 0, 0, n, n, n / 2, n / 2), e = scaled(b, 0, 0, b.width, b.height, n, n);
    paint(e, x => { x.globalCompositeOperation = "source-in"; x.fillStyle = "#000"; x.fillRect(0, 0, n, n); }); x.globalAlpha = .26; x.drawImage(e, 0, Math.round(px * .007), px, px); x.globalAlpha = 1;
    x.drawImage(edge, 0, 0); x.drawImage(body, X, Y); [a, b, e, edge, body].forEach(free); return out;
  }

  /* ---- Ruj ---- */
  function lips(c, faces, color, s, R) {
    R = R || FULL; s = clamp(+s || 0, 0, 1); if (!s || !faces) return c; const T = hex(color);
    for (const f of faces) { const F = frame(f, c.width, c.height, R); if (F && F.S >= 14) lipstick(c, F, T, s); } return c;
  }
  function lipstick(c, F, T, s) {
    const mw = Math.hypot(F.m2[0] - F.m1[0], F.m2[1] - F.m1[1]); if (mw < 10 || mw < F.S * .35) return; // tam yandan bakış
    let u = [(F.m2[0] - F.m1[0]) / mw, (F.m2[1] - F.m1[1]) / mw], v = [-u[1], u[0]]; if (v[0] * F.v[0] + v[1] * F.v[1] < 0) v = [-v[0], -v[1]];
    const cx = (F.m1[0] + F.m2[0]) / 2, cy = (F.m1[1] + F.m2[1]) / 2, nq = -((F.n[0] - cx) * v[0] + (F.n[1] - cy) * v[1]) / mw, up = clamp(nq * .72, .16, .32), dn = Math.min(.62, .62 * F.S / mw), P = .8, Q0 = -up * 1.35, Q1 = dn * 1.3;
    const px = [], py = []; for (const p of [-P, P]) for (const q of [Q0, Q1]) { px.push(cx + (p * u[0] + q * v[0]) * mw); py.push(cy + (p * u[1] + q * v[1]) * mw); }
    const roi = area(Math.min(...px), Math.min(...py), Math.max(...px), Math.max(...py), c.width, c.height), sk = skinRef(c, F); if (!roi || !sk) return;
    const [l, t, w, h] = roi, N = Math.min(110, mw), S = peek(c, l, t, w, h, Math.max(w, h) * N / mw), gw = Math.round(2 * P * N), gh = Math.round((Q1 - Q0) * N), n = gw * gh, f = new Float32Array(n), Y = new Float32Array(n), E = new Float32Array(n), kx = S.W / w, ky = S.H / h;
    // Ağıza göre düzleştirilmiş küçük harita: f kırmızılık, ışıktan bağımsız
    for (let j = 0, i = 0; j < gh; j++) for (let k = 0; k < gw; k++, i++) {
      const p = (k + .5) / N - P, q = (j + .5) / N + Q0, X = (cx + (p * u[0] + q * v[0]) * mw - l) * kx | 0, Z = (cy + (p * u[1] + q * v[1]) * mw - t) * ky | 0;
      E[i] = (p / .6) ** 2 + (q / (q < 0 ? up : dn)) ** 2; if (X < 0 || Z < 0 || X >= S.W || Z >= S.H) { E[i] = 9; continue; }
      const o = (Z * S.W + X) * 4, r = S.D[o], g = S.D[o + 1], b = S.D[o + 2]; Y[i] = luma(r, g, b); f[i] = LG[r] - LG[g] * 2 + LG[b]; // dudakta kırmızı da mavi de yeşile göre tenden yüksektir
    }
    const fs = AI.box(f, gw, gh, N > 70 ? 2 : 1), rf = [], rY = []; for (let i = 0; i < n; i++) if (E[i] > 1.15 && E[i] < 2) { rf.push(fs[i]); rY.push(Y[i]); } if (rf.length < 20) return;
    const L = v => Math.log(v + 8), Ys = Math.max(8, Math.min(sk.Y, Math.max(sk.Y * .6, med(rY)))), f0 = Math.max(L(sk[0]) - 2 * L(sk[1]) + L(sk[2]), med(rf));
    const top = []; for (let i = 0; i < n; i++) if (E[i] < .5 && Y[i] > Ys * .38) top.push(fs[i] - f0); if (top.length < 20) return;
    top.sort((a, b) => a - b); const d = Math.min(.6, top[Math.floor(top.length * .84)]), sure = soft(d, .06, .13); if (sure < .05) return; // dudak tenden ayrılmıyor
    const lo = Math.max(.025, d * .24), hi = Math.max(.055, d * .52), M = new Float32Array(n), on = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (E[i] < 1) { M[i] = soft(fs[i] - f0, lo, hi) * soft(Y[i] / Ys, .26, .42) * (1 - soft(E[i], .82, 1)); on[i] = M[i] > .4 ? 1 : 0; }
    // Sivilce gibi küçük parçalar atılır
    const list = []; parts(on, gw, gh, a => list.push(a)); if (!list.length) return; const big = Math.max(...list.map(a => a.length)), keep = new Float32Array(n), good = new Uint8Array(n); let cnt = 0, rim = 0, p0 = gw, p1 = 0;
    for (const a of list) { let near = 0; for (const i of a) if (E[i] < .45) near++; if (a.length < big * .06 || near < a.length * .2) continue; for (const i of a) { good[i] = 1; cnt++; if (E[i] > .8) rim++; const x = i % gw; if (x < p0) p0 = x; if (x > p1) p1 = x; } }
    if (cnt < N * N * .035 || cnt > N * N * .5 || rim > cnt * .16 || p1 - p0 < N * .4) return; // sınırı belli olmayan kızarıklık dudak değildir
    // Ağız içi: üstte ve altta diş ya da karanlık olan orta parça dildir
    for (let k = 0; k < gw; k++) { const runs = []; for (let j = 0; j < gh; j++) if (good[j * gw + k]) { const r = runs[runs.length - 1]; if (r && j - r[1] <= Math.max(1, N * .02)) r[1] = j; else runs.push([j, j]); }
      const gap = (a, b) => { if (b[0] - a[1] > N * .045) return true; for (let j = a[1] + 1; j < b[0]; j++) if (Y[j * gw + k] < Ys * .4) return true; return false; };
      for (let i = 1; i < runs.length; i++) { const p = runs[i - 1][1] + 1, q = runs[i][0]; let lip = true; for (let j = p; j < q; j++) { const o = j * gw + k; if (fs[o] - f0 < d * .08 || Y[o] < Ys * .4) lip = false; } if (lip) for (let j = p; j < q; j++) M[j * gw + k] = Math.max(M[j * gw + k], .8), good[j * gw + k] = 1, keep[j * gw + k] = 1; } // dudağın solgun orta çizgisi
      runs.forEach((r, i) => { const A = i && gap(runs[i - 1], r), B = i < runs.length - 1 && gap(r, runs[i + 1]); let a = r[0]; if (A && B) return; if (A && !B && i === runs.length - 1) a = Math.max(a, r[1] - Math.round(N * .22)); for (let j = a; j <= r[1]; j++) keep[j * gw + k] = 1; }); }
    const wide = AI.box(keep, gw, gh, 1); for (let i = 0; i < n; i++) M[i] *= Math.min(1, wide[i] * 2.2);
    // Yana doğru yumuşatma: tek tük sütun hataları ve kenardaki tırtık gider
    const hr = Math.max(1, Math.round(N * .05)), H = new Float32Array(n); for (let j = 0; j < gh; j++) { let q = 0; const o = j * gw; for (let k = 0; k < hr; k++) q += M[o + k]; for (let k = 0; k < gw; k++) { if (k + hr < gw) q += M[o + k + hr]; if (k > hr) q -= M[o + k - hr - 1]; H[o + k] = soft(q / (2 * hr + 1), .3, .68); } } const B = AI.box(H, gw, gh, 1);
    let Yl = 0, ww = 0; for (let i = 0; i < n; i++) { Yl += B[i] * Y[i]; ww += B[i]; } if (!ww) return; Yl = Math.max(6, Yl / ww);
    // Ruj rengi bulunduğu ışığa uydurulur
    const Yt = luma(...T), goal = Yl * .42 + Yt * clamp(.35 + .65 * Ys / 170, .35, 1) * .58, m = Math.min(1.6, goal / Math.max(4, Yt)); let C = T.map(v => Math.min(255, v * m)); const Yc = luma(...C); if (Yc < goal) { const k = (goal - Yc) / (255 - Yc); C = C.map(v => v + (255 - v) * k); }
    let a0 = gw, a1 = 0, b0 = gh, b1 = 0; for (let i = 0; i < n; i++) if (B[i] > .015) { const k = i % gw, j = i / gw | 0; if (k < a0) a0 = k; if (k > a1) a1 = k; if (j < b0) b0 = j; if (j > b1) b1 = j; }
    const qx = [], qy = []; for (const k of [a0 - 1, a1 + 2]) for (const j of [b0 - 1, b1 + 2]) { const p = k / N - P, q = j / N + Q0; qx.push(cx + (p * u[0] + q * v[0]) * mw); qy.push(cy + (p * u[1] + q * v[1]) * mw); }
    const box = area(Math.min(...qx), Math.min(...qy), Math.max(...qx), Math.max(...qy), c.width, c.height); if (!box) return; const [bl0, bt0, bw, bh] = box;
    const x = c.getContext("2d"), id = x.getImageData(bl0, bt0, bw, bh), D = id.data, amt = s * sure * .86, g0 = d * .02, g1 = Math.max(.04, d * .3), ix = u[0] / mw * N, iy = v[0] / mw * N;
    for (let y = 0, o = 0; y < bh; y++) { const X = bl0 + .5 - cx, Z = bt0 + y + .5 - cy; let a = ((X * u[0] + Z * u[1]) / mw + P) * N - .5, b = ((X * v[0] + Z * v[1]) / mw - Q0) * N - .5;
      for (let q = 0; q < bw; q++, o += 4, a += ix, b += iy) { if (a < 0 || b < 0 || a > gw - 1 || b > gh - 1) continue; let e = look(B, gw, gh, a, b); if (e < .02) continue;
        const r = D[o], g = D[o + 1], bl = D[o + 2], yy = luma(r, g, bl); e *= soft(LG[r] - LG[g] * 2 + LG[bl] - f0, g0, g1) * soft(yy / Ys, .2, .36) * soft(yy / Yl, .34, .52) * amt; if (e < .01) continue; // diş ve karanlık burada da elenir
        const tx = yy / Yl, k = Math.min(tx, 1.25), sh = Math.max(0, yy - Yl * 1.25) * .95; // doku ve parıltı kendi pikselinden
        D[o] = r + (C[0] * k + sh - r) * e; D[o + 1] = g + (C[1] * k + sh - g) * e; D[o + 2] = bl + (C[2] * k + sh - bl) * e; } }
    x.putImageData(id, bl0, bt0);
  }

  /* ---- Kırmızı göz ---- */
  function redEye(c, faces, R) {
    R = R || FULL; let fixed = 0;
    for (const f of faces || []) { const F = frame(f, c.width, c.height, R); if (F && F.S >= 14) for (const p of [F.a, F.b]) if (pupil(c, p, F.S)) fixed++; } return fixed;
  }
  const red = (r, g, b) => r < 60 ? 0 : soft((r - Math.max(g, b)) / r, .5, .64) * soft(r, 60, 85) * (1 - soft((g - b) / r, .17, .28)); // kahverengi gözde yeşil maviden belirgin yüksektir
  function pupil(c, e, S) {
    const q = .27 * S, roi = area(e[0] - q, e[1] - q, e[0] + q, e[1] + q, c.width, c.height); if (!roi) return false;
    const [l, t, w, h] = roi, s = peek(c, l, t, w, h, 110), n = s.W * s.H, k = s.W / w, Sk = S * k, ex = (e[0] - l) * k, ey = (e[1] - t) * s.H / h, V = new Float32Array(n), on = new Uint8Array(n); let any = 0;
    for (let i = 0; i < n; i++) { const o = i * 4; V[i] = red(s.D[o], s.D[o + 1], s.D[o + 2]); if (V[i] > .4) { on[i] = 1; any++; } } if (any < 3) return false;
    let best = null; parts(on, s.W, s.H, a => { if (!best || a.length > best.length) { let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; for (const i of a) { const x = i % s.W, y = i / s.W | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } best = { length: a.length, a, x0, x1, y0, y1 }; } });
    // Gözbebeği küçük, yuvarlak ve göz noktasının dibindedir
    const b = best, bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, mx = (b.x0 + b.x1 + 1) / 2, my = (b.y0 + b.y1 + 1) / 2, D = Math.max(bw, bh), touch = (!b.x0 && l) || (!b.y0 && t) || b.x1 === s.W - 1 || b.y1 === s.H - 1;
    if (touch || D < Math.max(2, .035 * Sk) || D > .25 * Sk || Math.min(bw, bh) < D * .45 || b.length < bw * bh * .5 || Math.hypot(mx - ex, my - ey) > .16 * Sk) return false;
    let sum = 0, cnt = 0; for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) { const d = Math.hypot(x + .5 - mx, y + .5 - my) / D; if (d > .85 && d < 1.3) { const o = (y * s.W + x) * 4; sum += (s.D[o] - Math.max(s.D[o + 1], s.D[o + 2])) / (s.D[o] + 1); cnt++; } }
    if (!cnt || sum / cnt > .44) return false; // çevresi de kırmızıysa ışık ya da boyadır
    let M = new Float32Array(n); for (const i of b.a) M[i] = 1; M = AI.box(M, s.W, s.H, Math.max(1, Math.round(D * .1))); for (let i = 0; i < n; i++) M[i] = Math.min(1, M[i] * 2.4);
    const gr = Math.ceil(D * .25) + 1, X0 = clamp(Math.floor((b.x0 - gr) / k), 0, w - 1), Y0 = clamp(Math.floor((b.y0 - gr) / k), 0, h - 1), X1 = clamp(Math.ceil((b.x1 + 1 + gr) / k), X0 + 1, w), Y1 = clamp(Math.ceil((b.y1 + 1 + gr) / k), Y0 + 1, h);
    const x = c.getContext("2d"), id = x.getImageData(l + X0, t + Y0, X1 - X0, Y1 - Y0), p = id.data;
    for (let y = Y0, o = 0; y < Y1; y++) for (let i = X0; i < X1; i++, o += 4) { let m = look(M, s.W, s.H, (i + .5) * k - .5, (y + .5) * s.H / h - .5); if (m < .02) continue; const r = p[o], g = p[o + 1], bl = p[o + 2]; m *= soft((r - Math.max(g, bl)) / (r + 1), .2, .42); if (!m) continue;
      const v = (g + bl) * .44; p[o] += (v - r) * m; p[o + 1] += (v - g) * m * .8; p[o + 2] += (v - bl) * m * .8; }
    x.putImageData(id, l + X0, t + Y0); return true;
  }

  /* ---- Göz parlatma ---- */
  function eyesBright(c, faces, s, R) {
    R = R || FULL; s = clamp(+s || 0, 0, 1); if (!s || !faces) return c;
    for (const f of faces) { const F = frame(f, c.width, c.height, R); if (!F || F.S < 16) continue; const sk = skinRef(c, F); if (sk) for (const e of [F.a, F.b]) bright(c, F, e, sk, s); } return c;
  }
  function bright(c, F, e, sk, s) {
    const S = F.S, q = .24 * S, roi = area(e[0] - q, e[1] - q, e[0] + q, e[1] + q, c.width, c.height); if (!roi) return;
    const [l, t, w, h] = roi, z = peek(c, l, t, w, h, 110), n = z.W * z.H, kx = z.W / w, ky = z.H / h, sum = sk[0] + sk[1] + sk[2] + 6, cr = sk[0] / sum, cg = sk[1] / sum, sat0 = 1 - Math.min(...sk) / (Math.max(...sk) + 1), Ys = Math.max(12, sk.Y);
    let A = new Float32Array(n), B = new Float32Array(n), Y = new Float32Array(n), any = 0, aw = 0, ay = 0; const el = new Float32Array(n), ci = new Float32Array(n), far = new Float32Array(n);
    for (let y = 0, i = 0; y < z.H; y++) for (let x = 0; x < z.W; x++, i++) {
      const X = (x + .5) / kx + l - e[0], Z = (y + .5) / ky + t - e[1], p = (X * F.u[0] + Z * F.u[1]) / S, v = (X * F.v[0] + Z * F.v[1]) / S, o = i * 4, r = z.D[o], g = z.D[o + 1], b = z.D[o + 2], mx = Math.max(r, g, b); Y[i] = luma(r, g, b);
      el[i] = 1 - soft((p / .23) ** 2 + (v / .125) ** 2, .7, 1); if (!el[i]) continue; const yr = Y[i] / Ys, st = 1 - Math.min(r, g, b) / (mx + 1), su = r + g + b + 6; far[i] = Math.hypot(r / su - cr, g / su - cg); ci[i] = (1 - soft(Math.hypot(p, v * 1.1), .09, .13)) * (.2 + .8 * soft(st, .08, .25)); // renksiz karanlık gözbebeğidir, kara kalmalı
      const white = sat0 < .07 ? soft(yr, 1.04, 1.2) : (1 - soft(st, sat0 * .5, sat0 * .8)) * soft(yr, .5, .75); // akı: tenden belirgin renksiz
      A[i] = white * el[i]; aw += A[i]; ay += A[i] * Y[i];
    }
    const Yw = aw > 3 ? ay / aw : 0; // koyu tende iris, göz akına bakılarak ayrılır
    for (let i = 0; i < n; i++) if (el[i]) { B[i] = ci[i] * el[i] * (1 - A[i]) * Math.max(1 - soft(Y[i] / Ys, .42, .62), Yw ? 1 - soft(Y[i] / Yw, .34, .42) : 0, sat0 < .07 ? 0 : soft(far[i], .05, .09)); any += A[i] + B[i]; }
    if (any < 4) return; A = AI.box(A, z.W, z.H, 1); B = AI.box(B, z.W, z.H, 1); const m = AI.box(Y, z.W, z.H, Math.max(1, Math.round(.022 * S * kx)));
    const x = c.getContext("2d"), id = x.getImageData(l, t, w, h), D = id.data, clip = v => Math.min(v, 246);
    for (let y = 0, o = 0; y < h; y++) { const gy = (y + .5) * ky - .5; for (let i = 0; i < w; i++, o += 4) {
      const gx = (i + .5) * kx - .5, a = look(A, z.W, z.H, gx, gy) * s, b = look(B, z.W, z.H, gx, gy) * s; if (a + b < .015) continue;
      const r = D[o], g = D[o + 1], bl = D[o + 2], yy = luma(r, g, bl), room = 1 - soft(yy, 185, 238), k = 1 + (.13 * a + .24 * b) * room, add = clamp(yy - look(m, z.W, z.H, gx, gy), -18, 18) * .35 * b * room, C = 1 - .3 * a + .18 * b; // akta kızarıklık azalır, iriste renk canlanır
      const n0 = yy * k + add; D[o] = Math.max(r > 246 ? r : 0, clip(n0 + (r - yy) * k * C)); D[o + 1] = Math.max(g > 246 ? g : 0, clip(n0 + (g - yy) * k * C)); D[o + 2] = Math.max(bl > 246 ? bl : 0, clip(n0 + (bl - yy) * k * C)); } }
    x.putImageData(id, l, t);
  }

  /* ---- Sis alma ---- */
  // Kayan pencerede en küçük değer
  function least(a, w, h, r) {
    const pass = (a, n, m, st, ln) => { const o = new Float32Array(a.length), q = new Int32Array(n + 1); for (let k = 0; k < m; k++) { const s = k * ln; let f = 0, e = 0;
      for (let i = 0; i < n + r; i++) { if (i < n) { const v = a[s + i * st]; while (e > f && a[s + q[e - 1] * st] >= v) e--; q[e++] = i; } const j = i - r; if (j < 0) continue; while (q[f] < j - r) f++; o[s + j * st] = a[s + q[f] * st]; } } return o; };
    return pass(pass(a, w, h, 1, w), h, w, w, 1);
  }
  const yok = c => { c.ayni = "Bu fotoğrafta belirgin sis bulunamadı."; return c; };
  function dehaze(c, s) {
    s = clamp(+s || 0, 0, 1); if (!s) return c;
    const { W: w, H: h, D } = peek(c, 0, 0, c.width, c.height, 256), n = w * h, r = Math.max(2, Math.round(Math.max(w, h) / 60)); let dk = new Float32Array(n);
    for (let i = 0; i < n; i++) dk[i] = Math.min(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); dk = least(dk, w, h, r);
    // Sisin rengi: karanlık kanalın en parlak yeri. Aşırı renkliyse sis değildir, renk kaymasın diye sınırlanır.
    const cut = Float32Array.from(dk).sort()[Math.floor(n * .995)], A = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i++) if (dk[i] >= cut) { for (let j = 0; j < 3; j++) A[j] += D[i * 4 + j]; k++; }
    const am = (A[0] + A[1] + A[2]) / k / 3; if (am < 60) return yok(c); for (let j = 0; j < 3; j++) A[j] = clamp(A[j] / k, am * .9, am * 1.1) / 255; const Am = Math.max(...A);
    const near = new Float32Array(n), I = new Float32Array(n), T = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = D[i * 4], b = D[i * 4 + 1], e = D[i * 4 + 2]; near[i] = Math.min(a / A[0], b / A[1], e / A[2]) / 255; I[i] = luma(a, b, e) / 255; T[i] = 1 - near[i] * 255 / (Math.max(a / A[0], b / A[1], e / A[2]) + 1); }
    let vn = 0; const all = new Float32Array(n), patch = least(near, w, h, r), sat = AI.box(T, w, h, r); for (let i = 0; i < n; i++) { const blue = D[i * 4 + 2] / A[2] > D[i * 4] / A[0] + 12; const sky = blue ? soft(sat[i], .1, .3) : 0; patch[i] = Math.min(1, patch[i]) * (1 - sky); if (patch[i] < .85 && sky < .5) all[vn++] = patch[i]; } // mavi gök sis sayılmaz
    if (vn < n * .05) return yok(c); const veil = all.subarray(0, vn).sort(), at = p => veil[Math.floor(vn * p)], dip = soft(Float32Array.from(near).sort()[Math.floor(n * .01)], .04, .12), guven = clamp((s - .5) * 2, 0, 1), black = dip + (1 - dip) * guven * .9, g = Math.max(guven * soft(at(.85), .25, .5), soft(at(.1), .06, .22) * black, .75 * soft(at(.5), .24, .52) * (.3 + .7 * black)) * s; // gerçek siyah varsa resim sisli değil, açık renkli olabilir; Orta ve Güçlü seçilince kullanıcıya güvenilir (önü koyu, uzağı sisli manzara)
    if (g < .02) return yok(c); // net fotoğraf olduğu gibi kalır
    const base = Math.max(0, at(.02)); for (let i = 0; i < n; i++) patch[i] = Math.min(patch[i], base * .75 + patch[i] * (.55 + .35 * guven)); // açık tenli yakın yüz sis sanılmasın
    // Perde miktarı, resmin kendi kenarlarına oturtulur (yönlendirmeli süzgeç)
    const R = r * 4, mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return AI.box(o, w, h, R); }, mI = AI.box(I, w, h, R), mP = AI.box(patch, w, h, R), vI = mul(I, I), cv = mul(I, patch);
    for (let i = 0; i < n; i++) { cv[i] = (cv[i] - mI[i] * mP[i]) / (vI[i] - mI[i] * mI[i] + 1e-3); mP[i] -= cv[i] * mI[i]; } const a = AI.box(cv, w, h, R), b = AI.box(mP, w, h, R), floor = least(near, w, h, 1);
    for (let i = 0; i < n; i++) T[i] = 1 - clamp(Math.min(a[i] * I[i] + b[i], floor[i] * .97), 0, 1) * g * .92; const t = AI.box(T, w, h, 1); // siyahlar ezilmesin: perde hiçbir pikselden koyu olamaz
    let m0 = 0, m1 = 0; for (let i = 0; i < n; i++) { t[i] = Math.max(.3, t[i]); m0 += I[i]; m1 += Math.max(0, (I[i] - Am * (1 - t[i])) / t[i]); } const gain = clamp(1 + (m0 / Math.max(1, m1) - 1) * .3, 1, Math.max(1, Math.min(1.1, .97 / Am)));
    // (I - A(1-t)) / t tam olarak iki karışım kipiyle yapılır: önce color-burn çıkarır, sonra color-dodge böler. Büyük resmin pikselleri hiç okunmaz.
    const [bc, bx] = make(w, h, true), [dc, dx] = make(w, h, true), bi = bx.createImageData(w, h), di = dx.createImageData(w, h);
    for (let i = 0, o = 0; i < n; i++, o += 4) { for (let j = 0; j < 3; j++) { const q = Math.round(255 * (1 - A[j] * (1 - t[i]))) / 255; bi.data[o + j] = q * 255 + .01; di.data[o + j] = 255 * Math.max(0, 1 - t[i] / (q * gain)); } bi.data[o + 3] = di.data[o + 3] = 255; }
    bx.putImageData(bi, 0, 0); dx.putImageData(di, 0, 0);
    blend(c, D, (x, W, H) => { x.globalCompositeOperation = "color-burn"; x.drawImage(bc, 0, 0, W, H); x.globalCompositeOperation = "color-dodge"; x.drawImage(dc, 0, 0, W, H); }); free(bc); free(dc); return c;
  }

  /* ---- Minyatür ---- */
  function tilt(c, y, band, s) {
    const W = c.width, H = c.height, [out, x] = make(W, H); x.drawImage(c, 0, 0); s = clamp(+s || 0, 0, 1); y = clamp(+y || 0, 0, 1); band = clamp(+band || 0, 0, 1); const top = s * .014 * Math.max(W, H); let src = c;
    [.09, .2, .45, 1].forEach((f, i) => { const sig = top * f; if (sig < .6) return;
      const from = band + i * .1, to = from + .13; if (y - from <= 0 && y + from >= 1) return; // bu kat resme değmiyor
      const k = Math.min(1, 1.1 / sig), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)); const raw = scaled(src, 0, 0, src.width, src.height, w, h); if (src !== c) free(src); src = raw; let b; { const d = scaled(raw, 0, 0, w, h, w / 2, h / 2); b = scaled(d, 0, 0, d.width, d.height, w, h); free(d); }
      while (b.width * 3 < W && b.width * b.height < 25e4) { const n = scaled(b, 0, 0, b.width, b.height, Math.min(W, b.width * 2), Math.min(H, b.height * 2)); free(b); b = n; } // ikişer kat büyüyünce kare iz kalmaz
      const bh = b.height; paint(b, x => { x.globalCompositeOperation = "destination-in"; const g = x.createLinearGradient(0, (y - to) * bh, 0, (y + to) * bh); for (let q = 0; q <= 8; q++) { const e = soft(q, 0, 8), at = (from + (to - from) * q / 8) / to / 2; g.addColorStop(clamp(.5 - at, 0, 1), `rgba(0,0,0,${e})`); g.addColorStop(clamp(.5 + at, 0, 1), `rgba(0,0,0,${e})`); } x.fillStyle = g; x.fillRect(0, 0, b.width, bh); });
      x.drawImage(b, 0, 0, W, H); free(b); }); if (src !== c) free(src); return out;
  }

  /* ---- Ayna ---- */
  function mirror(c, kind) {
    const W = c.width, H = c.height, [o, x] = make(W, H), side = kind === "left" || kind === "right", n = side ? W : H, a = Math.ceil(n / 2), b = n - a, far = kind === "right" || kind === "bottom", s = far ? n - a : 0, m = far ? n - b : 0;
    if (side) x.drawImage(c, s, 0, a, H, s, 0, a, H); else x.drawImage(c, 0, s, W, a, 0, s, W, a);
    if (b) { x.save(); if (side) { x.translate(W, 0); x.scale(-1, 1); x.drawImage(c, m, 0, b, H, m, 0, b, H); } else { x.translate(0, H); x.scale(1, -1); x.drawImage(c, 0, m, W, b, 0, m, W, b); } x.restore(); } return o;
  }

  /* ---- Bölme ---- */
  function split(c, cols, rows, oran = 1) { // oran: her parçanın en/boy oranı
    cols = Math.max(1, Math.round(+cols || 1)); rows = Math.max(1, Math.round(+rows || 1)); const n = Math.floor(Math.min(c.width / cols, c.height * oran / rows)), b = Math.floor(n / oran), l = Math.floor((c.width - n * cols) / 2), t = Math.floor((c.height - b * rows) / 2), out = []; if (n < 1 || b < 1) return out;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { const [p, x] = make(n, b); x.drawImage(c, l + k * n, t + r * b, n, b, 0, 0, n, b); out.push(p); } return out;
  }

  /* ---- Anlık fotoğraf ---- */
  function polaroid(c, text, font = "Imza, cursive") {
    const k = Math.min(1, 2400 / Math.max(c.width, c.height)), w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k)), u = Math.min(Math.max(w, h) * .75, Math.min(w, h) * 1.2), m = Math.max(2, Math.round(u * .065)), bot = Math.max(4, Math.round(u * .24)), W = w + 2 * m, H = h + m + bot, [o, x] = make(W, H);
    x.fillStyle = "#fbf8f1"; x.fillRect(0, 0, W, H); const g = x.createLinearGradient(0, 0, W * .35, H); g.addColorStop(0, "rgba(255,255,255,.5)"); g.addColorStop(.5, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(120,98,66,.09)"); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const e = Math.max(1, Math.round(u * .0022)); x.fillStyle = "rgba(70,56,38,.16)"; x.fillRect(m - e, m - e, w + 2 * e, h + 2 * e); x.fillStyle = "#fff"; x.fillRect(m, m, w, h); // fotoğraf kağıda hafif gömülü durur
    if (k < 1) { const s = scaled(c, 0, 0, c.width, c.height, w, h); x.drawImage(s, m, m); free(s); } else x.drawImage(c, m, m);
    text = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    if (text) { const max = W - 2.4 * m; let fs = bot * .46; const set = () => { x.font = `${fs}px ${font}`; }; set(); const tw = x.measureText(text).width; if (tw > max) { fs = Math.max(1, fs * max / tw * .99); set(); }
      x.fillStyle = "#2c2a30"; x.textAlign = "center"; x.textBaseline = "alphabetic"; const q = x.measureText(text), up = q.actualBoundingBoxAscent || fs * .7, dn = q.actualBoundingBoxDescent || fs * .2; x.fillText(text, W / 2, m + h + bot * .5 + (up - dn) / 2, max); }
    return o;
  }

  /* ---- İki renk ---- */
  function duo(c, dark, light) {
    const a = hex(dark), b = hex(light), { D } = peek(c, 0, 0, c.width, c.height, 128), hist = new Float64Array(256); let n = 0; for (let i = 0; i < D.length; i += 4) if (D[i + 3] > 127) { hist[luma(D[i], D[i + 1], D[i + 2]) | 0]++; n++; } if (!n) return c;
    const at = p => { let s = 0, i = 0; while (i < 255 && (s += hist[i]) < n * p) i++; return i / 255; }; let lo = Math.min(.22, at(.01)), hi = Math.max(.72, at(.99)); if (at(.99) - at(.01) < .3) { lo = 0; hi = 1; } // soluk fotoğrafta karşıtlık açılır, düz renge dokunulmaz
    const fill = (x, op, v, W, H) => { if (op === "lighter" || op === "difference" || op === "color-dodge" ? v.every(e => e < .5) : op !== "saturation" && v.every(e => e > 254.5)) return; x.globalCompositeOperation = op; x.fillStyle = css(v); x.fillRect(0, 0, W, H); };
    const top = (hi - lo) / (1 - lo), same = v => [v, v, v];
    // Gri ton × fark, sonra koyu renk eklenir. Açık rengin daha düşük olduğu kanal ters çevrilir.
    return blend(c, D, (x, W, H) => { fill(x, "saturation", same(0), W, H); if (lo > .015) fill(x, "color-burn", same(255 * (1 - lo)), W, H); if (top < .985) fill(x, "color-dodge", same(255 * (1 - top)), W, H);
      fill(x, "multiply", a.map((v, j) => Math.abs(b[j] - v)), W, H); fill(x, "difference", a.map((v, j) => b[j] < v ? v : 0), W, H); fill(x, "lighter", a.map((v, j) => b[j] < v ? 0 : v), W, H); });
  }

  return { sticker, lips, redEye, eyesBright, dehaze, tilt, mirror, split, polaroid, duo };
})();
