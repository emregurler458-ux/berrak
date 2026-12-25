"use strict";
// Yapay zeka parçaları, hepsi cihazda çalışır, internete istek atmaz:
//  upscale: Real-ESRGAN ile netleştirme, faces: YuNet ile yüz bulma, subject: U-2-Net ile kişi/nesne ayırma
const AI = (() => {
  let base = null, sr = null, gone = null, gen = 0; const nets = {};
  const script = src => new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error("Yapay zeka dosyası yüklenemedi. İnternete bağlanıp tekrar dene.")); }; document.head.append(s);
  });
  const start = () => base ||= (async () => {
    if (!window.tf) await script("tf.min.js");
    if (!await tf.setBackend("webgl")) throw new Error("Yapay zeka bu cihazda çalışmıyor. Diğer araçları kullanabilirsin.");
    await tf.ready();
    // Kullanılmayan ekran kartı belleğini biriktirme, telefonda bağlam düşer
    tf.env().set("WEBGL_DELETE_TEXTURE_THRESHOLD", matchMedia("(pointer:coarse)").matches ? 96e6 : 256e6);
    const c = tf.backend().gpgpu.gl.canvas; gone = new Promise((_, no) => c.addEventListener("webglcontextlost", () => no(new Error("kayip")), { once: true })); gone.catch(() => {});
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
    take.end(); window.BERRAK_MODEL = undefined; return net;
  })().catch(e => { sr = null; throw e; });
  const run = (net, px) => tf.tidy(() => {
    const x = tf.browser.fromPixels(px).toFloat().div(255).expandDims(0); let y = x;
    for (const l of net) y = tf.fused.conv2d({ x: y, filter: l.w, strides: 1, pad: "same", bias: l.b, activation: l.a ? "prelu" : "linear", preluActivationWeights: l.a || undefined });
    y = tf.depthToSpace(y, 4, "NHWC");
    return y.add(tf.image.resizeNearestNeighbor(x, [x.shape[1] * 4, x.shape[2] * 4])).clipByValue(0, 1).squeeze([0]);
  });
  // WebGPU olan cihazda aynı model yaklaşık 14 kat hızlı çalışır. Yoksa ya da hata verirse WebGL yolu kullanılır.
  let quick = null; const fast = () => quick ||= (async () => {
    if (!navigator.gpu) return null; if (typeof HIZLI === "undefined") await script("hizli.js"); if (!window.BERRAK_MODEL) await script("model.js");
    const f = floats(window.BERRAK_MODEL); window.BERRAK_MODEL = undefined; return HIZLI.make(f);
  })().catch(e => { console.warn("WebGPU kullanılamadı:", e.message); return null; });
  async function upscaleAny(...a) {
    const g = await fast(); if (g && !g.lost) try { return await g.upscale(...a.slice(0, 3)); } catch (e) { console.warn("WebGPU yarıda kaldı:", e.message); g.free(); quick = Promise.resolve(null); }
    else if (g) quick = null; // bağlantı kopmuş: bu kez WebGL, sonrakinde yeniden dene
    return slow(...a);
  }
  // src: kanvas. 4 kat büyük bir kanvas döndürür. alive() false olursa durur.
  async function upscale(src, alive, step, tile) {
    const net = await loadSR(), g0 = gen;
    const w = src.width, h = src.height, pad = 16, S = tile + 2 * pad, sw = Math.min(S, w), sh = Math.min(S, h);
    const sx = src.getContext("2d"), out = document.createElement("canvas"); out.width = w * 4; out.height = h * 4;
    const ox = out.getContext("2d"), nx = Math.ceil(w / tile), ny = Math.ceil(h / tile), t0 = performance.now();
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!alive()) return null; stale(g0);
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
  const exec = async (net, x) => { await warm(net, x); return walk(net, x); }, stale = g => { if (g !== gen) throw new Error("kayip"); };
  async function walk(net, x) { if (net.graph) return walkGraph(net, x); // ara sonuçları işi bitince siler, telefonda bellek taşmasın
    const left = {}, T = { 0: x }, ins = q => q[0] === "k" ? q[1] : q[0] === "a" ? [q[1], q[2]] : [q[1]], keep = new Set(net.o);
    for (const q of net.g) for (const i of ins(q)) left[i] = (left[i] || 0) + 1;
    let t0 = performance.now(); const g0 = gen;
    for (const q of net.g) {
      if (performance.now() - t0 > 30) { await rest(); stale(g0); t0 = performance.now(); } // ekran donmasın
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
  // Arka plandan kalan kopuk ve silik lekeleri atar. İkinci kişi ya da büyük nesne kalır.
  function islands(V, P, w, h, r) {
    const n = w * h, id = new Int32Array(n), st = new Int32Array(n), L = [null];
    for (let s = 0; s < n; s++) { if (id[s] || V[s] <= .5) continue; let top = 0, area = 0, sum = 0; const k = L.length; st[top++] = s; id[s] = k;
      while (top) { const i = st[--top], x = i % w; area++; sum += P[i]; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !id[j] && V[j] > .5) { id[j] = k; st[top++] = j; } }
      L.push({ area, sure: sum / area }); }
    if (L.length < 2) return; const big = Math.max(...L.slice(1).map(q => q.area * q.sure)), ok = L.map(q => q && (q.area * q.sure >= big * .3 || (q.area * q.sure >= big * .04 && q.sure > .85)));
    const K = new Float32Array(n); for (let i = 0; i < n; i++) K[i] = ok[id[i]] ? 1 : 0;
    const near = box(K, w, h, r * 2); for (let i = 0; i < n; i++) V[i] *= K[i] ? 1 : id[i] ? 0 : Math.min(1, near[i] * 8);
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
    const V = new Float32Array(n); for (let i = 0; i < n; i++) { const v = Math.min(1, Math.max(0, (a[i] * I[i] + b[i] - .15) / .7)); V[i] = v * v * (3 - 2 * v); }
    islands(V, P, w, h, r); for (let i = 0; i < n; i++) pd.data[i * 4 + 3] = V[i] * 255;
    q.getContext("2d").putImageData(pd, 0, 0); return q;
  }
  /* ---- Genel grafik: renklendirme ve nesne silme. Dosyaları ilk kullanımda iner. ---- */
  let R = null;
  const HALF = () => { const f = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const e = h >> 10 & 31, k = h & 1023; f[h] = (h & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + k / 1024) : k / 16777216); } return f; };
  async function readGraph(files) { // dosyaları indirir, listeyi ve ağırlıkları açar
    const part = await Promise.all(files.map(async f => { const q = await fetch(f).catch(() => null); if (!q || !q.ok) throw new Error("Bu özelliğin dosyası indirilemedi. İnternete bağlanıp tekrar dene."); return new Uint8Array(await q.arrayBuffer()); }));
    const all = new Uint8Array(part.reduce((s, p) => s + p.length, 0)); let p = 0; for (const q of part) { all.set(q, p); p += q.length; }
    const n = new DataView(all.buffer).getUint32(0, true), m = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))), h = new Uint16Array(all.buffer.slice(4 + n)), f = new Float32Array(h.length), H = HALF(); for (let i = 0; i < h.length; i++) f[i] = H[h[i]]; return { m, f };
  }
  const loadGraph = files => nets[files[0]] ||= (async () => {
    await start(); if (!window.GRAF) await script("graf.js"); R ||= GRAF(tf); const { m, f } = await readGraph(files), big = new Set(m.w), C = {};
    let p = 0; for (const i of m.w) { const s = m.c[i][0], k = s.reduce((a, b) => a * b, 1); C[i] = { t: tf.tensor(f.subarray(p, p + k), s), f: false }; p += k; } if (p !== f.length) throw new Error("Model dosyası bozuk.");
    for (const i in m.c) if (!big.has(+i)) { const [s, d, int] = m.c[i]; C[i] = { t: tf.tensor(d, s, int ? "int32" : "float32"), d, f: false }; }
    for (const [op, X, , A] of m.g) if (op === "Conv") { const w = C[X[1]]; if (!w.k) { w.s = [...w.t.shape]; w.k = tf.tidy(() => tf.transpose(w.t, (A.group || 1) > 1 ? [2, 3, 0, 1] : [2, 3, 1, 0])); w.t.dispose(); } }
    return { g: m.g, o: m.o, C, graph: true };
  })().catch(e => { nets[files[0]] = null; throw e; });
  async function walkGraph(net, x) {
    const V = { 0: { t: x, f: false } }, left = {}; for (const [, X] of net.g) for (const i of X) left[i] = (left[i] || 0) + 1;
    let t0 = performance.now(); const g0 = gen;
    for (const [op, X, o, A] of net.g) {
      if (performance.now() - t0 > 30) { await rest(); stale(g0); t0 = performance.now(); }
      let q; const y = tf.tidy(() => { q = R.run(op, X.map(i => i < 0 ? undefined : V[i] || net.C[i]), A); return q.t; }); V[o] = { t: y, f: q.f };
      for (const i of X) if (i >= 0 && V[i] && !--left[i] && i !== net.o) { V[i].t.dispose(); delete V[i]; }
    }
    const v = V[net.o], y = tf.tidy(() => R.plain(v).clone()); v.t.dispose(); return [y];
  }
  // Siyah beyaz fotoğraf için renk tahmini: küçük, renkli bir kopya döndürür. Ayrıntı fotoğrafın kendisinde kalır.
  async function colorize(src) {
    const net = await loadGraph(["renk-1.bin"]), N = 256, d = canvas(src, N, N).getContext("2d").getImageData(0, 0, N, N).data, L = new Float32Array(N * N);
    const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, LUT = Float32Array.from({ length: 256 }, (_, i) => lin(i)), light = (d, i) => { const Y = LUT[d[i]] * .2126 + LUT[d[i + 1]] * .7152 + LUT[d[i + 2]] * .0722; return Y > .008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y; };
    for (let i = 0; i < L.length; i++) L[i] = light(d, i * 4) / 50 - 1;
    const [y] = await exec(net, tf.tensor(L, [1, 1, N, N])), ab = await y.data(); y.dispose();
    const m = canvas(src, N, N), mx = m.getContext("2d"), id = mx.createImageData(N, N); for (let i = 0; i < N * N; i++) { id.data[i * 4] = ab[i] + 128; id.data[i * 4 + 1] = ab[N * N + i] + 128; id.data[i * 4 + 3] = 255; } mx.putImageData(id, 0, 0);
    const k = Math.min(1, 640 / Math.max(src.width, src.height)), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k)), n = w * h, G = canvas(src, w, h), gx = G.getContext("2d"), g = gx.getImageData(0, 0, w, h), q = canvas(m, w, h).getContext("2d").getImageData(0, 0, w, h).data;
    const I = new Float32Array(n), II = new Float32Array(n), r = Math.max(2, Math.round(Math.max(w, h) / 80)); for (let i = 0; i < n; i++) { I[i] = light(g.data, i * 4) / 100; II[i] = I[i] * I[i]; }
    const mi = box(I, w, h, r), ii = box(II, w, h, r), out = [0, 1].map(c => { const P = new Float32Array(n), IP = new Float32Array(n), A = new Float32Array(n), Bb = new Float32Array(n); for (let i = 0; i < n; i++) { P[i] = q[i * 4 + c] - 128; IP[i] = P[i] * I[i]; }
      const mp = box(P, w, h, r), ip = box(IP, w, h, r); for (let i = 0; i < n; i++) { A[i] = (ip[i] - mi[i] * mp[i]) / (ii[i] - mi[i] * mi[i] + 2e-3); Bb[i] = mp[i] - A[i] * mi[i]; } const a = box(A, w, h, r), b = box(Bb, w, h, r); for (let i = 0; i < n; i++) P[i] = a[i] * I[i] + b[i]; return P; });
    const fi = v => v > 6 / 29 ? v ** 3 : (v - 4 / 29) * 3 * (6 / 29) ** 2, gm = v => 255 * (v <= .0031308 ? 12.92 * Math.max(0, v) : 1.055 * v ** (1 / 2.4) - .055);
    for (let i = 0; i < n; i++) { const fy = (I[i] * 100 + 16) / 116, X = .95047 * fi(fy + out[0][i] / 500), Y = fi(fy), Z = 1.08883 * fi(fy - out[1][i] / 200);
      g.data[i * 4] = gm(3.2406 * X - 1.5372 * Y - .4986 * Z); g.data[i * 4 + 1] = gm(-.9689 * X + 1.8758 * Y + .0415 * Z); g.data[i * 4 + 2] = gm(.0557 * X - .204 * Y + 1.057 * Z); }
    gx.putImageData(g, 0, 0); return G;
  }
  // src: 512x512 kanvas, hole: silinecek yerleri 1 olan dizi. Dolgulu 512x512 kanvas döndürür.
  const SIL = ["sil-1-1.bin", "sil-1-2.bin"]; let quickErase = null;
  const fastErase = () => quickErase ||= (async () => {
    if (!navigator.gpu || !await navigator.gpu.requestAdapter()) return null; if (typeof HIZLI === "undefined") await script("hizli.js"); const { m, f } = await readGraph(SIL), W = {}; let p = 0;
    for (const i of m.w) { const s = m.c[i][0], k = s.reduce((a, b) => a * b, 1); W[i] = { s, d: f.subarray(p, p += k) }; } if (p !== f.length) throw new Error("Model dosyası bozuk.");
    for (const i in m.c) if (!W[i]) { const [s, d] = m.c[i]; W[i] = { s, d: Float32Array.from([d].flat()) }; } return HIZLI.graph(m, W, 512);
  })().catch(e => { quickErase = null; if (/indirilemedi|yüklenemedi/.test(e.message)) throw e; console.warn("WebGPU kullanılamadı:", e.message); quickErase = Promise.resolve(null); return null; });
  async function eraseAny(src, hole) {
    const g = await fastErase(); if (g && g.lost) quickErase = null; else if (g) try {
      const N = 512 * 512, d = src.getContext("2d").getImageData(0, 0, 512, 512).data, a = new Float32Array(N * 4); for (let i = 0; i < N; i++) { const k = hole[i] ? 0 : 1; a[i * 4] = k - .5; for (let c = 0; c < 3; c++) a[i * 4 + c + 1] = k * (d[i * 4 + c] / 127.5 - 1); }
      const v = await g.run(a), o = canvas(src, 512, 512), x = o.getContext("2d"); for (let i = 3; i < v.length; i += 4) v[i] = d[i]; x.putImageData(new ImageData(v, 512, 512), 0, 0); return o;
    } catch (e) { console.warn("WebGPU yarıda kaldı:", e.message); g.free(); quickErase = Promise.resolve(null); }
    return slowErase(src, hole);
  }
  async function erase(src, hole) {
    const net = await loadGraph(SIL), N = 512 * 512, d = src.getContext("2d").getImageData(0, 0, 512, 512), a = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { const k = hole[i] ? 0 : 1; a[i] = k - .5; for (let c = 0; c < 3; c++) a[N * (c + 1) + i] = k * (d.data[i * 4 + c] / 127.5 - 1); }
    const [y] = await exec(net, tf.tensor(a, [1, 4, 512, 512])), v = await y.data(); y.dispose();
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) d.data[i * 4 + c] = v[N * c + i]; const o = canvas(src, 512, 512); o.getContext("2d").putImageData(d, 0, 0); return o;
  }
  // Ekran kartı bağlamı düşerse bekleyen iş hiç dönmez. Baştan kurup bir kez daha dener.
  function reset() {
    const make = tf.findBackendFactory("webgl"); try { tf.removeBackend("webgl"); } catch (e) { console.warn(e); } if (make && !tf.findBackendFactory("webgl")) tf.registerBackend("webgl", make, 2);
    tf.env().set("ENGINE_COMPILE_ONLY", false); base = sr = gone = null; for (const k in nets) delete nets[k]; for (const k of ["BERRAK_MODEL", "BERRAK_YUZ", "BERRAK_ARKA"]) window[k] = undefined;
  }
  const guard = fn => async (...a) => {
    for (let n = 0; ; n++) {
      await start(); const dead = () => { try { return tf.backend().gpgpu.gl.isContextLost(); } catch { return true; } };
      if (dead()) { gen++; reset(); await start(); }
      const g = gone; let p;
      try { p = fn(...a); return await Promise.race([p, g]); }
      catch (e) {
        if (e.message !== "kayip" && !dead()) throw e;
        gen++; await Promise.race([p.catch(() => {}), new Promise(r => setTimeout(r, 1500))]); if (g === gone) reset(); if (n) throw new Error("Cihazın belleği yetmedi. Diğer uygulamaları kapatıp tekrar dene.");
        await new Promise(r => setTimeout(r, 400));
      }
    }
  };
  const slow = guard(upscale), slowErase = guard(erase);
  return { upscale: upscaleAny, faces: guard(faces), subject: guard(subject), colorize: guard(colorize), erase: eraseAny, readyErase: () => fastErase().catch(() => {}), _slowErase: slowErase, box };
})();
