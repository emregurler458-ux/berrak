"use strict";
// Netleştirme modelini (Real-ESRGAN general x4v3) WebGPU ile çalıştırır. Aynı ağırlıklar, aynı hesap, yalnızca daha hızlı yol.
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
  return { make };
})();
