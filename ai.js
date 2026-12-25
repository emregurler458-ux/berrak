"use strict";
// Yapay zeka netleştirme: Real-ESRGAN (realesr-general-x4v3) modelini cihazda çalıştırır. İnternete istek atmaz.
const AI = (() => {
  let ready = null, net = null;
  const script = src => new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => no(new Error("Yapay zeka dosyası yüklenemedi: " + src)); document.head.append(s);
  });
  async function load() {
    if (!window.tf) await script("tf.min.js");
    if (!window.BERRAK_MODEL) await script("model.js");
    if (!await tf.setBackend("webgl")) throw new Error("Yapay zeka bu cihazın ekran kartında çalışmıyor.");
    await tf.ready();
    const raw = atob(window.BERRAK_MODEL), n = raw.length / 2, f = new Float32Array(n);
    for (let i = 0; i < n; i++) { // yarım duyarlık -> tam
      const h = raw.charCodeAt(2 * i) | raw.charCodeAt(2 * i + 1) << 8, e = h >> 10 & 31, m = h & 1023;
      f[i] = (h & 32768 ? -1 : 1) * (e ? Math.pow(2, e - 15) * (1 + m / 1024) : m / 16777216);
    }
    window.BERRAK_MODEL = " ";
    let p = 0; const take = shape => { const k = shape.reduce((a, b) => a * b), t = tf.tensor(f.subarray(p, p + k), shape); p += k; return t; };
    net = [];
    for (let i = 0; i < 34; i++) {
      const I = i ? 64 : 3, O = i === 33 ? 48 : 64;
      net.push({ w: take([3, 3, I, O]), b: take([O]), a: i < 33 ? take([1, 1, 64]) : null });
    }
    if (p !== n) throw new Error("Model dosyası bozuk.");
  }
  const run = px => tf.tidy(() => {
    const x = tf.browser.fromPixels(px).toFloat().div(255).expandDims(0); let y = x;
    for (const l of net) y = tf.fused.conv2d({ x: y, filter: l.w, strides: 1, pad: "same", bias: l.b, activation: l.a ? "prelu" : "linear", preluActivationWeights: l.a || undefined });
    y = tf.depthToSpace(y, 4, "NHWC");
    return y.add(tf.image.resizeNearestNeighbor(x, [x.shape[1] * 4, x.shape[2] * 4])).clipByValue(0, 1).squeeze([0]);
  });
  // src: kanvas. 4 kat büyük bir kanvas döndürür. alive() false olursa durur.
  async function upscale(src, alive, step, tile) {
    if (!ready) ready = load().catch(e => { ready = null; throw e; });
    await ready;
    const w = src.width, h = src.height, pad = 22, S = tile + 2 * pad, sw = Math.min(S, w), sh = Math.min(S, h);
    const sx = src.getContext("2d"), out = document.createElement("canvas"); out.width = w * 4; out.height = h * 4;
    const ox = out.getContext("2d"), nx = Math.ceil(w / tile), ny = Math.ceil(h / tile), t0 = performance.now();
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!alive()) return null;
      const x = i * tile, y = j * tile, tw = Math.min(tile, w - x), th = Math.min(tile, h - y);
      const wx = Math.max(0, Math.min(x - pad, w - sw)), wy = Math.max(0, Math.min(y - pad, h - sh));
      const r = run(sx.getImageData(wx, wy, sw, sh)), px = await tf.browser.toPixels(r); r.dispose();
      ox.putImageData(new ImageData(px, sw * 4, sh * 4), wx * 4, wy * 4, (x - wx) * 4, (y - wy) * 4, tw * 4, th * 4);
      k++; const left = (performance.now() - t0) / k * (nx * ny - k) / 1000;
      step(k / (nx * ny), k > 1 ? left : null);
    }
    return out;
  }
  return { upscale };
})();
