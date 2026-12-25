"use strict";
// Yapay zeka parçaları, hepsi cihazda çalışır, internete istek atmaz:
//  upscale: Real-ESRGAN ile netleştirme, faces: YuNet ile yüz bulma, subject: U-2-Net ile kişi/nesne ayırma
const AI = (() => {
  let base = null, sr = null; const nets = {};
  const script = src => new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error("Yapay zeka dosyası yüklenemedi. İnternete bağlanıp tekrar dene.")); }; document.head.append(s);
  });
  const start = () => base ||= (async () => {
    if (!window.tf) await script("tf.min.js");
    if (!await tf.setBackend("webgl")) throw new Error("Yapay zeka bu cihazın ekran kartında çalışmıyor.");
    await tf.ready();
  })().catch(e => { base = null; throw e; });
  function floats(b64) { // yarım duyarlık -> tam
    const raw = atob(b64), n = raw.length / 2, f = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const h = raw.charCodeAt(2 * i) | raw.charCodeAt(2 * i + 1) << 8, e = h >> 10 & 31, m = h & 1023;
      f[i] = (h & 32768 ? -1 : 1) * (e ? Math.pow(2, e - 15) * (1 + m / 1024) : m / 16777216);
    }
    return f;
  }
  const taker = f => { let p = 0; return Object.assign(shape => { const k = shape.reduce((a, b) => a * b), t = tf.tensor(f.subarray(p, p + k), shape); p += k; return t; }, { end: () => { if (p !== f.length) throw new Error("Model dosyası bozuk."); } }); };

  /* ---- Netleştirme ---- */
  const loadSR = () => sr ||= (async () => {
    await start(); if (!window.BERRAK_MODEL) await script("model.js");
    const take = taker(floats(window.BERRAK_MODEL)), net = [];
    for (let i = 0; i < 34; i++) {
      const I = i ? 64 : 3, O = i === 33 ? 48 : 64;
      net.push({ w: take([3, 3, I, O]), b: take([O]), a: i < 33 ? take([1, 1, 64]) : null });
    }
    take.end(); window.BERRAK_MODEL = " "; return net;
  })().catch(e => { sr = null; throw e; });
  const run = (net, px) => tf.tidy(() => {
    const x = tf.browser.fromPixels(px).toFloat().div(255).expandDims(0); let y = x;
    for (const l of net) y = tf.fused.conv2d({ x: y, filter: l.w, strides: 1, pad: "same", bias: l.b, activation: l.a ? "prelu" : "linear", preluActivationWeights: l.a || undefined });
    y = tf.depthToSpace(y, 4, "NHWC");
    return y.add(tf.image.resizeNearestNeighbor(x, [x.shape[1] * 4, x.shape[2] * 4])).clipByValue(0, 1).squeeze([0]);
  });
  // src: kanvas. 4 kat büyük bir kanvas döndürür. alive() false olursa durur.
  async function upscale(src, alive, step, tile) {
    const net = await loadSR();
    const w = src.width, h = src.height, pad = 22, S = tile + 2 * pad, sw = Math.min(S, w), sh = Math.min(S, h);
    const sx = src.getContext("2d"), out = document.createElement("canvas"); out.width = w * 4; out.height = h * 4;
    const ox = out.getContext("2d"), nx = Math.ceil(w / tile), ny = Math.ceil(h / tile), t0 = performance.now();
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!alive()) return null;
      const x = i * tile, y = j * tile, tw = Math.min(tile, w - x), th = Math.min(tile, h - y);
      const wx = Math.max(0, Math.min(x - pad, w - sw)), wy = Math.max(0, Math.min(y - pad, h - sh));
      const r = run(net, sx.getImageData(wx, wy, sw, sh)), px = await tf.browser.toPixels(r); r.dispose();
      ox.putImageData(new ImageData(px, sw * 4, sh * 4), wx * 4, wy * 4, (x - wx) * 4, (y - wy) * 4, tw * 4, th * 4);
      k++; const left = (performance.now() - t0) / k * (nx * ny - k) / 1000;
      step(k / (nx * ny), k > 1 ? left : null);
    }
    return out;
  }

  /* ---- İşlem listesiyle çalışan küçük modeller ---- */
  const loadNet = (file, name) => nets[name] ||= (async () => {
    await start(); if (!window[name]) await script(file);
    const m = window[name], take = taker(floats(m.w));
    const g = m.g.map(q => q[0] === "c" ? [...q, take(q[3]), take([q[7] ? q[3][2] : q[3][3]])] : q);
    take.end(); m.w = ""; return { g, o: m.o };
  })().catch(e => { nets[name] = null; throw e; });
  // q[7]: derinlikli evrişim, ağırlığı [h,w,kanal,1]
  const rest = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
  // İlk kullanımda ekran kartı programlarını arka planda derletir, yoksa ekran saniyelerce donar
  async function warm(net, x) {
    const key = x.shape.join(), be = tf.backend(); if ((net.warm ||= new Set()).has(key) || !be.checkCompileCompletionAsync) return;
    const y = tf.zeros(x.shape); tf.env().set("ENGINE_COMPILE_ONLY", true);
    try { (await walk(net, y)).forEach(q => q.dispose()); } finally { tf.env().set("ENGINE_COMPILE_ONLY", false); }
    await be.checkCompileCompletionAsync(); be.getUniformLocations(); net.warm.add(key);
  }
  const exec = async (net, x) => { await warm(net, x); return walk(net, x); };
  async function walk(net, x) { // ara sonuçları işi bitince siler, telefonda bellek taşmasın
    const left = {}, T = { 0: x }, ins = q => q[0] === "k" ? q[1] : q[0] === "a" ? [q[1], q[2]] : [q[1]], keep = new Set(net.o);
    for (const q of net.g) for (const i of ins(q)) left[i] = (left[i] || 0) + 1;
    let t0 = performance.now();
    for (const q of net.g) {
      if (performance.now() - t0 > 30) { await rest(); t0 = performance.now(); } // ekran donmasın
      const a = T[ins(q)[0]]; let o, y;
      switch (q[0]) {
        case "c": { const [, , out, , s, d, relu, deep, w, b] = q, pad = s > 1 ? 1 : "same", c = { x: a, filter: w, strides: s, pad, dilations: d, bias: b, activation: relu ? "relu" : "linear", dimRoundingMode: s > 1 ? "floor" : undefined }; o = out; y = deep ? tf.fused.depthwiseConv2d(c) : tf.fused.conv2d(c); break; }
        case "p": o = q[2]; y = tf.maxPool(a, 2, 2, "valid"); break;
        case "z": o = q[2]; y = tf.image.resizeBilinear(a, [q[3], q[4]], false, true); break;
        case "u": o = q[2]; y = tf.image.resizeNearestNeighbor(a, [a.shape[1] * 2, a.shape[2] * 2]); break;
        case "k": o = q[2]; y = tf.concat(q[1].map(i => T[i]), 3); break;
        case "a": o = q[3]; y = tf.add(a, T[q[2]]); break;
        case "s": o = q[2]; y = tf.sigmoid(a); break;
      }
      T[o] = y;
      for (const i of ins(q)) if (!--left[i] && !keep.has(i)) { T[i].dispose(); delete T[i]; }
    }
    return net.o.map(i => T[i]);
  }
  const canvas = (src, w, h, W = w, H = h) => { const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, w, h); return c; };

  /* ---- Yüz bulma: 0..1 oranında kutular ---- */
  async function detect(net, src, side) {
    const k = side / Math.max(src.width, src.height), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
    const W = side, H = side, c = canvas(src, w, h, W, H);
    const x = tf.tidy(() => tf.reverse(tf.browser.fromPixels(c).toFloat(), 2).expandDims(0)), t = await exec(net, x), d = await Promise.all(t.map(q => q.data())); t.forEach(q => q.dispose());
    const sg = v => 1 / (1 + Math.exp(-v)), out = [];
    [8, 16, 32].forEach((s, i) => { const cols = W / s, n = cols * H / s, cls = d[i], obj = d[i + 3], bb = d[i + 6], kp = d[i + 9];
      for (let p = 0; p < n; p++) { const score = Math.sqrt(sg(cls[p]) * sg(obj[p])); if (score < .7) continue;
        const cx = (p % cols + bb[p * 4]) * s, cy = ((p / cols | 0) + bb[p * 4 + 1]) * s, bw = Math.exp(bb[p * 4 + 2]) * s, bh = Math.exp(bb[p * 4 + 3]) * s;
        if (cx < w && cy < h) out.push({ x: (cx - bw / 2) / w, y: (cy - bh / 2) / h, w: bw / w, h: bh / h, score, pts: [0, 1, 2, 3, 4].map(k => [(kp[p * 10 + 2 * k] + p % cols) * s / w, (kp[p * 10 + 2 * k + 1] + (p / cols | 0)) * s / h]) }); } });
    return out;
  }
  async function faces(src) {
    const net = await loadNet("model-yuz.js", "BERRAK_YUZ"), big = Math.max(src.width, src.height), all = [];
    for (const s of [320, 640, 1280]) if (s <= 640 || big > 700) all.push(...await detect(net, src, s)); // küçük boy büyük yüzleri, büyük boy uzaktakileri yakalar
    const keep = []; for (const f of all.sort((a, b) => b.score - a.score)) {
      if (keep.every(g => { const iw = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), ih = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y), I = iw > 0 && ih > 0 ? iw * ih : 0; return I < .3 * Math.min(f.w * f.h, g.w * g.h); })) keep.push(f); }
    return keep;
  }

  /* ---- Kişi/nesne maskesi: opaklığı maske olan kanvas ---- */
  function box(a, w, h, r) { // yarıçapı r olan ortalama
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let x = 0; x < Math.min(r, w); x++) { s += a[y * w + x]; n++; }
      for (let x = 0; x < w; x++) { if (x + r < w) { s += a[y * w + x + r]; n++; } if (x - r - 1 >= 0) { s -= a[y * w + x - r - 1]; n--; } t[y * w + x] = s / n; } }
    for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = 0; y < Math.min(r, h); y++) { s += t[y * w + x]; n++; }
      for (let y = 0; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; n--; } o[y * w + x] = s / n; } }
    return o;
  }
  async function subject(src) {
    const net = await loadNet("model-arka.js", "BERRAK_ARKA"), N = 320, small = canvas(src, N, N);
    const x = tf.tidy(() => { const p = tf.browser.fromPixels(small).toFloat(); return p.div(tf.maximum(p.max(), 1e-6)).sub([.485, .456, .406]).div([.229, .224, .225]).expandDims(0); });
    const [t] = await exec(net, x), d = await t.data(); t.dispose();
    let lo = 1, hi = 0; for (const v of d) { lo = Math.min(lo, v); hi = Math.max(hi, v); } if (hi < .35) return null;
    const m = canvas(small, N, N), mx = m.getContext("2d"), id = mx.createImageData(N, N);
    for (let i = 0; i < d.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = (d[i] - lo) / (hi - lo) * 255; id.data[i * 4 + 3] = 255; } mx.putImageData(id, 0, 0);
    // Kenarları fotoğrafın kendi çizgilerine oturt (yönlendirmeli süzgeç)
    const k = Math.min(1, 768 / Math.max(src.width, src.height)), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k)), n = w * h;
    const g = canvas(src, w, h).getContext("2d").getImageData(0, 0, w, h).data, q = canvas(m, w, h), pd = q.getContext("2d").getImageData(0, 0, w, h), P = new Float32Array(n), I = new Float32Array(n), II = new Float32Array(n), IP = new Float32Array(n);
    for (let i = 0; i < n; i++) { I[i] = (g[i * 4] * .299 + g[i * 4 + 1] * .587 + g[i * 4 + 2] * .114) / 255; P[i] = pd.data[i * 4] / 255; II[i] = I[i] * I[i]; IP[i] = I[i] * P[i]; }
    const r = Math.max(2, Math.round(Math.max(w, h) / 110)), mi = box(I, w, h, r), mp = box(P, w, h, r), ii = box(II, w, h, r), ip = box(IP, w, h, r), A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0; i < n; i++) { A[i] = (ip[i] - mi[i] * mp[i]) / (ii[i] - mi[i] * mi[i] + 6e-4); B[i] = mp[i] - A[i] * mi[i]; }
    const a = box(A, w, h, r), b = box(B, w, h, r);
    for (let i = 0; i < n; i++) { const v = Math.min(1, Math.max(0, (a[i] * I[i] + b[i] - .15) / .7)); pd.data[i * 4 + 3] = v * v * (3 - 2 * v) * 255; }
    q.getContext("2d").putImageData(pd, 0, 0); return q;
  }
  return { upscale, faces, subject, box };
})();
