"use strict";
// Netleştirme (Real-ESRGAN general x4v3) ve nesne silme (MI-GAN) modellerini WebGPU ile çalıştırır. Aynı ağırlıklar, aynı hesap, yalnızca daha hızlı yol.
// WebGPU yoksa ya da bir şey ters giderse ai.js eski WebGL yolunu kullanır.
const HIZLI = (() => {
  const PAD = 16;
  // Özellik haritaları [y][x][grup] düzeninde, her grup 4 kanal. Çevrelerinde bir piksellik sıfır kenar var, sınır denetimi gerekmez.
  const head = "alias V=vec4f; struct P{w:u32,h:u32,s:u32,o:u32}\n@group(0) @binding(0) var<uniform> p:P;\n";
  const inCode = head + `@group(0) @binding(1) var<storage,read> px:array<u32>; @group(0) @binding(2) var<storage,read_write> b:array<V>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=p.w||g.y>=p.h){return;} b[(g.y+1)*p.s+g.x+1]=V(unpack4x8unorm(px[g.y*p.w+g.x]).rgb,0.); }`;
  // Bir çağrı U çıkış grubunu birlikte hesaplar, böylece komşu pikseller bir kez okunur
  const convCode = (IG, OG, U, act) => { const n = [0, 1, 2, 3, 4, 5, 6, 7, 8], u = [...Array(U).keys()];
    return head + `@group(0) @binding(1) var<storage,read> a:array<V>; @group(0) @binding(2) var<storage,read_write> b:array<V>; @group(0) @binding(3) var<storage,read> w:array<mat4x4f>; @group(0) @binding(4) var<storage,read> c:array<V>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=p.w||g.y>=p.h){return;}
 let at=(g.y*p.s+g.x)*${IG}u; let row=p.s*${IG}u; let o=g.z*${U}u; ${u.map(k => `var s${k}=c[o+${k}u];`).join(" ")}
 for(var i=0u;i<${IG}u;i++){ ${n.map(k => `let v${k}=a[at+${(k / 3 | 0)}u*row+${k % 3 * IG}u+i];`).join(" ")}
  ${u.map(k => `{ let q=((o+${k}u)*${IG}u+i)*9u; s${k}+=${n.map(j => `w[q+${j}u]*v${j}`).join("+")}; }`).join("\n  ")} }
 let d=((g.y+1)*p.s+g.x+1)*${OG}u+o; ${u.map(k => act ? `b[d+${k}u]=max(s${k},V())+c[o+${OG + k}u]*min(s${k},V());` : `b[d+${k}u]=s${k};`).join(" ")} }`; };
  // 48 kanalı 4 kat büyük görüntüye açar ve özgün pikseli ekler
  const outCode = head + `@group(0) @binding(1) var<storage,read> a:array<V>; @group(0) @binding(2) var<storage,read> px:array<u32>; @group(0) @binding(3) var<storage,read_write> r:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ let x=g.x/4u; let y=g.y/4u; if(x>=p.w||y>=p.h){return;} let at=((y+1)*p.s+x+1)*12u; let d=((g.y%4u)*4u+g.x%4u)*3u;
 let q=vec3f(a[at+d/4u][d%4u],a[at+(d+1u)/4u][(d+1u)%4u],a[at+(d+2u)/4u][(d+2u)%4u]); r[g.y*p.w*4u+g.x]=pack4x8unorm(vec4f(clamp(q+unpack4x8unorm(px[y*p.w+x]).rgb,vec3f(),vec3f(1.)),1.)); }`;

  // src: ağırlıklar. Telefonda ölçüldü (Xiaomi 15T Pro): U=8 en hızlısı, 16 bitlik hesap hız kazandırmadı ve sonucu az da olsa değiştirdi.
  async function make(src, { U = 8, tile = 320 } = {}) {
    const ad = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }); if (!ad || ad.info?.isFallbackAdapter) return null;
    const dev = await ad.requestDevice(), B = GPUBufferUsage;
    const S = { lost: false }; dev.lost.then(() => { S.lost = true; }); dev.pushErrorScope("validation"); dev.pushErrorScope("out-of-memory");
    const buf = (size, usage) => dev.createBuffer({ size, usage }), load = d => { const b = buf(d.byteLength, B.STORAGE | B.COPY_DST); dev.queue.writeBuffer(b, 0, d); return b; };
    const pipe = code => dev.createComputePipelineAsync({ layout: "auto", compute: { module: dev.createShaderModule({ code }), entryPoint: "main" } });
    const [pIn, pFirst, pMid, pLast, pOut] = await Promise.all([inCode, convCode(1, 16, U, true), convCode(16, 16, U, true), convCode(16, 12, 4, false), outCode].map(pipe));
    // Ağırlıklar [3,3,giriş,çıkış] düzeninden 4x4 öbeklere dizilir
    let at = 0; const net = []; for (let l = 0; l < 34; l++) {
      const I = l ? 64 : 3, O = l === 33 ? 48 : 64, IG = Math.ceil(I / 4), OG = O / 4, w = new Float32Array(OG * IG * 9 * 16), c = new Float32Array(O * 2);
      for (let k = 0; k < 9; k++) for (let i = 0; i < I; i++) for (let o = 0; o < O; o++) w[(((o >> 2) * IG + (i >> 2)) * 9 + k) * 16 + (i & 3) * 4 + (o & 3)] = src[at + (k * I + i) * O + o];
      at += 9 * I * O; c.set(src.subarray(at, at += O)); if (l < 33) c.set(src.subarray(at, at += 64), O);
      net.push({ w: load(w), c: load(c), n: OG / (l === 33 ? 4 : U), p: l ? l === 33 ? pLast : pMid : pFirst }); }
    if (at !== src.length) throw new Error("Model dosyası bozuk.");
    const uni = buf(16, B.UNIFORM | B.COPY_DST); let M = null; // parça boyuna göre ara bellekler
    const bind = (p, ...l) => dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: l.map((b, i) => ({ binding: i, resource: { buffer: b } })) });
    function room(w, h) { if (M && M.w >= w && M.h >= h) return; if (M) for (const b of M.all) b.destroy(); const s = w + 2, n = s * (h + 2) * 16, px = buf(w * h * 4, B.STORAGE | B.COPY_DST), a = [0, 1].map(() => buf(n * 16, B.STORAGE | B.COPY_DST)), first = buf(n, B.STORAGE | B.COPY_DST), out = buf(w * h * 64, B.STORAGE | B.COPY_SRC), read = buf(w * h * 64, B.MAP_READ | B.COPY_DST);
      M = { w, h, s, px, a, first, out, read, all: [px, ...a, first, out, read], last: "" };
      M.gIn = bind(pIn, uni, px, first); M.g = net.map((q, l) => bind(q.p, uni, l ? a[l + 1 & 1] : first, a[l & 1], q.w, q.c)); M.gOut = bind(pOut, uni, a[1], px, out); }
    async function run(img) { const { width: w, height: h } = img; if (S.lost) throw new Error("kayip"); room(w, h);
      dev.queue.writeBuffer(uni, 0, new Uint32Array([w, h, M.s, 0])); dev.queue.writeBuffer(M.px, 0, img.data);
      let e = dev.createCommandEncoder(); if (M.last !== w + "x" + h) { for (const b of [...M.a, M.first]) e.clearBuffer(b); M.last = w + "x" + h; }
      const X = Math.ceil(w / 8), Y = Math.ceil(h / 8), go = (p, g, ...n) => { const c = e.beginComputePass(); c.setPipeline(p); c.setBindGroup(0, g); c.dispatchWorkgroups(...n); c.end(); };
      // Son katman 12 grup yazar, aynı bellekte eski 16'lı düzenin artıkları kenarda kalmasın
      go(pIn, M.gIn, X, Y, 1); net.forEach((q, l) => { if (l === 33) e.clearBuffer(M.a[1]); go(q.p, M.g[l], X, Y, q.n); if (l % 6 === 5) { dev.queue.submit([e.finish()]); e = dev.createCommandEncoder(); } });
      go(pOut, M.gOut, Math.ceil(w * 4 / 8), Math.ceil(h * 4 / 8), 1); e.clearBuffer(M.a[1]); e.copyBufferToBuffer(M.out, 0, M.read, 0, w * h * 64); dev.queue.submit([e.finish()]);
      await M.read.mapAsync(GPUMapMode.READ, 0, w * h * 64); const r = new Uint8ClampedArray(M.read.getMappedRange(0, w * h * 64).slice(0)); M.read.unmap(); return new ImageData(r, w * 4, h * 4); }
    S.run = run; S.free = () => { dev.destroy(); };
    // Parçaları eşit böler: küçük artık parçalar ve gereksiz örtüşme kalmaz
    S.upscale = async (c, alive, step) => { const w = c.width, h = c.height, sx = c.getContext("2d"), out = document.createElement("canvas"); out.width = w * 4; out.height = h * 4; const ox = out.getContext("2d");
      const nx = Math.ceil(w / tile), ny = Math.ceil(h / tile), tw = Math.ceil(w / nx), th = Math.ceil(h / ny), t0 = performance.now(); room(Math.min(w, tw + 2 * PAD), Math.min(h, th + 2 * PAD));
      for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (!alive()) return null; const x = i * tw, y = j * th, cw = Math.min(tw, w - x), ch = Math.min(th, h - y); if (cw > 0 && ch > 0) {
          const l = Math.max(0, x - PAD), t = Math.max(0, y - PAD), r = await run(sx.getImageData(l, t, Math.min(w, x + cw + PAD) - l, Math.min(h, y + ch + PAD) - t)); ox.putImageData(r, l * 4, t * 4, (x - l) * 4, (y - t) * 4, cw * 4, ch * 4); }
        k++; step(k / (nx * ny), k > 1 ? (performance.now() - t0) / k * (nx * ny - k) / 1000 : null); }
      return out; };
    const e2 = await dev.popErrorScope(), e1 = await dev.popErrorScope(); if (e1 || e2) { dev.destroy(); throw new Error((e1 || e2).message); }
    return S;
  }
  /* ---- Nesne silme modeli (MI-GAN): işlem listesi beş küçük programla çalışır ---- */
  const G0 = `struct Q{w:u32,h:u32,iw:u32,ih:u32,ig:u32,og:u32,k:u32,st:u32,pad:u32,up:u32,act:u32,add:u32}
@group(0) @binding(0) var<uniform> q:Q; @group(0) @binding(1) var<storage,read> a:array<vec4f>; @group(0) @binding(2) var<storage,read_write> b:array<vec4f>;
fn son(v:vec4f)->vec4f{ if(q.act==0u){return v;} return clamp(select(v*.2,v,v>=vec4f())*1.4142135381698608,vec4f(-256.),vec4f(256.)); }
`, G1 = G0 + `@group(0) @binding(4) var<storage,read> c:array<vec4f>; @group(0) @binding(5) var<storage,read> n:array<f32>;
fn ek(i:u32)->f32{ if(q.add==0u){return 0.;} return n[i]; }
`;
  const pwCode = U => { const u = [...Array(U).keys()]; return G1 + `@group(0) @binding(3) var<storage,read> w:array<mat4x4f>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=q.w||g.y>=q.h){return;} let i0=g.y*q.w+g.x; let o=g.z*${U}u; let e=ek(i0); ${u.map(k => `var s${k}=c[o+${k}u]+e;`).join(" ")}
 for(var i=0u;i<q.ig;i++){ let v=a[i0*q.ig+i]; ${u.map(k => `s${k}+=w[(o+${k}u)*q.ig+i]*v;`).join(" ")} } let d=i0*q.og+o; ${u.map(k => `b[d+${k}u]=son(s${k});`).join(" ")} }`; };
  // Kanal başına süzgeç. up: önce iki kat büyüt ve m ile çarp
  const dwCode = G1 + `@group(0) @binding(3) var<storage,read> w:array<vec4f>; @group(0) @binding(6) var<storage,read> m:array<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=q.w||g.y>=q.h){return;} let W=i32(q.iw<<q.up); let H=i32(q.ih<<q.up); var s=c[g.z]+ek(g.y*q.w+g.x);
 for(var j=0u;j<q.k*q.k;j++){ let y=i32(g.y*q.st+j/q.k)-i32(q.pad); let x=i32(g.x*q.st+j%q.k)-i32(q.pad); if(x<0||y<0||x>=W||y>=H){continue;}
  var v=a[((u32(y)>>q.up)*q.iw+(u32(x)>>q.up))*q.ig+g.z]; if(q.up==1u){ v*=m[u32(y*W+x)]; } s+=w[g.z*q.k*q.k+j]*v; }
 b[(g.y*q.w+g.x)*q.og+g.z]=son(s); }`;
  const addCode = G0 + `@group(0) @binding(3) var<storage,read> a2:array<vec4f>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=q.w||g.y>=q.h){return;} let i=(g.y*q.w+g.x)*q.og+g.z; b[i]=son(a[i]+a2[i]); }`;
  const endCode = `struct Q{w:u32,h:u32}; @group(0) @binding(0) var<uniform> q:Q; @group(0) @binding(1) var<storage,read> a:array<vec4f>; @group(0) @binding(2) var<storage,read_write> b:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=q.w||g.y>=q.h){return;} let i=g.y*q.w+g.x; b[i]=pack4x8unorm(vec4f(clamp(a[i].rgb*.5+.5,vec3f(),vec3f(1.)),1.)); }`;

  // m: model listesi, W: {no: {s: biçim, d: Float32Array}}, N: giriş kenarı. Beklenmeyen bir işlem görürse hata verir, ai.js eski yola döner.
  async function graph(m, W, N) {
    const ad = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" }); if (!ad || ad.info?.isFallbackAdapter) return null;
    const dev = await ad.requestDevice(), B = GPUBufferUsage, S = { lost: false }; dev.lost.then(() => { S.lost = true; });
    const fail = t => { dev.destroy(); throw new Error("Hızlı yol bu modeli tanımıyor: " + t); }, scopes = ["validation", "out-of-memory"], open = () => scopes.forEach(s => dev.pushErrorScope(s)), shut = async () => { const e = (await Promise.all([dev.popErrorScope(), dev.popErrorScope()])).find(Boolean); if (e) { dev.destroy(); throw new Error(e.message); } };
    open(); const pipe = code => dev.createComputePipelineAsync({ layout: "auto", compute: { module: dev.createShaderModule({ code }), entryPoint: "main" } });
    const pipes = Promise.all([pwCode(8), pwCode(1), dwCode, addCode, endCode].map(pipe));
    const load = d => { const b = dev.createBuffer({ size: Math.max(16, d.byteLength), usage: B.STORAGE | B.COPY_DST }); dev.queue.writeBuffer(b, 0, d); return b; }, uni = l => { const b = dev.createBuffer({ size: 48, usage: B.UNIFORM | B.COPY_DST }); dev.queue.writeBuffer(b, 0, new Uint32Array([...l, ...Array(12 - l.length).fill(0)])); return b; };
    const zero = load(new Float32Array(4 * 256)), maps = new Map(), map = i => { if (!maps.has(i)) maps.set(i, load(W[i].d)); return maps.get(i); }, num = i => W[i] && W[i].d.length === 1 ? W[i].d[0] : NaN, near = (a, b) => Math.abs(a - b) < 1e-6;
    const L = m.g, uses = {}; for (const [, X] of L) for (const i of X) uses[i] = (uses[i] || 0) + 1;
    const T = { 0: { w: N, h: N, c: 4, slot: 0 } }, slots = [N * N * 16], free = [], steps = [], left = { ...uses };
    const take = size => { let k = free.findIndex(i => slots[i] === size); if (k < 0) { slots.push(size); return slots.length - 1; } return free.splice(k, 1)[0]; }, drop = i => { if (!--left[i]) free.push(T[i].slot); };
    const put = (o, w, h, c) => T[o] = { w, h, c, slot: take(w * h * Math.ceil(c / 4) * 16) };
    let i = 0; const next = (o, op) => L[i + 1] && L[i + 1][0] === op && uses[o] === 1 && L[i + 1][1].includes(o) ? L[i + 1] : null;
    const act = o => { const a = next(o, "LeakyRelu"); if (!a) return [o, 0]; const b = L[i + 2], c = L[i + 3]; if (!near(a[3].alpha, .2) || b[0] !== "Mul" || b[1][0] !== a[2] || !near(num(b[1][1]), Math.SQRT2) || c[0] !== "Clip" || c[1][0] !== b[2] || num(c[1][1]) !== -256 || num(c[1][2]) !== 256) fail("etkinleştirme"); i += 3; return [c[2], 1]; };
    const spread = (o, w, h) => { const a = next(o, "Add"), k = a && a[1][0] === o && W[a[1][1]]; if (!k || k.d.length !== w * h) return [o, null]; i++; return [a[2], map(a[1][1])]; };
    for (; i < L.length; i++) {
      let [op, X, o, A] = L[i], x = X[0], up = 0, mul = zero, pad = null;
      if (op === "Resize") { const sc = W[X[2]]?.d, b = L[i + 1], c = L[i + 2], d = L[i + 3], t = T[x]; if (A.mode !== "nearest" || A.nearest_mode !== "floor" || A.coordinate_transformation_mode !== "asymmetric" || !sc || [...sc] + "" !== "1,1,2,2" || b[0] !== "Mul" || b[1][0] !== o || W[b[1][1]]?.d.length !== t.w * t.h * 4 || c[0] !== "Pad" || c[1][0] !== b[2] || [...W[c[1][1]].d] + "" !== "0,0,2,2,0,0,1,1" || d[0] !== "Conv" || d[1][0] !== c[2] || (d[3].pads || []).some(Boolean)) fail("büyütme"); up = 1; mul = map(b[1][1]); pad = 2; i += 3; [op, X, o, A] = L[i]; }
      const t = T[x];
      if (op === "Conv") {
        const w = W[X[1]], [O, I, k, k2] = w.s, g = A.group || 1, p = A.pads || [0, 0, 0, 0], st = (A.strides || [1])[0], deep = g > 1; if (k !== k2 || (A.dilations || [1]).some(v => v !== 1) || p.some(v => v !== p[0]) || (deep ? g !== O || I !== 1 || O !== t.c : k !== 1 || p[0] || st !== 1 || I !== t.c)) fail("evrişim");
        const OG = Math.ceil(O / 4), IG = Math.ceil(t.c / 4), pd = pad ?? p[0], size = n => up ? n * 2 : Math.floor((n + 2 * pd - k) / st) + 1, W2 = size(t.w), H2 = size(t.h); let F; // aynı ağırlık birkaç yerde geçebilir, bir kez yüklenir
        if (w.b) ; else if (deep) { F = new Float32Array(OG * k * k * 4); for (let c = 0; c < O; c++) for (let j = 0; j < k * k; j++) F[((c >> 2) * k * k + j) * 4 + (c & 3)] = w.d[c * k * k + j]; }
        else { F = new Float32Array(OG * IG * 16); for (let c = 0; c < O; c++) for (let j = 0; j < I; j++) F[((c >> 2) * IG + (j >> 2)) * 16 + (j & 3) * 4 + (c & 3)] = w.d[c * I + j]; }
        const bias = X[2] >= 0 ? (() => { const z = new Float32Array(OG * 4); z.set(W[X[2]].d); return load(z); })() : zero; if (!w.b) { w.b = load(F); w.d = null; } let noise, on; [o, noise] = spread(o, W2, H2); [o, on] = act(o); put(o, W2, H2, O);
        const U = deep ? 1 : OG % 8 ? 1 : 8; steps.push({ p: deep ? 2 : U === 8 ? 0 : 1, a: t.slot, b: T[o].slot, u: uni([W2, H2, t.w, t.h, IG, OG, k, st, pd, up, on, noise ? 1 : 0]), rest: deep ? [w.b, bias, noise || zero, mul] : [w.b, bias, noise || zero], n: [W2, H2, OG / U] }); drop(x);
      } else if (op === "Add" && T[X[1]]) { const s = T[X[1]]; if (s.w !== t.w || s.h !== t.h || s.c !== t.c) fail("toplama"); let on; [o, on] = act(o); put(o, t.w, t.h, t.c); const OG = Math.ceil(t.c / 4); steps.push({ p: 3, a: t.slot, a2: s.slot, b: T[o].slot, u: uni([t.w, t.h, t.w, t.h, OG, OG, 0, 0, 0, 0, on]), rest: [], n: [t.w, t.h, OG] }); drop(x); drop(X[1]);
      } else if (op === "Mul" && num(X[1]) === .5 && i === L.length - 4) { const [a, b, c] = L.slice(i + 1); if (a[0] !== "Add" || num(a[1][1]) !== .5 || b[0] !== "Mul" || num(b[1][1]) !== 255 || c[0] !== "Clip" || num(c[1][1]) !== 0 || num(c[1][2]) !== 255 || c[2] !== m.o || t.c !== 3) fail("son"); S.w = t.w; S.h = t.h; steps.push({ p: 4, a: t.slot, u: uni([t.w, t.h]), n: [t.w, t.h, 1] }); i += 3;
      } else fail(op);
    }
    const P = await pipes; await shut();
    // x: Float32Array, piksel başına 4 sayı. Ara bellekler iş bitince geri verilir.
    S.run = async x => { if (S.lost) throw new Error("kayip"); open(); const M = slots.map(size => dev.createBuffer({ size, usage: B.STORAGE | B.COPY_DST })), n = S.w * S.h * 4, out = dev.createBuffer({ size: n, usage: B.STORAGE | B.COPY_SRC }), read = dev.createBuffer({ size: n, usage: B.MAP_READ | B.COPY_DST });
      try { dev.queue.writeBuffer(M[0], 0, x); let e = dev.createCommandEncoder();
        steps.forEach((s, k) => { const c = e.beginComputePass(), l = [s.u, M[s.a], s.b === undefined ? out : M[s.b], ...(s.a2 === undefined ? s.rest || [] : [M[s.a2]])]; c.setPipeline(P[s.p]); c.setBindGroup(0, dev.createBindGroup({ layout: P[s.p].getBindGroupLayout(0), entries: l.map((buffer, binding) => ({ binding, resource: { buffer } })) })); c.dispatchWorkgroups(Math.ceil(s.n[0] / 8), Math.ceil(s.n[1] / 8), s.n[2]); c.end(); if (k % 12 === 11) { dev.queue.submit([e.finish()]); e = dev.createCommandEncoder(); } });
        e.copyBufferToBuffer(out, 0, read, 0, n); dev.queue.submit([e.finish()]); const bad = shut(); await read.mapAsync(GPUMapMode.READ).catch(() => {}); await bad; return new Uint8ClampedArray(read.getMappedRange().slice(0));
      } finally { for (const b of [...M, out, read]) b.destroy(); } };
    S.free = () => dev.destroy(); return S;
  }
  return { make, graph };
})();
