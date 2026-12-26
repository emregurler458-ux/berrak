"use strict";
// Last Touch medya araçları: PDF, ses ayıklama, slayt gösterisi, hedef boyut hesabı. Her şey cihazda çalışır.
const AracMedya = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hush = () => {};
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  // iPhone tuval belleğini geç bırakıyor, elle boşalt
  const free = c => { c.width = c.height = 0; };
  const toJpeg = (c, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("Fotoğraf hazırlanamadı. Bellek yetmemiş olabilir.")), "image/jpeg", q));

  // Beyaz zemine, kademeli küçülterek çizer (tek adımda küçültme pürüz yapıyor)
  function shrink(src, w, h, tw, th) {
    tw = Math.max(1, Math.round(tw)); th = Math.max(1, Math.round(th));
    let s = 1, cur = src, cw = w, ch = h;
    while (tw * s * 2 < w && tw * th * s * s * 4 <= 12e6) s *= 2;
    for (; s >= 1; s /= 2) {
      const c = canvas(tw * s, th * s), x = c.getContext("2d");
      if (s === 1) { x.fillStyle = "#fff"; x.fillRect(0, 0, tw, th); }
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
      x.drawImage(cur, 0, 0, cw, ch, 0, 0, c.width, c.height);
      if (cur !== src) free(cur);
      cur = c; cw = c.width; ch = c.height;
    }
    return cur;
  }

  async function decode(blob, i) {
    try { return await createImageBitmap(blob); }
    catch { throw new Error(`${i + 1}. fotoğraf açılamadı. Onu çıkarıp yeniden dene.`); }
  }

  /* ---------- PDF ---------- */
  function exifTurn(b, p, end) {
    const le = b[p] === 0x49, u16 = o => le ? b[o] | b[o + 1] << 8 : b[o] << 8 | b[o + 1];
    const u32 = o => le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2);
    if (p + 8 > end || u16(p + 2) !== 42) return 1;
    const d = p + u32(p + 4); if (d + 2 > end) return 1;
    for (let i = 0, n = u16(d); i < n; i++) {
      const e = d + 2 + i * 12; if (e + 12 > end) break;
      if (u16(e) === 0x112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
    }
    return 1;
  }

  // JPEG başlığı: gerçek boyut, renk kanalı sayısı, EXIF yönü. JPEG değilse null
  function readJpeg(b) {
    if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
    let p = 2, turn = 0, adobe = false;
    while (p + 4 <= b.length) {
      if (b[p] !== 0xFF) return null;
      const m = b[p + 1];
      if (m === 0xFF) { p++; continue; }
      if (m === 1 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
      if (m === 0xD9 || m === 0xDA) return null;
      const len = b[p + 2] << 8 | b[p + 3], d = p + 4, end = p + 2 + len;
      if (len < 2 || end > b.length) return null;
      if (m === 0xE1 && !turn && len >= 16 && b[d] === 0x45 && b[d + 1] === 0x78 && b[d + 2] === 0x69 && b[d + 3] === 0x66 && !b[d + 4]) turn = exifTurn(b, d + 6, end);
      if (m === 0xEE && len >= 14 && b[d] === 0x41 && b[d + 1] === 0x64 && b[d + 2] === 0x6F) adobe = true;
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        if (len < 8) return null;
        const n = b[d + 5]; if (len < 8 + 3 * n) return null;
        const h = b[d + 1] << 8 | b[d + 2], w = b[d + 3] << 8 | b[d + 4];
        // Sonu kesik dosyayı PDF okuyucular açmayabilir, tarayıcı açar
        let q = b.length - 2; while (q >= end && !(b[q] === 0xFF && b[q + 1] === 0xD9)) q--;
        const rgb = n === 3 && !adobe && b[d + 6] === 0x52 && b[d + 9] === 0x47 && b[d + 12] === 0x42;
        return { w, h, n, turn: turn || 1, plain: m <= 0xC2 && b[d] === 8 && w > 0 && h > 0 && (n === 1 || n === 3) && !rgb && q >= end };
      }
      p = end;
    }
    return null;
  }

  const SIDE = 2600, MARGIN = 18, A4 = [595.28, 841.89];
  const num = v => String(+v.toFixed(3));

  // imgs: {w,h,n,size,data}. Parçaları ve bayt konumlarını birlikte üretir
  function buildPdf(imgs) {
    const enc = new TextEncoder(), parts = [], at = []; let pos = 0;
    const put = (x, size) => { if (typeof x === "string") { x = enc.encode(x); size = x.length; } parts.push(x); pos += size; };
    const obj = (id, body) => { at[id] = pos; put(`${id} 0 obj\n${body}`); };
    put("%PDF-1.4\n%"); put(new Uint8Array([0xE2, 0xE3, 0xCF, 0xD3, 10]), 5);
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    obj(2, `<< /Type /Pages /Count ${imgs.length} /Kids [${imgs.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}] >>\nendobj\n`);
    obj(3, "<< /Producer (Last Touch) >>\nendobj\n");
    imgs.forEach((m, i) => {
      const id = 4 + i * 3, [P, Q] = m.w > m.h ? [A4[1], A4[0]] : A4;
      const k = Math.min((P - 2 * MARGIN) / m.w, (Q - 2 * MARGIN) / m.h), w = m.w * k, h = m.h * k;
      const draw = `q ${num(w)} 0 0 ${num(h)} ${num((P - w) / 2)} ${num((Q - h) / 2)} cm /I Do Q`;
      obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${P} ${Q}] /Resources << /XObject << /I ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>\nendobj\n`);
      obj(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
      obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${m.w} /Height ${m.h} /ColorSpace /${m.n === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${m.size} >>\nstream\n`);
      put(m.data, m.size); put("\nendstream\nendobj\n");
    });
    const xref = pos;
    put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${at.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return parts;
  }

  async function pdf(pages, say = hush, enCok = 0) {
    if (!pages?.length) throw new Error("PDF için en az bir fotoğraf seç.");
    const imgs = [];
    for (let i = 0; i < pages.length; i++) {
      say(`PDF hazırlanıyor: ${i + 1}/${pages.length}`);
      let buf; try { buf = await pages[i].arrayBuffer(); } catch { throw new Error(`${i + 1}. fotoğraf okunamadı. Yeniden seçip dene.`); }
      let j = readJpeg(new Uint8Array(buf));
      if (!j?.plain || j.turn !== 1 || Math.max(j.w, j.h) > SIDE) {
        buf = null;
        const bmp = await decode(pages[i], i); let c;
        try { const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height)); c = shrink(bmp, bmp.width, bmp.height, bmp.width * k, bmp.height * k); }
        finally { bmp.close(); }
        try { buf = await (await toJpeg(c, .9)).arrayBuffer(); } finally { free(c); }
        j = readJpeg(new Uint8Array(buf));
        if (!j) throw new Error(`${i + 1}. fotoğraf PDF'e eklenemedi.`);
      }
      // Blob'a taşınan veri JS belleğinden çıkar, dosya sonradan silinse de PDF bozulmaz
      imgs.push({ w: j.w, h: j.h, n: j.n, size: buf.byteLength, data: new Blob([buf]) });
    }
    // Başvuru sitelerinin sınırı: önce nitelik, sonra boy adım adım düşer; yazı okunmaz olacaksa durur
    const boy = () => imgs.reduce((t, m) => t + m.size + 420, 900);
    for (const [S, q] of [[2600, .8], [2200, .72], [1900, .66], [1600, .6], [1350, .55], [1100, .5]]) {
      if (!enCok || boy() <= enCok) break;
      const pay = (enCok - 900) / imgs.length - 420;
      for (let i = 0; i < imgs.length; i++) {
        if (imgs[i].size <= pay * .6) continue; // zaten küçük sayfaya dokunma
        say(`PDF küçültülüyor: ${i + 1}/${imgs.length}`);
        const bmp = await decode(pages[i], i); let c;
        try { const k = Math.min(1, S / Math.max(bmp.width, bmp.height)); c = shrink(bmp, bmp.width, bmp.height, bmp.width * k, bmp.height * k); } finally { bmp.close(); }
        let b; try { b = await toJpeg(c, q); } finally { free(c); }
        if (b.size < imgs[i].size) { const j = readJpeg(new Uint8Array(await b.arrayBuffer())); if (j) imgs[i] = { w: j.w, h: j.h, n: j.n, size: b.size, data: b }; }
      }
    }
    if (enCok && boy() > enCok) throw new Error(`${imgs.length} sayfa ${enCok / 1e6} MB'a okunur biçimde sığmıyor. Daha az sayfa ya da daha yüksek sınır seç.`);
    return new Blob(buildPdf(imgs), { type: "application/pdf" });
  }

  /* ---------- Ses ---------- */
  // Kaydın kendi örnekleme hızı. Bulunamazsa 0 (tarayıcının hızı kullanılır)
  function soundRate(buf) {
    const v = new DataView(buf), N = v.byteLength, ok = r => r > 24000 && r <= 96000 ? r : 0;
    if (N < 16) return 0;
    if (v.getUint32(0) === 0x1A45DFA3) { // WebM: SamplingFrequency
      for (let p = 4, e = Math.min(N - 10, 262144); p < e; p++) if (v.getUint8(p) === 0xB5) {
        const s = v.getUint8(p + 1), r = s === 0x88 ? v.getFloat64(p + 2) : s === 0x84 ? v.getFloat32(p + 2) : 0;
        if ([32000, 44100, 48000, 88200, 96000].includes(r)) return r;
      }
      return 0;
    }
    const KIDS = [0x6D6F6F76, 0x7472616B, 0x6D646961, 0x6D696E66, 0x7374626C]; // moov trak mdia minf stbl
    const walk = (p, end, sound) => {
      while (p + 8 <= end) {
        let size = v.getUint32(p), head = 8; const type = v.getUint32(p + 4);
        if (size === 1 && p + 16 <= end) { size = v.getUint32(p + 8) * 4294967296 + v.getUint32(p + 12); head = 16; } else if (!size) size = end - p;
        if (size < head || p + size > end) return 0;
        if (type === 0x736D6864) sound = true; // smhd
        if (KIDS.includes(type)) { const r = walk(p + head, p + size, sound); if (r) return r; }
        // 24 kHz ve altı HE-AAC olabilir (gerçek hız iki katı), o yüzden dikkate alınmaz
        if (type === 0x73747364 && sound && size >= head + 44) return ok(v.getUint16(p + head + 8 + 32));
        p += size;
      }
      return 0;
    };
    return walk(0, N, false);
  }

  function wavHead(frames, ch, rate) {
    const b = new ArrayBuffer(44), v = new DataView(b), size = frames * ch * 2;
    v.setUint32(0, 0x52494646); v.setUint32(4, 36 + size, true); v.setUint32(8, 0x57415645);
    v.setUint32(12, 0x666D7420); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
    v.setUint32(36, 0x64617461); v.setUint32(40, size, true);
    return b;
  }

  // Çok kanallı seste konuşma orta kanalda olur, stereoya katılmalı
  function mixer(n) {
    const g = Math.SQRT1_2;
    if (n === 6) return [[[0, 1], [2, g], [4, g]], [[1, 1], [2, g], [5, g]]].map(l => l.map(([c, k]) => [c, k / (1 + 2 * g)]));
    if (n === 4) return [[[0, .5], [2, .5]], [[1, .5], [3, .5]]];
    return n === 1 ? [[[0, 1]]] : [[[0, 1]], [[1, 1]]];
  }

  function pcm(data, mix, from, to) {
    const ch = mix.length, v = new DataView(new ArrayBuffer((to - from) * ch * 2));
    mix.forEach((l, c) => {
      for (let i = from, o = c * 2; i < to; i++, o += ch * 2) {
        let s = 0; for (const [k, g] of l) s += data[k][i] * g;
        s = s > 1 ? 1 : s < -1 ? -1 : s || 0;
        v.setInt16(o, Math.round(s < 0 ? s * 32768 : s * 32767), true);
      }
    });
    return v.buffer;
  }

  async function audio(file, start, end, say = hush) {
    if (file.size > 400 * 1048576) throw new Error("Bu video çok büyük. Ses almak için en fazla 400 MB olmalı.");
    const from = Math.max(0, +start || 0), till = end == null || Number.isNaN(+end) ? Infinity : +end;
    if (till <= from) throw new Error("Seçtiğin aralık boş. Başlangıç ve bitişi kontrol et.");
    say("Ses okunuyor");
    let buf; try { buf = await file.arrayBuffer(); } catch { throw new Error("Video okunamadı. Yeniden seçip dene."); }
    let ac, snd = null;
    try {
      const rate = soundRate(buf);
      try { ac = rate ? new AudioContext({ sampleRate: rate }) : new AudioContext(); } catch { ac = new AudioContext(); }
      snd = await ac.decodeAudioData(buf);
    } catch { /* aşağıda anlatılır */ }
    finally { buf = null; try { ac?.close()?.catch?.(hush); } catch { /* zaten kapalı */ } }
    if (!snd?.length) throw new Error("Bu videonun sesi alınamadı. Videoda ses olmayabilir.");
    const rate = snd.sampleRate, a = Math.min(snd.length, Math.round(from * rate)), b = Math.min(snd.length, Math.round(till * rate));
    if (b <= a) throw new Error("Seçtiğin aralıkta ses yok. Başka bir yer seç.");
    const mix = mixer(snd.numberOfChannels), data = Array.from({ length: snd.numberOfChannels }, (_, i) => snd.getChannelData(i));
    const parts = [wavHead(b - a, mix.length, rate)], STEP = 1 << 20;
    for (let p = a; p < b; p += STEP) {
      say(`Ses hazırlanıyor: %${Math.round((p - a) / (b - a) * 100)}`);
      parts.push(new Blob([pcm(data, mix, p, Math.min(b, p + STEP))]));
      await new Promise(r => setTimeout(r)); // ekran donmasın
    }
    return new Blob(parts, { type: "audio/wav" });
  }

  /* ---------- Slayt gösterisi ---------- */
  const FADE = .6, ZOOM = .06;

  // t anında hangi fotoğraf(lar), geçişin neresi, ne kadar yakın. Saf hesap
  function timeline(n, sec, zoom) {
    const fade = Math.min(FADE, sec / 2), total = n * sec;
    const size = (i, t) => { if (!zoom) return 1; const p = clamp((t - i * sec) / (sec + fade), 0, 1); return 1 + ZOOM * (i % 2 ? 1 - p : p); };
    return { total, fade, at(t) {
      t = clamp(t, 0, total);
      const i = Math.min(n - 1, Math.floor(t / sec + 1e-9)), m = i ? clamp((t - i * sec) / fade, 0, 1) : 1;
      return { i, z: size(i, t), mix: m * m * (3 - 2 * m), prev: m < 1 ? i - 1 : -1, pz: m < 1 ? size(i - 1, t) : 1 };
    } };
  }

  // Durdurulabilen saat (ms alır, saniye verir)
  function stopwatch() {
    let sum = 0, since = null;
    return { get on() { return since !== null; }, go(now) { since ??= now; }, hold(now) { if (since !== null) { sum += now - since; since = null; } },
      t: now => (sum + (since === null ? 0 : now - since)) / 1000 };
  }

  // Bulanık, koyu zemin: küçük tuvalde kutu bulanıklığı (ctx.filter Safari'de yok)
  function backdrop(src, w, h, W, H) {
    const k = 96 / Math.max(W, H), bw = Math.max(2, Math.round(W * k)), bh = Math.max(2, Math.round(H * k));
    const s = Math.max(bw / w, bh / h), c = canvas(bw, bh), x = c.getContext("2d", { willReadFrequently: true });
    const small = shrink(src, w, h, w * s, h * s);
    x.drawImage(small, (small.width - bw) / 2, (small.height - bh) / 2, bw, bh, 0, 0, bw, bh);
    free(small);
    const im = x.getImageData(0, 0, bw, bh); blur(im.data, bw, bh, 5, .5); x.putImageData(im, 0, 0);
    return c;
  }
  function blur(d, w, h, r, dim) {
    const line = new Float32Array(Math.max(w, h));
    const pass = (o, step, n) => { for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) line[i] = d[o + i * step + c];
      let s = 0; for (let i = -r; i <= r; i++) s += line[clamp(i, 0, n - 1)];
      for (let i = 0; i < n; i++) { d[o + i * step + c] = s / (2 * r + 1); s += line[Math.min(n - 1, i + r + 1)] - line[Math.max(0, i - r)]; }
    } };
    for (let k = 0; k < 3; k++) { for (let y = 0; y < h; y++) pass(y * w * 4, 4, w); for (let x = 0; x < w; x++) pass(x * 4, w * 4, h); }
    for (let i = 0; i < d.length; i += 4) { d[i] *= dim; d[i + 1] *= dim; d[i + 2] *= dim; d[i + 3] = 255; }
  }

  function recorder(stream, W, H) {
    if (typeof MediaRecorder === "undefined") throw new Error("Tarayıcın video kaydını desteklemiyor.");
    const list = ["video/mp4;codecs=avc1.640033", "video/mp4;codecs=avc1.640033,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    for (const mimeType of list) if (MediaRecorder.isTypeSupported(mimeType)) {
      try { return [new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.round(clamp(W * H * 30 * .12, 4e6, 12e6)) }), mimeType.split(";")[0]]; } catch { /* sıradakini dene */ }
    }
    throw new Error("Tarayıcın video kaydını desteklemiyor.");
  }

  async function slideshow(pages, opt, say = hush, alive = () => true) {
    const n = pages?.length || 0;
    if (n < 2) throw new Error("Slayt için en az 2 fotoğraf seç.");
    if (n > 40) throw new Error("Slayta en fazla 40 fotoğraf koyabilirsin.");
    let W = Math.round(opt.W), H = Math.round(opt.H); W -= W % 2; H -= H % 2;
    if (!(W >= 16 && H >= 16)) throw new Error("Slayt boyutu geçersiz.");
    const tl = timeline(n, clamp(+opt.sec || 3, 1, 30), !!opt.zoom), PREP = .15;
    const check = () => { if (!alive()) throw new Error("Durduruldu"); };
    let last = -1; const tell = p => { const q = Math.min(100, Math.floor(p * 100 + 1e-6)); if (q > last) { last = q; say(`Slayt hazırlanıyor: %${q}`); } };
    const slides = [], live = new Map(), clock = stopwatch();
    let over = false, broke = null, rec, stream, wake, onVis, timer, raf, main, layer;
    const load = i => {
      if (i >= n || live.has(i)) return; const e = { bmp: null }; live.set(i, e);
      return decode(slides[i].blob, i).then(b => { if (over || live.get(i) !== e) b.close(); else e.bmp = b; }, x => { broke ??= x; });
    };
    const drop = i => { const e = live.get(i); live.delete(i); e?.bmp?.close(); };
    try {
      // Önce her fotoğrafı tek tek küçült: kayıt sırasında büyük dosya açmak takılma yapar
      for (let i = 0; i < n; i++) {
        check(); tell(i / n * PREP);
        const b = await decode(pages[i], i); let c;
        try {
          const k = Math.min(W / b.width, H / b.height), s = Math.min(1, k * (1 + ZOOM));
          c = shrink(b, b.width, b.height, b.width * s, b.height * s);
          slides.push({ w: b.width * k, h: b.height * k, bg: backdrop(c, c.width, c.height, W, H), blob: null });
        } finally { b.close(); }
        try { slides[i].blob = await toJpeg(c, .95); } finally { free(c); }
      }
      check(); await load(0); if (broke) throw broke; check();

      main = canvas(W, H); layer = canvas(W, H);
      const mx = main.getContext("2d", { alpha: false }), lx = layer.getContext("2d", { alpha: false });
      for (const x of [mx, lx]) { x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; }
      const one = (x, i, z) => { const s = slides[i], w = s.w * z, h = s.h * z; x.drawImage(s.bg, 0, 0, W, H); x.drawImage(live.get(i).bmp, (W - w) / 2, (H - h) / 2, w, h); };
      const paint = s => {
        if (s.prev < 0) return one(mx, s.i, s.z);
        // Ayrı katmanda birleştir, yoksa geçişte zemin araya sızıp görüntü kararır
        one(mx, s.prev, s.pz); one(lx, s.i, s.z);
        mx.globalAlpha = s.mix; mx.drawImage(layer, 0, 0); mx.globalAlpha = 1;
      };
      paint(tl.at(0));
      stream = main.captureStream(30);
      const [r, type] = recorder(stream, W, H), parts = []; rec = r;
      rec.ondataavailable = x => { if (x.data?.size) parts.push(x.data); };
      const stopped = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = () => no(new Error("Slayt kaydedilemedi. Daha küçük boyutla dene.")); });
      stopped.catch(hush);

      await new Promise((ok, no) => {
        let ready = true, drawn = -1e9;
        // Saat ile kayıt hep birlikte durur ve birlikte yürür
        const gate = () => {
          const now = performance.now(), run = ready && !document.hidden;
          if (run && !clock.on) { if (rec.state === "paused") rec.resume(); clock.go(now); }
          else if (!run && clock.on) { clock.hold(now); if (rec.state === "recording") rec.pause(); }
        };
        const awake = () => wake && !wake.released ? null : navigator.wakeLock?.request("screen").then(l => { if (over) l.release(); else wake = l; }).catch(hush);
        const wait = () => { // rAF kısılsa bile zamanlayıcı yürütür
          let hit = false; const f = () => { if (hit) return; hit = true; clearTimeout(timer); cancelAnimationFrame(raf); tick(); };
          timer = setTimeout(f, 34); raf = requestAnimationFrame(f);
        };
        const tick = () => {
          if (over) return;
          try {
            check(); if (broke) throw broke;
            const now = performance.now();
            if (now - drawn < 28) return wait();
            const t = clock.t(now), s = tl.at(t);
            for (const i of [...live.keys()]) if (i !== s.i && i !== s.prev && i !== s.i + 1) drop(i);
            load(s.i); if (s.prev < 0) load(s.i + 1);
            ready = !!live.get(s.i).bmp && (s.prev < 0 || !!live.get(s.prev)?.bmp);
            gate();
            if (ready && !document.hidden) { paint(s); drawn = now; tell(PREP + (1 - PREP) * t / tl.total); if (t >= tl.total) return ok(); }
            wait();
          } catch (x) { no(x); }
        };
        onVis = () => { if (over) return; try { gate(); if (!document.hidden) awake(); } catch (x) { no(x); } };
        document.addEventListener("visibilitychange", onVis);
        stopped.then(() => no(new Error("Kayıt yarıda kesildi. Yeniden dene.")), no);
        rec.start(1000); clock.go(performance.now()); awake(); gate(); wait();
      });
      if (rec.state !== "inactive") rec.stop();
      let late; try { await Promise.race([stopped, new Promise((_, no) => { late = setTimeout(() => no(new Error("Slayt kaydedilemedi. Yeniden dene.")), 15000); })]); } finally { clearTimeout(late); }
      check();
      const blob = new Blob(parts, { type });
      if (!blob.size) throw new Error("Slayt kaydedilemedi. Daha küçük boyutla dene.");
      tell(1);
      return { blob, ext: type.endsWith("mp4") ? "mp4" : "webm" };
    } finally {
      over = true; clearTimeout(timer); if (raf !== undefined) cancelAnimationFrame(raf);
      if (onVis) document.removeEventListener("visibilitychange", onVis);
      try { if (rec && rec.state !== "inactive") rec.stop(); } catch { /* zaten durmuş */ }
      stream?.getTracks().forEach(t => t.stop());
      wake?.release()?.catch?.(hush);
      [...live.keys()].forEach(drop); slides.forEach(s => free(s.bg)); if (main) free(main); if (layer) free(layer);
    }
  }

  /* ---------- Hedef boyut ---------- */
  function bitrate(targetMB, seconds, W, H, fps = 30) {
    const BPP = .045, LOW = 1e5; // Chrome 100 kbit/s altını kabul etmiyor
    if (![targetMB, seconds, W, H, fps].every(v => Number.isFinite(v) && v > 0)) return { video: LOW, audio: 64000, scale: 1, ok: false };
    const total = targetMB * 1048576 * 8 * .9 / seconds, audio = total < 5e5 ? 64000 : 96000;
    const room = Math.floor(total - audio), video = clamp(room, LOW, 40e6), bpp = video / (W * H * fps);
    // Aşağı yuvarla ki kare başına bit sınırın altına inmesin
    const scale = bpp >= BPP ? 1 : Math.max(.25, Math.floor(Math.sqrt(bpp / BPP) * 1000) / 1000);
    const ok = room >= LOW && bpp / (scale * scale) >= BPP * .999 && (scale === 1 || Math.min(W, H) * scale >= 120);
    return { video, audio, scale, ok };
  }

  /* ---------- Dosyanın künyesi: gerçek türü, çekim tarihi, baskı ölçüsü ---------- */
  const TARIH = /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/, yaz4 = (v, n) => [...Array(n)].map((_, i) => Math.floor(v / 256 ** (n - 1 - i)) & 255), dizi = s => [...s].map(c => c.charCodeAt(0));
  // EXIF'ten yalnız çekim tarihi alınır; konum, telefon adı ve seri numarası bilerek alınmaz
  function exifTarih(b) {
    const le = b[0] === 0x49, N = (p, n) => { let s = 0; for (let i = 0; i < n; i++) s = s * 256 + (b[p + (le ? n - 1 - i : i)] ?? 0); return s; }; if (b.length < 14 || N(2, 2) !== 42) return null;
    const bul = (d, t) => { for (let i = 0, n = Math.min(500, N(d, 2)); i < n && d + 14 + i * 12 <= b.length; i++) if (N(d + 2 + i * 12, 2) === t) return d + 2 + i * 12; return 0; };
    const s = (d, t) => { const e = bul(d, t), n = e && N(e + 4, 4), o = n > 4 ? N(e + 8, 4) : e + 8; return e && n < 64 ? String.fromCharCode(...b.subarray(o, o + n)).replace(/\0.*$/s, "") : ""; };
    const e = bul(N(4, 4), 0x8769), d = e && N(e + 8, 4), t = d ? s(d, 0x9003) || s(d, 0x9004) : "", z = d ? s(d, 0x9011) : ""; return TARIH.test(t) && +t.slice(0, 4) > 1800 ? { t, z: /^[+-]\d\d:\d\d$/.test(z) ? z : "" } : null;
  }
  const TUR = [["image/jpeg", b => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF], ["image/png", b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47], ["image/webp", b => String.fromCharCode(...b.subarray(0, 4), ...b.subarray(8, 12)) === "RIFFWEBP"], ["image/gif", b => /^GIF8/.test(String.fromCharCode(...b.subarray(0, 4)))]];
  // Dosyanın yalnız başını (WebP'de parça başlıklarını) okur, bütün fotoğrafı belleğe almaz
  async function kunye(f) {
    const al = async (p, n) => new Uint8Array(await f.slice(p, p + n).arrayBuffer()), N = (b, p, n) => { let s = 0; for (let i = 0; i < n; i++) s = s * 256 + (b[p + i] ?? 0); return s; }, k = { tur: "", tarih: null, dpi: 0, hareket: false };
    let b = await al(0, 65536); k.tur = TUR.find(q => q[1](b))?.[0] || "";
    if (k.tur === "image/jpeg") for (let p = 2; p + 4 < b.length && b[p] === 0xFF;) {
      const m = b[p + 1]; if (m === 0xFF) { p++; continue; } if (m === 0xDA || m === 0xD9) break; const n = N(b, p + 2, 2), v = String.fromCharCode(...b.subarray(p + 4, p + 8)); if (n < 2) break;
      if (m === 0xE0 && v === "JFIF" && b[p + 11]) k.dpi = Math.round(N(b, p + 12, 2) * (b[p + 11] === 2 ? 2.54 : 1)); if (m === 0xE1 && v === "Exif") k.tarih ??= exifTarih(await al(p + 10, n - 8)); p += 2 + n; if (p + 24 > b.length && p < 4e6) { const y = await al(p, 65536); if (y.length < 8) break; f = f.slice(p); b = y; p = 0; }
    }
    else if (k.tur === "image/png") for (let p = 8, i = 0; i < 80; i++) { const h = await al(p, 24), n = N(h, 0, 4), t = String.fromCharCode(...h.subarray(4, 8)); if (h.length < 12 || t === "IEND") break; if (t === "pHYs" && h[16] === 1) k.dpi ||= Math.round(N(h, 8, 4) * .0254); if (t === "eXIf" && n < 1e6) k.tarih = exifTarih(await al(p + 8, n)); p += 12 + n; }
    else if (k.tur === "image/webp" && b[15] === 88) { k.hareket = !!(b[20] & 2); if (b[20] & 8) for (let p = 12, i = 0; i < 80; i++) { const h = await al(p, 8), n = h[4] + h[5] * 256 + h[6] * 65536 + h[7] * 16777216; if (h.length < 8) break; if (String.fromCharCode(...h.subarray(0, 4)) === "EXIF" && n < 1e6) { const v = await al(p + 8, n); k.tarih = exifTarih(v[0] === 0x45 ? v.subarray(6) : v); break; } p += 8 + n + (n & 1); } }
    else if (k.tur === "image/gif") { let p = 13 + (b[10] & 128 ? 3 << (b[10] & 7) + 1 : 0), n = 0; const g = b.length < f.size && f.size < 8e7 ? await al(0, f.size) : b, atla = () => { while (g[p]) p += g[p] + 1; p++; }; while (p < g.length && n < 2) { if (g[p] === 0x21) { p += 2; atla(); } else if (g[p] === 0x2C) { n++; p += 10 + (g[p + 9] & 128 ? 3 << (g[p + 9] & 7) + 1 : 0) + 1; atla(); } else break; } k.hareket = n > 1; }
    return k;
  }
  const CRC = (() => { let t; return b => { t ||= [...Array(256)].map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }); let c = -1; for (const v of b) c = t[(c ^ v) & 255] ^ c >>> 8; return ~c >>> 0; }; })();
  // Yeni üretilen JPG, PNG ya da WebP'nin başına baskı ölçüsünü ve çekim tarihini yazar; görüntü değişmez
  async function damga(blob, dpi, tarih, W, H) {
    dpi = dpi > 0 ? Math.min(65535, Math.round(dpi)) : 0; if (!dpi && !tarih) return blob; const h = new Uint8Array(await blob.slice(0, 40).arrayBuffer()), par = (...l) => new Blob(l.map(q => Array.isArray(q) ? new Uint8Array(q) : q), { type: blob.type });
    let ex = null; if (tarih) { // EXIF: kısa ve başka bilgi içermeyen bir başlık
      const g = [...(dpi ? [[0x11A, 5, 1, 0], [0x11B, 5, 1, 0], [0x128, 3, 1, 2]] : []), [0x8769, 4, 1, 0]], x = [[0x9000, 7, 4, 0], [0x9003, 2, 20, 0], ...(tarih.z ? [[0x9011, 2, 7, 0]] : [])], o1 = 8 + 6 + g.length * 12, o2 = o1 + 6 + x.length * 12, oD = o2 + 20 + (tarih.z ? 8 : 0);
      const gir = q => q.map(([t, y, n, v]) => [...yaz4(t, 2), ...yaz4(y, 2), ...yaz4(n, 4), ...(t === 0x9000 ? dizi("0232") : y === 3 ? [...yaz4(v, 2), 0, 0] : yaz4(t === 0x8769 ? o1 : t === 0x9003 ? o2 : t === 0x9011 ? o2 + 20 : oD, 4))]).flat();
      ex = [...dizi("MM\0*"), 0, 0, 0, 8, ...yaz4(g.length, 2), ...gir(g), 0, 0, 0, 0, ...yaz4(x.length, 2), ...gir(x), 0, 0, 0, 0, ...dizi(tarih.t), 0, ...(tarih.z ? [...dizi(tarih.z), 0, 0] : []), ...(dpi ? [...yaz4(dpi, 4), 0, 0, 0, 1] : [])];
    }
    if (h[0] === 0xFF && h[1] === 0xD8) { const jf = h[2] === 0xFF && h[3] === 0xE0 && h[5] === 16 && !h[4] ? 20 : 2, bas = h.slice(0, jf); if (dpi && jf === 20) { bas[13] = 1; bas[14] = bas[16] = dpi >> 8; bas[15] = bas[17] = dpi & 255; } return par(bas, ...(ex ? [[0xFF, 0xE1, ...yaz4(ex.length + 8, 2), ...dizi("Exif\0\0"), ...ex]] : []), blob.slice(bas.length)); }
    if (h[0] === 0x89) { const pc = (ad, d) => { const g = [...dizi(ad), ...d]; return [...yaz4(d.length, 4), ...g, ...yaz4(CRC(g), 4)]; }, n = yaz4(Math.round(dpi / .0254), 4); return par(blob.slice(0, 33), ...(dpi ? [pc("pHYs", [...n, ...n, 1])] : []), ...(ex ? [pc("eXIf", ex)] : []), blob.slice(33)); }
    if (ex && h[0] === 0x52 && W && H && W <= 16384 && H <= 16384) { const ters = (v, n) => yaz4(v, n).reverse(), genis = h[15] === 88, alfa = h[15] === 76 && h[24] & 16 ? 16 : 0, bas = genis ? [...h.slice(12, 30)] : [...dizi("VP8X"), 10, 0, 0, 0, alfa, 0, 0, 0, ...ters(W - 1, 3), ...ters(H - 1, 3)]; bas[8] |= 8; const son = [...dizi("EXIF"), ...ters(ex.length, 4), ...ex, ...(ex.length & 1 ? [0] : [])], go = blob.slice(genis ? 30 : 12); return par([...dizi("RIFF"), ...ters(4 + bas.length + go.size + son.length, 4), ...dizi("WEBP"), ...bas], go, son); }
    return blob;
  }

  return { pdf, audio, slideshow, bitrate, kunye, exifTarih, damga };
})();
