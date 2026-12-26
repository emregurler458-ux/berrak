"use strict";
// Yapay zekâ parçaları, hepsi cihazda çalışır, internete istek atmaz:
//  upscale: Real-ESRGAN ile netleştirme, faces: YuNet ile yüz bulma, subject: U-2-Net ile kişi/nesne ayırma
const AI = (() => {
  const WORKER = typeof document === "undefined"; if (WORKER) self.window = self;
  let base = null, sr = null, gone = null, gen = 0; const nets = {};
  const script = async src => WORKER ? importScripts(src) : new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error("Yapay zekâ dosyası yüklenemedi. İnternete bağlanıp tekrar dene.")); }; document.head.append(s);
  });
  const start = () => base ||= (async () => {
    if (!window.tf) await script("tf.min.js");
    if (WORKER) { await script("tf-backend-wasm.min.js"); if (!await tf.env().getAsync("WASM_HAS_SIMD_SUPPORT")) throw new Error("simd yok"); tf.wasm.setWasmPaths("./"); if (!await tf.setBackend("wasm")) throw new Error("wasm yok"); return tf.ready(); }
    if (!await tf.setBackend("webgl")) throw new Error("Yapay zekâ bu cihazda çalışmıyor. Diğer araçları kullanabilirsin.");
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

  const pixels = (src, w, h, W = w, H = h) => canvas(src, w, h, W, H).getContext("2d").getImageData(0, 0, W, H).data;
  /* ---- Modeli burada (ekran kartı) ya da işçide (işlemci) çalıştırır: sayı dizisi girer, sayı dizileri çıkar ---- */
  const NETS = { s: () => loadGraph(["kisi-s-1.bin"]), p: () => loadGraph(["kisi-p-1.bin", "kisi-p-2.bin"]), u: () => loadNet("model-arka.js", "BERRAK_ARKA"), f: () => loadNet("model-yuz.js", "BERRAK_YUZ") };
  async function raw(name, data, shape) { await start(); const net = await NETS[name](), t = await exec(net, tf.tensor(data, shape)), d = await Promise.all(t.map(q => q.data())); t.forEach(q => q.dispose()); return d; }
  // İşçi ekran kartı programı derlemez, ilk kullanım bu yüzden kısa sürer ve ekran donmaz. Açılamazsa null döner, iş ekran kartında yapılır.
  let far = null, farDead = false;
  const helper = async () => { try { return await open(); } catch (e) { farDead = true; console.warn(e); return null; } };
  const open = () => farDead || !window.Worker || !window.WebAssembly ? null : far ||= (() => {
    const w = new Worker("ai.js"), wait = new Map(); let n = 0, busy = 0, idle;
    const close = e => { clearTimeout(idle); w.terminate(); far = null; if (e) farDead = true; for (const q of wait.values()) { clearTimeout(q.t); q.no(e || new Error("kapandi")); } wait.clear(); };
    const call = (name, data, shape, ms) => new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no, t: setTimeout(() => close(new Error("isci suresi doldu")), ms) }); w.postMessage({ id, name, data, shape }, data ? [data.buffer] : []); });
    w.onerror = e => { e.preventDefault?.(); close(new Error(e.message || "isci acilamadi")); };
    w.onmessage = ({ data: m }) => { const q = wait.get(m.id); if (!q) return; clearTimeout(q.t); wait.delete(m.id); m.hata ? q.no(new Error(m.hata)) : q.ok(m.d); };
    const run = async (name, data, shape) => { clearTimeout(idle); busy++; try { return await call(name, data, shape, 180000); } finally { if (!--busy) { clearTimeout(idle); idle = setTimeout(() => busy || close(), matchMedia("(pointer:coarse)").matches ? 45000 : 120000); } } }; // bir süre kullanılmazsa belleği geri ver
    return call("", null, null, 45000).then(() => run, e => { close(e); console.warn(e); return null; });
  })();
  const both = fn => { const near = guard(a => fn(a, raw)); return async a => { const run = await helper(); if (run) try { return await fn(a, run); } catch (e) { console.warn(e); } return near(a); }; };
  // Araç açılınca çağrılır: kişi modellerini arka planda hazırlar, sayfayı bekletmez
  const ready = async () => { if (navigator.connection?.saveData) return; const run = await helper(); if (run) await run("hazirla").catch(() => {}); };
  if (WORKER) { let q = Promise.resolve(); self.onmessage = ({ data: m }) => { q = q.then(async () => { try { await start(); let d = null; if (m.name === "hazirla") { await NETS.s(); await NETS.p(); } else if (m.name) d = await raw(m.name, m.data, m.shape); self.postMessage({ id: m.id, d }); } catch (e) { self.postMessage({ id: m.id, hata: String(e?.message || e) }); } }); }; }

  /* ---- Yüz bulma: 0..1 oranında kutular ---- */
  async function detect(run, src, side) {
    const k = side / Math.max(src.width, src.height), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
    const W = side, H = side, g = pixels(src, w, h, W, H), x = new Float32Array(W * H * 3); for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) x[i * 3 + c] = g[i * 4 + 2 - c];
    const d = await run("f", x, [1, H, W, 3]);
    const sg = v => 1 / (1 + Math.exp(-v)), out = [];
    [8, 16, 32].forEach((s, i) => { const cols = W / s, n = cols * H / s, cls = d[i], obj = d[i + 3], bb = d[i + 6], kp = d[i + 9];
      for (let p = 0; p < n; p++) { const score = Math.sqrt(sg(cls[p]) * sg(obj[p])); if (score < .7) continue;
        const cx = (p % cols + bb[p * 4]) * s, cy = ((p / cols | 0) + bb[p * 4 + 1]) * s, bw = Math.exp(bb[p * 4 + 2]) * s, bh = Math.exp(bb[p * 4 + 3]) * s;
        if (cx < w && cy < h) out.push({ x: (cx - bw / 2) / w, y: (cy - bh / 2) / h, w: bw / w, h: bh / h, score, pts: [0, 1, 2, 3, 4].map(k => [(kp[p * 10 + 2 * k] + p % cols) * s / w, (kp[p * 10 + 2 * k + 1] + (p / cols | 0)) * s / h]) }); } });
    return out;
  }
  async function faces(src, run) {
    const big = Math.max(src.width, src.height), all = [];
    for (const s of [320, 640, 1280]) if (s <= 640 || big > 700) all.push(...await detect(run, src, s)); // küçük boy büyük yüzleri, büyük boy uzaktakileri yakalar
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
  // sem: varsa kişi olasılığı. Kopuk parça ancak o da kişi diyorsa kalır.
  function islands(V, P, w, h, r, sem) {
    const n = w * h, id = new Int32Array(n), st = new Int32Array(n), L = [null];
    for (let s = 0; s < n; s++) { if (id[s] || V[s] <= .5) continue; let top = 0, area = 0, sum = 0, q = 0; const k = L.length; st[top++] = s; id[s] = k;
      while (top) { const i = st[--top], x = i % w; area++; sum += P[i]; if (sem) q += sem[i]; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !id[j] && V[j] > .5) { id[j] = k; st[top++] = j; } }
      L.push({ area, sure: sum / area, sem: q / area }); }
    if (L.length < 2) return; const size = q => q.area * (sem ? q.sem : q.sure), big = Math.max(...L.slice(1).map(size)), ok = L.map(q => q && (size(q) === big || (sem ? size(q) >= big * .05 && q.sem > .55 : size(q) >= big * .3 || (size(q) >= big * .04 && q.sure > .85))));
    const K = new Float32Array(n); for (let i = 0; i < n; i++) K[i] = ok[id[i]] ? 1 : 0;
    const near = box(K, w, h, sem ? r : r * 2); for (let i = 0; i < n; i++) V[i] *= K[i] ? 1 : id[i] ? 0 : Math.min(1, near[i] * 8);
  }
  const fit = (src, max) => { const k = Math.min(1, max / Math.max(src.width, src.height)); return [Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))]; };
  const spread = (d, w, h, W, H) => { // küçük olasılık haritasını W x H boyuna yumuşak büyütür
    const o = new Float32Array(W * H), xs = Array.from({ length: W }, (_, x) => { const u = Math.min(w - 1, Math.max(0, (x + .5) * w / W - .5)), a = Math.min(u | 0, Math.max(0, w - 2)); return [a, u - a]; });
    for (let y = 0; y < H; y++) { const v = Math.min(h - 1, Math.max(0, (y + .5) * h / H - .5)), b = Math.min(v | 0, Math.max(0, h - 2)), f = v - b, p = b * w, q = Math.min(h - 1, b + 1) * w; for (let x = 0; x < W; x++) { const [a, e] = xs[x], c = Math.min(w - 1, a + 1); o[y * W + x] = (d[p + a] * (1 - e) + d[p + c] * e) * (1 - f) + (d[q + a] * (1 - e) + d[q + c] * e) * f; } }
    return o;
  };
  const ramp = (v, a, b) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  const matte = (src, V, w, h) => { const q = canvas(src, w, h), x = q.getContext("2d"), id = x.getImageData(0, 0, w, h); for (let i = 0; i < V.length; i++) id.data[i * 4 + 3] = V[i] * 255 + .5; x.putImageData(id, 0, 0); return q; };
  // Kaba kişi olasılığı: 256 x 256, saç, ten ve giysi birlikte. Hızlıdır, kişi olup olmadığını da söyler.
  async function people(src, run) {
    const N = 256, g = pixels(src, N, N), x = new Float32Array(N * N * 3); for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) x[i * 3 + c] = g[i * 4 + c] / 255; const [d] = await run("s", x, [1, N, N, 3]);
    const S = new Float32Array(N * N), A = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < S.length; i++) { let m = -1e9, s = 0, k = 0; for (let c = 0; c < 6; c++) if (d[i * 6 + c] > m) m = d[i * 6 + (k = c)]; A[k]++; for (let c = 0; c < 6; c++) s += Math.exp(d[i * 6 + c] - m); S[i] = 1 - Math.exp(d[i * 6] - m) / s; }
    // 1 saç, 2 ten, 3 yüz, 4 giysi. Ayakkabı ya da çanta da giysi sayılır, bu yüzden saç veya yüz teni de aranır.
    return { S, human: A[4] > S.length * .05 && A[1] + A[3] > S.length * .025 };
  }
  // İnce kişi maskesi. İşlemcide oran korunur (kenarlar 64'ün katı, alan yaklaşık 512 x 640).
  // Ekran kartında her fotoğraf aynı kareye sığdırılır, yoksa her yeni oranda programlar baştan derlenir.
  async function person(src, S, run) {
    const N = run === raw ? 576 : 0, k = N ? N / Math.max(src.width, src.height) : Math.sqrt(330000 / (src.width * src.height)), f = v => N ? Math.max(1, Math.round(v * k)) : Math.min(1024, Math.max(256, Math.round(v * k / 64) * 64)), W = f(src.width), H = f(src.height), FW = N || W, FH = N || H, m0 = FW * FH;
    const g = pixels(src, W, H, FW, FH), x = new Float32Array(m0 * 3); for (let i = 0; i < m0; i++) for (let c = 0; c < 3; c++) x[m0 * c + i] = g[i * 4 + 3] ? g[i * 4 + c] / 127.5 - 1 : 0;
    let [d] = await run("p", x, [1, 3, FH, FW]); if (N) { const q = new Float32Array(W * H); for (let y = 0; y < H; y++) q.set(d.subarray(y * N, y * N + W), y * W); d = q; }
    const [w, h] = fit(src, 768), n = w * h, P = spread(d, W, H, w, h), V = new Float32Array(n), r = Math.max(2, Math.round(Math.max(w, h) / 110)), sem = S && spread(S, 256, 256, w, h);
    if (sem) { let a = 0, b = 0; for (let i = 0; i < n; i++) if (P[i] > .8) { a++; b += sem[i]; } const trust = a > n * .002 && b / a > .6; // iki model anlaşmıyorsa yalnızca ince olana güven
      if (trust) { const core = box(sem, w, h, r * 2); for (let i = 0; i < n; i++) P[i] = Math.max(P[i], ramp(core[i], .86, .97)) * ramp(core[i], .02, .1); islands(P, P, w, h, r, core); }
      else islands(P, P, w, h, r); } else islands(P, P, w, h, r);
    let m = 0; for (let i = 0; i < n; i++) { V[i] = ramp(P[i], .04, .96); if (V[i] > .5) m++; } return m > n * .002 ? matte(src, V, w, h) : null;
  }
  async function subject(src, run) {
    // Önce kişi var mı bakılır. Kişi yoksa ya da dosyalar inmediyse genel model çalışır.
    try { const { S, human } = await people(src, run); let a = 0; for (const v of S) if (v > .7) a++; const sure = a > S.length * .015, on = human || (await faces(src, run)).length > 0; if (on) { const m = await person(src, sure ? S : null, run); if (m) return m; } }
    catch (e) { if (run === raw && (e.message === "kayip" || tf.backend().gpgpu.gl.isContextLost())) throw e; console.warn(e); }
    return thing(src, run);
  }
  async function thing(src, run) {
    const N = 320, s = pixels(src, N, N), x = new Float32Array(N * N * 3), M = [.485, .456, .406], D = [.229, .224, .225]; let top = 1e-6; for (let i = 0; i < s.length; i++) if (i % 4 < 3) top = Math.max(top, s[i]);
    for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) x[i * 3 + c] = (s[i * 4 + c] / top - M[c]) / D[c]; const [d] = await run("u", x, [1, N, N, 3]);
    let lo = 1, hi = 0; for (const v of d) { lo = Math.min(lo, v); hi = Math.max(hi, v); } if (hi < .35) return null;
    // Kenarları fotoğrafın kendi çizgilerine oturt (yönlendirmeli süzgeç)
    const [w, h] = fit(src, 768), n = w * h, g = canvas(src, w, h).getContext("2d").getImageData(0, 0, w, h).data, P = spread(d, N, N, w, h), I = new Float32Array(n), II = new Float32Array(n), IP = new Float32Array(n);
    for (let i = 0; i < n; i++) { I[i] = (g[i * 4] * .299 + g[i * 4 + 1] * .587 + g[i * 4 + 2] * .114) / 255; P[i] = (P[i] - lo) / (hi - lo); II[i] = I[i] * I[i]; IP[i] = I[i] * P[i]; }
    const r = Math.max(2, Math.round(Math.max(w, h) / 110)), mi = box(I, w, h, r), mp = box(P, w, h, r), ii = box(II, w, h, r), ip = box(IP, w, h, r), A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0; i < n; i++) { A[i] = (ip[i] - mi[i] * mp[i]) / (ii[i] - mi[i] * mi[i] + 6e-4); B[i] = mp[i] - A[i] * mi[i]; }
    const a = box(A, w, h, r), b = box(B, w, h, r), V = new Float32Array(n); for (let i = 0; i < n; i++) V[i] = ramp(a[i] * I[i] + b[i], .15, .85);
    islands(V, P, w, h, r); return matte(src, V, w, h);
  }
  /* ---- Genel grafik: renklendirme ve nesne silme. Dosyaları ilk kullanımda iner. ---- */
  let R = null;
  const HALF = () => { const f = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const e = h >> 10 & 31, k = h & 1023; f[h] = (h & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + k / 1024) : k / 16777216); } return f; };
  let takildi = 0;
  async function oku(f) { // bir dakika hiç veri gelmezse bırakır, yoksa bütün uygulama bekler. Takıldıysa hemen ardından yeniden beklenmez.
    if (takildi && Date.now() - takildi < 15000) throw new Error(f); const d = new AbortController(); let t; const kur = () => { clearTimeout(t); t = setTimeout(() => { takildi = Date.now(); d.abort(); }, self.IndirmeSuresi || 60000); }; kur();
    try { const q = await fetch(f, { signal: d.signal }); if (!q.ok) throw new Error(f); const r = q.body.getReader(), l = []; let n = 0; for (;;) { const { done, value } = await r.read(); if (done) break; kur(); l.push(value); n += value.length; } const o = new Uint8Array(n); n = 0; for (const p of l) { o.set(p, n); n += p.length; } return o; }
    finally { clearTimeout(t); }
  }
  async function readGraph(files) { // dosyaları indirir, listeyi ve ağırlıkları açar
    const part = await Promise.all(files.map(async f => { return oku(f).catch(() => { throw new Error("Bu özelliğin dosyası indirilemedi. İnternete bağlanıp tekrar dene."); }); }));
    const all = new Uint8Array(part.reduce((s, p) => s + p.length, 0)); let p = 0; for (const q of part) { all.set(q, p); p += q.length; }
    const n = new DataView(all.buffer).getUint32(0, true), m = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))), h = new Uint16Array(all.buffer.slice(4 + n, m.n16 == null ? undefined : 4 + n + m.n16 * 2)), f = new Float32Array(h.length), H = HALF(); for (let i = 0; i < h.length; i++) f[i] = H[h[i]]; return { m, f, all, z: 4 + n + h.length * 2 };
  }
  const loadGraph = files => nets[files[0]] ||= (async () => {
    await start(); if (!window.GRAF) await script("graf.js"); R ||= GRAF(tf); const { m, f, all, z: z0 } = await readGraph(files), big = new Set(m.w.map(i => i.length ? i[0] : i)), C = {};
    const conv = new Map(); for (const [op, X, , A] of m.g) if (op === "Conv") conv.set(X[1], (A.group || 1) > 1);
    const put = (i, a) => { const s = m.c[i][0]; if (!conv.has(i)) { C[i] = { t: tf.tensor(a, s), f: false }; return; }
      const deep = conv.get(i), [O, I, H, W] = s, S = H * W, b = new Float32Array(a.length); let q = 0; for (let o = 0; o < O; o++) for (let c = 0; c < I; c++) for (let y = 0, at = deep ? o * I + c : c * O + o; y < S; y++, at += O * I) b[at] = a[q++]; // [çıkış, giriş, y, x] -> [y, x, giriş, çıkış]
      C[i] = { s: [...s], k: tf.tensor(b, deep ? [H, W, O, I] : [H, W, I, O]), f: false }; };
    let p = 0, z = z0; for (const e of m.w) { const [i, O] = e.length ? e : [e, 0], k = m.c[i][0].reduce((a, b) => a * b, 1); if (!O) { put(i, f.subarray(p, p + k)); p += k; continue; }
      const q = new Int8Array(all.buffer, z, k), a = new Float32Array(k), t = k / O; for (let j = 0; j < k; j++) a[j] = q[j] * f[p + (j / t | 0)]; put(i, a); p += O; z += k; } // 8 bit ağırlık, çıkış kanalı başına bir ölçek
    if (p !== f.length || (m.n16 != null && z !== all.length)) throw new Error("Model dosyası bozuk.");
    for (const i in m.c) if (!big.has(+i)) { const [s, d, int] = m.c[i]; C[i] = { t: tf.tensor(d, s, int ? "int32" : "float32"), d, f: false }; }
    for (const [op, X, , A] of m.g) if (op === "Conv") { const w = C[X[1]]; if (!w.k) { w.s = [...w.t.shape]; w.k = tf.tidy(() => tf.transpose(w.t, (A.group || 1) > 1 ? [2, 3, 0, 1] : [2, 3, 1, 0])); w.t.dispose(); } }
    return { g: m.g, o: m.o, v: m.v || {}, C, graph: true };
  })().catch(e => { nets[files[0]] = null; throw e; });
  async function walkGraph(net, x) {
    const V = { 0: { t: x, f: false } }, left = {}; for (const [, X] of net.g) for (const i of X) left[i] = (left[i] || 0) + 1;
    const C = { ...net.C }; for (const i in net.v) { const d = [...C[i].d]; for (const [j, k, n, c] of net.v[i]) d[j] = Math.floor(x.shape[2 + k] / n + c); C[i] = { ...C[i], d }; } // resmin boyuna bağlı sayılar
    let t0 = performance.now(); const g0 = gen;
    for (const [op, X, o, A] of net.g) {
      if (performance.now() - t0 > 30) { await rest(); stale(g0); t0 = performance.now(); }
      let q; const y = tf.tidy(() => { q = R.run(op, X.map(i => i < 0 ? undefined : V[i] || C[i]), A); return q.t; }); V[o] = { t: y, f: q.f };
      for (const i of X) if (i >= 0 && V[i] && !--left[i] && i !== net.o) { V[i].t.dispose(); delete V[i]; }
    }
    const v = V[net.o], y = tf.tidy(() => R.plain(v).clone()); v.t.dispose(); return [y];
  }
  // Siyah beyaz fotoğraf için renk tahmini: küçük, renkli bir kopya döndürür. Ayrıntı fotoğrafın kendisinde kalır.
  // Model fotoğrafı 256 noktaya sığdırır, tek bakışta yüzü ve küçük parçaları seçemez. Bütününe, aynasına, dört parçasına ve yüzlere ayrı ayrı bakılır; bakışların anlaşamadığı yerde renk azalır.
  async function colorize(src, yuz = []) {
    const net = await loadGraph(["renk-1.bin"]), N = 256;
    const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, LUT = Float32Array.from({ length: 256 }, (_, i) => lin(i)), light = (d, i) => { const Y = LUT[d[i]] * .2126 + LUT[d[i + 1]] * .7152 + LUT[d[i + 2]] * .0722; return Y > .008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y; };
    const k = Math.min(1, 640 / Math.max(src.width, src.height)), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k)), n = w * h, G = canvas(src, w, h), gx = G.getContext("2d"), g = gx.getImageData(0, 0, w, h);
    const I = new Float32Array(n), hs = new Uint32Array(101); for (let i = 0; i < n; i++) { I[i] = light(g.data, i * 4) / 100; hs[I[i] * 100 | 0]++; }
    const uc = q => { let s = 0; for (let i = 0; i < 101; i++) if ((s += hs[i]) >= n * q) return i; return 100; }, l0 = uc(.01), ac = Math.min(1.8, 96 / Math.max(20, uc(.99) - l0)); // solmuş fotoğraf modele açılmış hâliyle gösterilir
    const out = [new Float32Array(n), new Float32Array(n)], ag = new Float32Array(n), kare = new Float32Array(n);
    const bak = async (x, y, W, H, g = 1, ayna) => { // x, y, W, H: bakılan yer, fotoğrafın oranı olarak
      const c = document.createElement("canvas"), k = c.getContext("2d", { willReadFrequently: true }); c.width = c.height = N; k.imageSmoothingQuality = "high"; if (ayna) { k.translate(N, 0); k.scale(-1, 1); } const z = Math.min(1, N * 2 / (Math.min(W * src.width, H * src.height))), b = z < 1 ? canvas(src, Math.round(src.width * z), Math.round(src.height * z)) : src; k.drawImage(b, x * b.width, y * b.height, W * b.width, H * b.height, 0, 0, N, N);
      const d = k.getImageData(0, 0, N, N).data, L = new Float32Array(N * N); for (let i = 0; i < L.length; i++) L[i] = Math.max(0, Math.min(100, (light(d, i * 4) - l0) * ac + 2)) / 50 - 1;
      const [t] = await exec(net, tf.tensor(L, [1, 1, N, N])), ab = await t.data(); t.dispose(); const tam = W > .99 && H > .99, y0 = Math.max(0, Math.floor(y * h)), y1 = Math.min(h, Math.ceil((y + H) * h)), x0 = Math.max(0, Math.floor(x * w)), x1 = Math.min(w, Math.ceil((x + W) * w));
      for (let Y = y0; Y < y1; Y++) { const v = ((Y + .5) / h - y) / H; if (v <= 0 || v >= 1) continue; const b = Math.min(N - 1.001, Math.max(0, v * N - .5)), i0 = b | 0, fy = b - i0; for (let X = x0; X < x1; X++) { let u = ((X + .5) / w - x) / W; if (u <= 0 || u >= 1) continue; const e = g * (tam ? 1 : Math.min(1, Math.min(u, 1 - u, v, 1 - v) * 6 + .02)); if (ayna) u = 1 - u; // parçanın kenarı ek yeri bırakmasın
        const a = Math.min(N - 1.001, Math.max(0, u * N - .5)), j0 = a | 0, fx = a - j0, i = Y * w + X, q = i0 * N + j0; for (let c = 0; c < 2; c++) { const o = c * N * N + q, p = (ab[o] * (1 - fx) + ab[o + 1] * fx) * (1 - fy) + (ab[o + N] * (1 - fx) + ab[o + N + 1] * fx) * fy; out[c][i] += p * e; kare[i] += p * p * e; } ag[i] += e; } } };
    await bak(0, 0, 1, 1); const t0 = performance.now(); await bak(0, 0, 1, 1, 1, true); let kalan = Math.floor(5000 / (performance.now() - t0)); // yavaş telefonda ek bakışlar 5 saniyeyi aşmasın; önce yüzler
    for (const f of yuz.filter(f => f.w * w > 14).sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 4)) { if (kalan-- < 1) break; const b = Math.max(f.w * w, f.h * h) * 2.6, W = Math.min(1, b / w), H = Math.min(1, b / h); await bak(Math.min(1 - W, Math.max(0, f.x + f.w / 2 - W / 2)), Math.min(1 - H, Math.max(0, f.y + f.h / 2 - H / 2)), W, H, 6); }
    if (kalan > 3) for (const y of [0, .38]) for (const x of [0, .38]) await bak(x, y, .62, .62);
    for (let i = 0; i < n; i++) { const a = out[0][i] / ag[i], b = out[1][i] / ag[i], c = a * a + b * b, s = 1 / (1 + Math.max(0, kare[i] / ag[i] - c) / (Math.sqrt(c) + 2) ** 2); out[0][i] = a * s; out[1][i] = b * s; }
    // Renk, parlaklığı aynı olan yüzeyin içinde yayılır, parlaklık değişince durur: leke dağılır, komşuya taşmaz (alan dönüşümü süzgeci)
    const ss = Math.max(w, h) * .09, dx = new Float32Array(n), dy = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; dx[i] = x ? 1 + ss / .15 * Math.abs(I[i] - I[i - 1]) : 0; dy[i] = y ? 1 + ss / .15 * Math.abs(I[i] - I[i - w]) : 0; }
    for (let t = 0; t < 3; t++) { await rest(); const a = -Math.SQRT2 / (ss * Math.sqrt(3) * 2 ** (2 - t) / Math.sqrt(63)), fx = dx.map(d => Math.exp(a * d)), fy = dy.map(d => Math.exp(a * d)); for (const o of out) { for (let y = 0; y < n; y += w) { for (let i = y + 1; i < y + w; i++) o[i] += fx[i] * (o[i - 1] - o[i]); for (let i = y + w - 2; i >= y; i--) o[i] += fx[i + 1] * (o[i + 1] - o[i]); } for (let i = w; i < n; i++) o[i] += fy[i] * (o[i - w] - o[i]); for (let i = n - w - 1; i >= 0; i--) o[i] += fy[i + w] * (o[i + w] - o[i]); } }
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
  // Büyük silmede dolguya çevrenin dokusunu verir (doku.js), ayrı işçide çalışır. İşçi açılamaz ya da gecikirse null döner, modelin dolgusu kalır.
  let dokuW = null, dokuNo = 0, dokuBos = 0;
  const texture = (d, w, h, ...a) => new Promise(ok => {
    if (!window.Worker) return ok(null); clearTimeout(dokuBos); const id = ++dokuNo, W = dokuW ||= new Worker("doku.js");
    const bitti = (r, kapat) => { clearTimeout(t); W.removeEventListener("message", al); W.removeEventListener("error", bozuk); if (kapat) { W.terminate(); if (dokuW === W) dokuW = null; } else { clearTimeout(dokuBos); dokuBos = setTimeout(() => { W.terminate(); if (dokuW === W) dokuW = null; }, 30000); } ok(r); };
    const al = ({ data: m }) => { if (m.id !== id) return; if (m.hata) console.warn("Doku eklenemedi:", m.hata); bitti(m.r || null); }, bozuk = e => { e.preventDefault?.(); console.warn("Doku işçisi açılamadı"); bitti(null, true); }, t = setTimeout(() => { console.warn("Doku işi uzun sürdü"); bitti(null, true); }, 20000);
    W.addEventListener("message", al); W.addEventListener("error", bozuk); W.postMessage({ id, a: [d, w, h, ...a] }, [d.buffer]);
  });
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
  return { upscale: upscaleAny, faces: both(faces), subject: both(subject), ready, colorize: guard(colorize), erase: eraseAny, readyErase: () => fastErase().catch(() => {}), _slowErase: slowErase, texture, box };
})();
