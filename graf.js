"use strict";
// ONNX işlemlerinin TensorFlow.js karşılıkları. Aynı dosyayı hem dönüştürücü hem uygulama kullanır.
// Kutu: { t: tensör, d: sabitse düz dizi, f: true ise bellekte [N,H,W,C] durur (evrişimler arasında çevirme yapılmasın diye) }
globalThis.GRAF = tf => {
  const T = b => b.f ? tf.transpose(b.t, [0, 3, 1, 2]) : b.t, H = b => b.f ? b.t : tf.transpose(b.t, [0, 2, 3, 1]);
  const box = (t, f = false) => ({ t, f }), same = (b, g) => box(g(b.t), b.f), shape = b => b.f ? [0, 3, 1, 2].map(i => b.t.shape[i]) : b.t.shape;
  const wide = b => { if (b.f) return b.t; const s = b.t.shape; if (b.t.size === 1) return b.t.reshape([]); return tf.transpose(b.t.reshape([...Array(4 - s.length).fill(1), ...s]), [0, 2, 3, 1]); };
  const two = g => ([a, b]) => a.f || b.f ? box(g(wide(a), wide(b)), true) : box(g(a.t, b.t));
  const ax = (a, n) => a < 0 ? a + n : a, one = b => b.d[0];
  const pool = (x, A, g) => { const p = A.pads || [0, 0, 0, 0]; if (!p.every(v => v === p[0]) || (p[0] && A.count_include_pad)) throw new Error("havuz"); return box(g(H(x), A.kernel_shape, A.strides, p[0] || "valid", p[0] ? "floor" : undefined), true); };
  const reduce = g => ([x, y], A) => { if (x.f && A.axes && A.axes.length === 1 && A.axes[0] === 1 && A.keepdims !== 0) return box(g(x.t, [3], true), true); const v = T(x), a = (A.axes || (y && y.d) || v.shape.map((_, i) => i)); return box(g(v, [...a].map(i => ax(i, v.rank)), A.keepdims !== 0)); };
  const soft = (v, a) => { const e = tf.exp(v.sub(v.max(a, true))); return e.div(e.sum(a, true)); };
  const OP = {
    Conv([x, w, b], A) {
      const [O, I] = w.s || w.t.shape, G = A.group || 1, deep = G > 1; if (deep && (G !== O || I !== 1)) throw new Error("grup");
      if (!w.k) { w.s = [...w.t.shape]; w.k = tf.keep(tf.transpose(w.t, deep ? [2, 3, 0, 1] : [2, 3, 1, 0])); }
      const p = A.pads || [0, 0, 0, 0], pad = p.every(v => v === p[0]) ? p[0] : [[0, 0], [p[0], p[2]], [p[1], p[3]], [0, 0]];
      const c = { x: H(x), filter: w.k, strides: A.strides || 1, pad, dilations: A.dilations || 1, dimRoundingMode: "floor", bias: b ? b.t : undefined, activation: A.act || "linear" };
      return box(deep ? tf.fused.depthwiseConv2d(c) : tf.fused.conv2d(c), true);
    },
    ConvTranspose([x, w, b], A) { const [I, O, k] = w.t.shape, v = H(x), s = A.strides; if (k !== s[0] || (A.group || 1) > 1 || (A.pads || []).some(q => q)) throw new Error("ters"); const y = tf.conv2dTranspose(v, tf.transpose(w.t, [2, 3, 1, 0]), [v.shape[0], v.shape[1] * s[0], v.shape[2] * s[1], O], s, "valid"); return box(b ? y.add(b.t) : y, true); },
    LeakyRelu: ([x], A) => same(x, v => tf.leakyRelu(v, A.alpha ?? .01)), Relu: ([x]) => same(x, tf.relu), Sigmoid: ([x]) => same(x, tf.sigmoid), Tanh: ([x]) => same(x, tf.tanh), Sqrt: ([x]) => same(x, tf.sqrt), Erf: ([x]) => same(x, tf.erf), Neg: ([x]) => same(x, tf.neg),
    HardSigmoid: ([x], A) => same(x, v => v.mul(A.alpha ?? .2).add(A.beta ?? .5).clipByValue(0, 1)), HardSwish: ([x]) => same(x, v => v.mul(v.div(6).add(.5).clipByValue(0, 1))),
    Identity: ([x]) => same(x, tf.clone), Cast: ([x], A) => same(x, v => A.to === 1 ? v.toFloat() : A.to === 9 ? v.toBool() : v.toInt()),
    Clip: ([x, a, b]) => same(x, v => { if (a) v = tf.maximum(v, one(a)); return b ? tf.minimum(v, one(b)) : v; }),
    Add: two(tf.add), Sub: two(tf.sub), Mul: two(tf.mul), Pow: two(tf.pow), Div: two((a, b) => a.dtype === "int32" && b.dtype === "int32" ? tf.floorDiv(a, b) : tf.div(a, b)),
    Mod: two(tf.mod), Equal: two(tf.equal), Greater: two(tf.greater), Less: two(tf.less), LessOrEqual: two(tf.lessEqual),
    Where: ([c, a, b]) => { const s = tf.broadcast_util ? null : 0; const A = T(a), B = T(b), C = T(c), R = [C, A, B].map(z => z.shape).reduce((p, q) => { const n = Math.max(p.length, q.length), o = []; for (let i = 1; i <= n; i++) o.unshift(Math.max(p[p.length - i] ?? 1, q[q.length - i] ?? 1)); return o; }); return box(tf.where(C.toBool().broadcastTo(R), A.broadcastTo(R), B.broadcastTo(R))); },
    GlobalAveragePool: ([x]) => box(H(x).mean([1, 2], true), true), AveragePool: ([x], A) => pool(x, A, tf.avgPool), MaxPool: ([x], A) => pool(x, A, tf.maxPool),
    // Kanalların ilk k tanesi sabit sayılarla, kalanı resmin kendi ortalamasıyla dengelenir (kişi modelinin katmanı)
    IBNorm([x, s, b], A) { const v = H(x), z = [1, 1, 1, A.k], p = v.slice([0, 0, 0, A.k], [-1, -1, -1, v.shape[3] - A.k]), m = p.mean([1, 2], true), r = p.sub(m).square().mean([1, 2], true).add(1e-5).rsqrt(), S = tf.concat([tf.ones(z), r], 3).mul(s.t); return box(v.mul(S).add(b.t.sub(tf.concat([tf.zeros(z), m], 3).mul(S))), true); },
    Kanal: ([x], A) => { const v = H(x); return box(v.slice([0, 0, 0, A.b], [-1, -1, -1, Math.min(A.e, v.shape[3]) - A.b]), true); },
    ReduceMax: reduce((v, a, k) => v.max(a, k)), ReduceMean: reduce((v, a, k) => v.mean(a, k)), ReduceSum: reduce((v, a, k) => v.sum(a, k)),
    Resize([x, , sc, sz], A) {
      const v = H(x), [, h, w] = v.shape, d = sz && sz.d && sz.d.length ? [sz.d[2], sz.d[3]] : [Math.floor(h * sc.d[2]), Math.floor(w * sc.d[3])], m = A.coordinate_transformation_mode;
      if (A.mode === "nearest") { if (m !== "asymmetric" && m !== "tf_half_pixel_for_nn") throw new Error("resize " + m); return box(tf.image.resizeNearestNeighbor(v, d), true); }
      return box(tf.image.resizeBilinear(v, d, m === "align_corners", m === "half_pixel" || m === "pytorch_half_pixel"), true);
    },
    Pad([x, p, c]) { const n = p.d.length / 2, q = Array.from({ length: n }, (_, i) => [p.d[i], p.d[i + n]]), z = c && c.d ? one(c) : 0; return n === 4 ? box(tf.pad(H(x), [q[0], q[2], q[3], q[1]], z), true) : box(tf.pad(T(x), q, z)); },
    Concat(X, A) { const n = shape(X[0]).length, a = ax(A.axis, n); if (n === 4 && a === 1 && X.some(b => b.f)) return box(tf.concat(X.map(H), 3), true); return box(tf.concat(X.map(T), a)); },
    Reshape([x, s]) { const v = T(x); return box(v.reshape(Array.from(s.d, (q, i) => q === 0 ? v.shape[i] : q))); },
    Expand([x, s]) { const v = T(x), a = v.shape, n = Math.max(a.length, s.d.length), o = []; for (let i = 1; i <= n; i++) o.unshift(Math.max(a[a.length - i] ?? 1, s.d[s.d.length - i] ?? 1)); return box(v.broadcastTo(o)); },
    Transpose([x], A) { const p = String(A.perm); if (x.f && p === "0,2,3,1") return box(tf.clone(x.t)); if (!x.f && p === "0,3,1,2") return box(tf.clone(x.t), true); const v = T(x); return box(tf.transpose(v, A.perm || v.shape.map((_, i) => v.rank - 1 - i))); },
    Unsqueeze([x, a], A) { let v = T(x); const q = [...(A.axes || a.d)], n = v.rank + q.length; for (const i of q.map(i => ax(i, n)).sort((p, r) => p - r)) v = v.expandDims(i); return box(v); },
    Squeeze([x, a], A) { const v = T(x), q = A.axes || (a && a.d); return box(v.squeeze(q ? [...q].map(i => ax(i, v.rank)) : undefined)); },
    Slice([x, s, e, a, k]) {
      let v = T(x); for (let i = 0; i < s.d.length; i++) {
        const d = ax(a ? a.d[i] : i, v.rank), n = v.shape[d], st = k ? k.d[i] : 1; let b = s.d[i] < 0 ? s.d[i] + n : s.d[i], c = e.d[i] < 0 ? e.d[i] + n : e.d[i];
        if (st < 0) { v = tf.reverse(v, d); b = n - 1 - Math.min(b, n - 1); c = n - 1 - Math.max(c, -1); }
        b = Math.min(Math.max(b, 0), n); c = Math.min(Math.max(c, b), n); const B = v.shape.map(() => 0), S = [...v.shape]; B[d] = b; S[d] = c - b; v = tf.slice(v, B, S);
        if (Math.abs(st) > 1) v = tf.gather(v, tf.range(0, S[d], Math.abs(st), "int32"), d); }
      return box(v);
    },
    Gather([x, i], A) { const v = T(x); return box(tf.gather(v, i.t.toInt(), ax(A.axis || 0, v.rank))); },
    ConstantOfShape: ([s], A) => { const z = A.value && A.value.data ? Array.from(A.value.data)[0] : 0; return box(tf.fill([...s.d], z, A.value && A.value.type === 7 ? "int32" : "float32")); },
    InstanceNormalization([x, s, b], A) { const v = T(x), a = v.shape.map((_, i) => i).slice(2), m = v.mean(a, true), q = v.sub(m), z = [1, -1, ...a.map(() => 1)]; return box(q.div(q.square().mean(a, true).add(A.epsilon ?? 1e-5).sqrt()).mul(s.t.reshape(z)).add(b.t.reshape(z))); },
    LayerNormalization([x, s, b], A) { const v = T(x), m = v.mean(-1, true), q = v.sub(m), r = q.div(q.square().mean(-1, true).add(A.epsilon ?? 1e-5).sqrt()).mul(s.t); return box(b ? r.add(b.t) : r); },
    MatMul([a, b]) { let x = T(a), y = T(b); if (x.rank > 2 && y.rank === 2) { const s = x.shape; return box(tf.matMul(x.reshape([-1, s.at(-1)]), y).reshape([...s.slice(0, -1), y.shape[1]])); } return box(tf.matMul(x, y)); },
    Gemm([a, b, c], A) { const r = tf.matMul(T(a), T(b), !!A.transA, !!A.transB).mul(A.alpha ?? 1); return box(c ? r.add(T(c).mul(A.beta ?? 1)) : r); },
    Softmax([x], A) { const v = T(x); return box(soft(v, ax(A.axis ?? -1, v.rank))); },
    Einsum([a, b], A) { // yalnızca renklendirme modelindeki iki kalıp
      const x = T(a), y = T(b), [B, , h, w] = (y.rank === 4 ? y : x).shape;
      if (A.equation === "bqd,bdhw->bqhw") return box(tf.matMul(x, y.reshape([B, y.shape[1], h * w])).reshape([B, x.shape[1], h, w]));
      if (A.equation === "bqhw,bqc->bchw") return box(tf.matMul(y, x.reshape([B, x.shape[1], h * w]), true).reshape([B, y.shape[2], h, w])); throw new Error(A.equation);
    }
  };
  return { shape, plain: T, run(op, X, A) { if (!OP[op]) throw new Error("bilinmeyen işlem " + op); return OP[op](X, A || {}); } };
};
