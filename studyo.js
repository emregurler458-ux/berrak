"use strict";
// Stüdyo: katmanlı fotoğraf düzenleyici. Studio.open(blob, ad, bitince) ile açılır; bitince(blob) sonucu alır.
const Studio = (() => {
  const lim = (v, a, b) => Math.min(b, Math.max(a, v)), coarse = matchMedia("(pointer:coarse)").matches;
  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const g2 = c => c.getContext("2d", { willReadFrequently: false });
  const copy = c => { const n = mk(c.width, c.height); g2(n).drawImage(c, 0, 0); return n; };
  const BLEND = [["source-over", "Normal"], ["multiply", "Çoğalt"], ["screen", "Ekran"], ["overlay", "Kaplama"], ["darken", "Koyulaştır"], ["lighten", "Açıklaştır"], ["color-dodge", "Renk açma"], ["color-burn", "Renk yakma"], ["hard-light", "Sert ışık"], ["soft-light", "Yumuşak ışık"], ["difference", "Fark"], ["exclusion", "Dışlama"], ["hue", "Ton"], ["saturation", "Doygunluk"], ["color", "Renk"], ["luminosity", "Parlaklık"]];
  const TOOLS = [["move", "Taşı", "V"], ["hand", "Kaydır", "H"], ["rect", "Kutuyla seç", "M"], ["oval", "Daireyle seç", "O"], ["lasso", "Çizerek seç", "L"], ["wand", "Renkle seç", "W"], ["brush", "Fırça", "B"], ["erase", "Silgi", "E"], ["clone", "Kopya fırça", "S"], ["heal", "Leke gider", "J"], ["dodge", "Aydınlat", "A"], ["burn", "Koyulaştır", "K"], ["soft", "Bulanıklaştır", "U"], ["crisp", "Keskinleştir", "N"], ["fill", "Boya kovası", "G"], ["grad", "Renk geçişi", "D"], ["shape", "Şekil", "R"], ["text", "Yazı", "T"], ["pick", "Renk al", "I"]];
  const PAINT = ["brush", "erase", "clone", "heal", "dodge", "burn", "soft", "crisp"];
  const HELP = { move: "Etkin katmanı sürükle. Seçim varsa yalnızca seçili kısım taşınır.", hand: "Görüntüyü kaydır. Fare tekerleği veya iki parmak yakınlaştırır.", rect: "Seçmek için sürükle.", oval: "Seçmek için sürükle.", lasso: "Seçilecek alanın çevresini çiz.", wand: "Benzer renkleri seçmek için dokun.", clone: "Önce kaynağa dokun, sonra kopyalanacak yere boya. Kaynağı değiştirmek için araca yeniden dokun.", heal: "Lekenin üstünü boya, çevresine göre doldurulur.", fill: "Benzer renkli alanı boyamak için dokun.", grad: "Başlangıçtan bitişe sürükle.", shape: "Çizmek için sürükle. Yeni katmana eklenir.", text: "Yazıyı gir, sonra görüntüde yerine dokun. Yeni katmana eklenir.", pick: "Rengini almak için dokun." };
  let root, D, tool = "brush", col = "#b9546a", col2 = "#ffffff", onDone, opt = { size: 40, hard: 70, alpha: 100, tol: 32, shape: "rect", fillS: true, text: "", tsize: 80, grad: "bg" };
  let view, vx, Z = 1, PX = 0, PY = 0, raf = 0, hist, hi, ilk, src0, dlg = null;
  const q = s => root.querySelector(s);

  /* ---- Belge ---- */
  const L = () => D.layers[D.act];
  const layer = (c, name) => ({ c, name, vis: true, op: 1, blend: "source-over", mask: null });
  const snapshot = () => ({ w: D.w, h: D.h, act: D.act, sel: D.sel, maskOn: !!D.maskOn, layers: D.layers.map(l => ({ ...l })) });
  // Kanvaslar yerinde değiştirilmez, kopyası değiştirilir. Bu yüzden geçmiş yalnızca başvuruları tutar.
  function save() { hist = hist.slice(Math.max(0, hi - (coarse ? 8 : 18)), hi + 1); hist.push(snapshot()); hi = hist.length - 1; ui(); draw(); }
  function go(d) { if (dlg || !hist[hi + d]) return; const o = D, vardi = !!L().mask; hi += d; const s = hist[hi]; D = { ...s, layers: s.layers.map(l => ({ ...l })) };
    D.maskOn = !!L().mask && (vardi && o.act === D.act ? !!o.maskOn : s.maskOn); maskeBitti(o.maskOn); edge = null; if (o.w !== D.w || o.h !== D.h) { src0 = null; fit(); } ui(); draw(); }
  const maskeBitti = acikti => { if (acikti && !D.maskOn && tool === "erase") { tool = "hand"; note("Maske kapandı. Silgi artık fotoğrafı siler."); } }; // silgi elde kalıp fotoğrafı silmesin
  const degisti = () => hi > 0 || hist[0] !== ilk; // eski basamaklar atılınca da değişiklik sayılır
  function masked(l) { if (!l.mask) return l.c; const t = copy(l.c), x = g2(t); x.globalCompositeOperation = "destination-in"; x.drawImage(l.mask, 0, 0); return t; }
  function flat(bg) {
    const c = mk(D.w, D.h), x = g2(c); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, D.w, D.h); }
    for (const l of D.layers) if (l.vis) { x.globalAlpha = l.op; x.globalCompositeOperation = l.blend; x.drawImage(masked(l), 0, 0); }
    return c;
  }

  /* ---- Görünüm ---- */
  let edge = null, over = null; // over: sürükleme sırasında çizilen kılavuz
  function draw() { if (!raf) raf = requestAnimationFrame(paint); }
  function paint() {
    raf = 0; if (!D) return; if (st?.dirty) apply(); const W = view.width, H = view.height, r = devicePixelRatio || 1;
    vx.setTransform(1, 0, 0, 1, 0, 0); vx.fillStyle = "#1e242e"; vx.fillRect(0, 0, W, H); vx.setTransform(r, 0, 0, r, 0, 0);
    vx.fillStyle = checker(); vx.fillRect(PX, PY, D.w * Z, D.h * Z);
    vx.imageSmoothingEnabled = Z < 3; vx.drawImage(flat(), PX, PY, D.w * Z, D.h * Z);
    if (D.sel) { if (!edge) edge = outline(D.sel); vx.drawImage(edge, PX, PY, D.w * Z, D.h * Z); }
    if (D.maskOn && L().mask) { const t = mk(D.w, D.h), x = g2(t); x.fillStyle = "#e0442f"; x.fillRect(0, 0, D.w, D.h); x.globalCompositeOperation = "destination-out"; x.drawImage(L().mask, 0, 0); vx.globalAlpha = .45; vx.drawImage(t, PX, PY, D.w * Z, D.h * Z); vx.globalAlpha = 1; }
    if (over) { vx.save(); vx.translate(PX, PY); vx.scale(Z, Z); vx.lineWidth = 1.5 / Z; vx.strokeStyle = "#f5f2ea"; vx.shadowColor = "#000"; vx.shadowBlur = 3; vx.stroke(over); vx.restore(); }
    if (tool === "clone" && src0) { vx.strokeStyle = "#b9546a"; vx.lineWidth = 2; const x = PX + src0.x * Z, y = PY + src0.y * Z; vx.beginPath(); vx.moveTo(x - 9, y); vx.lineTo(x + 9, y); vx.moveTo(x, y - 9); vx.lineTo(x, y + 9); vx.stroke(); }
    if (hover && PAINT.includes(tool)) { vx.beginPath(); vx.arc(hover[0], hover[1], opt.size / 2 * Z, 0, 7); vx.lineWidth = 1; vx.strokeStyle = "#000"; vx.stroke(); vx.beginPath(); vx.arc(hover[0], hover[1], opt.size / 2 * Z + 1, 0, 7); vx.strokeStyle = "#fff"; vx.stroke(); }
  }
  let chk; function checker() { if (!chk) { const c = mk(16, 16), x = g2(c); x.fillStyle = "#c9d1cf"; x.fillRect(0, 0, 16, 16); x.fillStyle = "#eef1f0"; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); chk = vx.createPattern(c, "repeat"); } return chk; }
  function outline(m) {
    const k = Math.max(1, Math.round(1.5 / Z)), a = mk(D.w, D.h), x = g2(a);
    for (const [i, j] of [[k, 0], [-k, 0], [0, k], [0, -k]]) x.drawImage(m, i, j);
    x.globalCompositeOperation = "destination-out"; x.drawImage(m, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = "#d1567a"; x.fillRect(0, 0, D.w, D.h); return a;
  }
  function fit() { const b = q(".s-view").getBoundingClientRect(), r = devicePixelRatio || 1; view.width = Math.max(1, b.width * r); view.height = Math.max(1, b.height * r); Z = Math.min((b.width - 24) / D.w, (b.height - 24) / D.h, 4); PX = (b.width - D.w * Z) / 2; PY = (b.height - D.h * Z) / 2; edge = null; draw(); }
  function zoomAt(x, y, k) { const n = lim(Z * k, .03, 24); PX = x - (x - PX) * n / Z; PY = y - (y - PY) * n / Z; Z = n; edge = null; draw(); }

  /* ---- Piksel işlemleri ---- */
  // Kenardan taşan işlem saydam yer bırakmasın diye görüntüyü çevresine aynalar
  function aynala(c, p) {
    const t = mk(c.width + 2 * p, c.height + 2 * p), y = g2(t);
    for (const dx of [-1, 1, 0]) for (const dy of [-1, 1, 0]) { y.save(); y.translate(p + (dx > 0 ? 2 * c.width : 0), p + (dy > 0 ? 2 * c.height : 0)); y.scale(dx ? -1 : 1, dy ? -1 : 1); y.drawImage(c, 0, 0); y.restore(); } return t;
  }
  function blurCanvas(c, r) {
    if (r < .3) return copy(c);
    const o = mk(c.width, c.height), x = g2(o); if ("filter" in x) {
      const p = Math.ceil(r * 3), t = aynala(c, p); x.filter = `blur(${r}px)`; x.drawImage(t, -p, -p); x.filter = "none"; return o;
    }
    const k = Math.min(1, 2 / r), s = mk(Math.max(1, c.width * k | 0), Math.max(1, c.height * k | 0)); // eski Safari
    g2(s).drawImage(c, 0, 0, s.width, s.height); const im = g2(s).getImageData(0, 0, s.width, s.height); box(im, 2); box(im, 2); g2(s).putImageData(im, 0, 0); x.imageSmoothingQuality = "high"; x.drawImage(s, 0, 0, c.width, c.height); return o;
  }
  function box(im, r) {
    const w = im.width, h = im.height, d = im.data, n = 2 * r + 1;
    for (const [A, B, sa, sb] of [[h, w, w * 4, 4], [w, h, 4, w * 4]]) { const t = new Uint8ClampedArray(B); for (let a = 0; a < A; a++) for (let k = 0; k < 4; k++) { const o = a * sa + k; let s = 0; for (let i = -r; i <= r; i++) s += d[o + lim(i, 0, B - 1) * sb]; for (let b = 0; b < B; b++) { t[b] = s / n; s += d[o + Math.min(B - 1, b + r + 1) * sb] - d[o + Math.max(0, b - r) * sb]; } for (let b = 0; b < B; b++) d[o + b * sb] = t[b]; } }
  }
  const each = f => (c, p) => { const o = copy(c), x = g2(o), im = x.getImageData(0, 0, o.width, o.height); f(im.data, p, o.width, o.height); x.putImageData(im, 0, 0); return o; };
  const lut = (f) => each((d, p) => { const [r, g, b] = f(p); for (let i = 0; i < d.length; i += 4) { d[i] = r[d[i]]; d[i + 1] = g[d[i + 1]]; d[i + 2] = b[d[i + 2]]; } });
  const table = f => Uint8ClampedArray.from({ length: 256 }, (_, i) => f(i / 255) * 255);
  function spline(pts) { // tekdüze kübik (Fritsch-Carlson)
    const n = pts.length, X = pts.map(p => p[0]), Y = pts.map(p => p[1]), m = [], t = [];
    for (let i = 0; i < n - 1; i++) m.push((Y[i + 1] - Y[i]) / Math.max(1e-4, X[i + 1] - X[i]));
    t.push(m[0]); for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : 2 * m[i - 1] * m[i] / (m[i - 1] + m[i])); t.push(m[n - 2]);
    return x => { if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1]; let i = 0; while (x > X[i + 1]) i++; const h = X[i + 1] - X[i], s = (x - X[i]) / h, s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * Y[i] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * Y[i + 1] + (s3 - s2) * h * t[i + 1]; };
  }
  const S = (id, name, a, b, v, st = 1) => ({ id, name, a, b, v, st });
  const ADJ = {
    "Seviyeler": { hist: 1, s: [S("lo", "Siyah noktası", 0, 250, 0), S("g", "Orta ton", 10, 300, 100), S("hi", "Beyaz noktası", 5, 255, 255), S("ol", "Çıkış siyahı", 0, 255, 0), S("oh", "Çıkış beyazı", 0, 255, 255)], f: lut(p => { const t = table(v => (p.ol + Math.pow(lim((v * 255 - p.lo) / Math.max(1, p.hi - p.lo), 0, 1), 100 / p.g) * (p.oh - p.ol)) / 255); return [t, t, t]; }) },
    "Eğriler": { curve: 1, s: [], f: lut(p => { const m = spline(p.c.rgb), k = n => { const f = spline(p.c[n]); return table(v => lim(f(lim(m(v), 0, 1)), 0, 1)); }; return [k("r"), k("g"), k("b")]; }) },
    "Parlaklık ve kontrast": { s: [S("b", "Parlaklık", -100, 100, 0), S("c", "Kontrast", -100, 100, 0)], f: lut(p => { const k = p.c < 0 ? 1 + p.c / 100 : 1 + p.c / 50, t = table(v => (v - .5) * k + .5 + p.b / 250); return [t, t, t]; }) },
    "Pozlama": { s: [S("e", "Pozlama", -30, 30, 0), S("g", "Gama", 20, 300, 100)], f: lut(p => { const t = table(v => Math.pow(lim(v * Math.pow(2, p.e / 10), 0, 1), 100 / p.g)); return [t, t, t]; }) },
    "Ton ve doygunluk": { s: [S("h", "Ton", -180, 180, 0), S("s", "Doygunluk", -100, 100, 0), S("l", "Açıklık", -100, 100, 0)], f: each((d, p) => { // ton çevirme matrisi (parlaklığı korur)
      const a = p.h * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), R = .213, G = .715, B = .072, k = 1 + p.s / 100, l = p.l / 100;
      const m = [R + c * (1 - R) - s * R, G - c * G - s * G, B - c * B + s * (1 - B), R - c * R + s * .143, G + c * (1 - G) + s * .14, B - c * B - s * .283, R - c * R - s * (1 - R), G - c * G + s * G, B + c * (1 - B) + s * B];
      for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; let x = m[0] * r + m[1] * g + m[2] * b, y = m[3] * r + m[4] * g + m[5] * b, z = m[6] * r + m[7] * g + m[8] * b; const Y = R * x + G * y + B * z; x = Y + (x - Y) * k; y = Y + (y - Y) * k; z = Y + (z - Y) * k; if (l > 0) { x += (255 - x) * l; y += (255 - y) * l; z += (255 - z) * l; } else { x *= 1 + l; y *= 1 + l; z *= 1 + l; } d[i] = x; d[i + 1] = y; d[i + 2] = z; } }) },
    "Renk dengesi": { s: [S("r", "Camgöbeği / kırmızı", -100, 100, 0), S("g", "Macenta / yeşil", -100, 100, 0), S("b", "Sarı / mavi", -100, 100, 0)], f: lut(p => [p.r, p.g, p.b].map(k => table(v => v + k / 100 * .8 * v * (1 - v) + k / 1000))) },
    "Gölgeler ve açık tonlar": { s: [S("s", "Gölgeleri aç", 0, 100, 40), S("h", "Açık tonları kıs", 0, 100, 0)], f: (c, p) => { const b = g2(blurCanvas(c, Math.max(c.width, c.height) / 60)).getImageData(0, 0, c.width, c.height).data; return each(d => { for (let i = 0; i < d.length; i += 4) { const Y = (b[i] * .3 + b[i + 1] * .59 + b[i + 2] * .11) / 255, k = 1 + p.s / 100 * 1.4 * Math.pow(1 - Y, 3) - p.h / 100 * .55 * Math.pow(Y, 3); d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } })(c, p); } },
    "Siyah beyaz": { s: [S("r", "Kırmızılar", 0, 200, 30), S("g", "Yeşiller", 0, 200, 59), S("b", "Maviler", 0, 200, 11)], f: each((d, p) => { for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = (d[i] * p.r + d[i + 1] * p.g + d[i + 2] * p.b) / 100; }) },
    "Az renge indir": { s: [S("n", "Düzey sayısı", 2, 16, 5)], f: lut(p => { const t = table(v => Math.round(v * (p.n - 1)) / (p.n - 1)); return [t, t, t]; }) },
    "Siyah ve beyaza ayır": { s: [S("t", "Eşik", 1, 255, 128)], f: each((d, p) => { for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11 >= p.t ? 255 : 0; }) },
    "Renkleri ters çevir": { s: [], f: lut(() => { const t = table(v => 1 - v); return [t, t, t]; }) },
  };
  const FIL = {
    "Bulanıklaştır": { s: [S("r", "Yarıçap", 0, 100, 8)], f: (c, p) => blurCanvas(c, p.r) },
    "Hareket bulanıklığı": { s: [S("a", "Açı", -90, 90, 0), S("r", "Uzaklık", 1, 150, 30)], f: (c, p) => { const o = mk(c.width, c.height), x = g2(o), n = Math.min(40, p.r + 1), a = p.a * Math.PI / 180, k = Math.ceil(p.r / 2) + 1, m = aynala(c, k); for (let i = 0; i < n; i++) { const t = (n > 1 ? i / (n - 1) - .5 : 0) * p.r; x.globalAlpha = 1 / (i + 1); x.drawImage(m, Math.cos(a) * t - k, Math.sin(a) * t - k); } return o; } },
    "Ayrıntılı keskinlik": { s: [S("a", "Miktar", 0, 300, 100), S("r", "Yarıçap", 1, 30, 2), S("t", "Eşik", 0, 50, 2)], f: (c, p) => { const b = g2(blurCanvas(c, p.r)).getImageData(0, 0, c.width, c.height).data; return each(d => { const k = p.a / 100; for (let i = 0; i < d.length; i += 4) for (let j = i; j < i + 3; j++) { const e = d[j] - b[j]; if (Math.abs(e) >= p.t) d[j] += e * k; } })(c, p); } },
    "Kumlanma ekle": { s: [S("a", "Miktar", 1, 100, 15)], f: each((d, p) => { for (let i = 0; i < d.length; i += 4) { const n = (Math.random() + Math.random() - 1) * p.a; d[i] += n; d[i + 1] += n; d[i + 2] += n; } }) },
    "Mozaik": { s: [S("n", "Kare boyutu", 2, 150, 20)], f: (c, p) => { const s = mk(Math.ceil(c.width / p.n), Math.ceil(c.height / p.n)), y = g2(s); y.imageSmoothingQuality = "high"; y.drawImage(aynala(c, p.n), p.n, p.n, s.width * p.n, s.height * p.n, 0, 0, s.width, s.height); const o = mk(c.width, c.height), x = g2(o); x.imageSmoothingEnabled = false; x.drawImage(s, 0, 0, s.width * p.n, s.height * p.n); return o; } },
    "Kabartma": { s: [S("a", "Miktar", 1, 10, 3)], f: each((d, p, w, h) => { const s = d.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, j = (Math.min(h - 1, y + 1) * w + Math.min(w - 1, x + 1)) * 4; d[i] = d[i + 1] = d[i + 2] = 128 + ((s[i] + s[i + 1] + s[i + 2]) - (s[j] + s[j + 1] + s[j + 2])) / 3 * p.a; } }) },
    "Kenarları bul": { s: [], f: each((d, p, w, h) => { const s = d.slice(), Y = i => s[i] * .3 + s[i + 1] * .59 + s[i + 2] * .11; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, r = (y * w + Math.min(w - 1, x + 1)) * 4, b = (Math.min(h - 1, y + 1) * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255 - 3 * Math.hypot(Y(i) - Y(r), Y(i) - Y(b)); } }) },
    "Kenar karartma": { s: [S("a", "Miktar", 0, 100, 50), S("r", "Genişlik", 10, 100, 60)], f: (c, p) => { const o = copy(c), x = g2(o), R = Math.hypot(c.width, c.height) / 2, g = x.createRadialGradient(c.width / 2, c.height / 2, R * (1 - p.r / 100), c.width / 2, c.height / 2, R); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${p.a / 100})`); x.globalCompositeOperation = "source-atop"; x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); return o; } },
  };
  // Sonucu yalnızca seçili alana uygular
  function within(before, after) { if (!D.sel) return after; const t = copy(after), x = g2(t); x.globalCompositeOperation = "destination-in"; x.drawImage(D.sel, 0, 0); const o = copy(before), y = g2(o); y.globalCompositeOperation = "destination-out"; y.drawImage(D.sel, 0, 0); y.globalCompositeOperation = "lighter"; y.drawImage(t, 0, 0); return o; }

  /* ---- Ayar penceresi ---- */
  function openDlg(name, def) {
    if (dlg) return; const p = {}; def.s.forEach(s => p[s.id] = s.v); const orig = L().c; dlg = { name };
    if (def.curve) p.c = { rgb: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] };
    const el = q(".s-dlg"); el.hidden = false;
    el.innerHTML = `<h3></h3><div class="b"></div><div class="row"><button class="btn alt" data-x>Vazgeç</button><button class="btn" data-ok>Uygula</button></div>`;
    el.querySelector("h3").textContent = name; const b = el.querySelector(".b"); let t, dead = false;
    const run = () => { clearTimeout(t); t = setTimeout(now, 40); }, now = () => { clearTimeout(t); if (dead) return; L().c = within(orig, def.f(orig, p)); draw(); };
    if (def.hist || def.curve) b.append(plot(orig, def.curve ? p.c : null, run));
    for (const s of def.s) b.append(slider(s, v => { p[s.id] = v; run(); }));
    const end = ok => { clearTimeout(t); if (ok) now(); else L().c = orig; dead = true; dlg = null; el.hidden = true; el.innerHTML = ""; ok ? save() : (ui(), draw()); };
    el.querySelector("[data-x]").onclick = () => end(false); el.querySelector("[data-ok]").onclick = () => end(true); dlg.end = end; ui(); now();
  }
  function slider(s, f) { const l = document.createElement("label"); l.className = "ctl"; l.innerHTML = `<span><b></b><output></output></span><input type="range" min="${s.a}" max="${s.b}" step="${s.st}" value="${s.v}">`; l.querySelector("b").textContent = s.name; const o = l.querySelector("output"), i = l.querySelector("input"); i.setAttribute("aria-label", s.name); o.textContent = s.v; paintRange(i); i.oninput = () => { o.textContent = i.value; f(+i.value); }; return l; }
  function plot(c, curves, run) {
    const box = document.createElement("div"), k = mk(256, curves ? 256 : 90), x = g2(k), k2 = Math.min(1, 400 / Math.max(c.width, c.height)), s = mk(Math.max(1, c.width * k2 | 0), Math.max(1, c.height * k2 | 0)); g2(s).drawImage(c, 0, 0, s.width, s.height);
    const d = g2(s).getImageData(0, 0, s.width, s.height).data, H = new Uint32Array(256); for (let i = 0; i < d.length; i += 4) if (d[i + 3]) H[(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) | 0]++; const M = Math.max(...[...H].sort((a, b) => a - b).slice(0, 252), 1);
    let ch = "rgb", at = -1; k.className = "plot";
    const show = () => { x.fillStyle = "#141c28"; x.fillRect(0, 0, 256, k.height); x.fillStyle = "#4b5a72"; H.forEach((v, i) => { const h = Math.min(1, v / M) * k.height; x.fillRect(i, k.height - h, 1, h); }); if (!curves) return; const f = spline(curves[ch]); x.strokeStyle = { rgb: "#f3f6fa", r: "#ff8f86", g: "#8fd69c", b: "#8fbcff" }[ch]; x.lineWidth = 2; x.beginPath(); for (let i = 0; i < 256; i++) x.lineTo(i, 255 - lim(f(i / 255), 0, 1) * 255); x.stroke(); x.fillStyle = "#f0a3b1"; for (const [a, b] of curves[ch]) { x.beginPath(); x.arc(a * 255, 255 - b * 255, 6, 0, 7); x.fill(); } };
    if (curves) {
      const seg = document.createElement("div"); seg.className = "s-seg"; for (const [v, n] of [["rgb", "Tümü"], ["r", "Kırmızı"], ["g", "Yeşil"], ["b", "Mavi"]]) { const b = document.createElement("button"); b.textContent = n; b.setAttribute("aria-pressed", v === ch); b.onclick = () => { ch = v; seg.querySelectorAll("button").forEach(z => z.setAttribute("aria-pressed", z === b)); show(); }; seg.append(b); } box.append(seg);
      const pos = e => { const r = k.getBoundingClientRect(); return [lim((e.clientX - r.left) / r.width, 0, 1), lim(1 - (e.clientY - r.top) / r.height, 0, 1)]; };
      k.style.touchAction = "none"; k.style.cursor = "crosshair";
      k.onpointerdown = e => { const P = curves[ch], [a, b] = pos(e); at = P.findIndex(z => Math.hypot(z[0] - a, z[1] - b) < .07); if (at < 0) { at = P.findIndex(z => z[0] > a); if (at > 0) P.splice(at, 0, [a, b]); else { if (at < 0) at = P.length - 1; P[at] = [a, b]; } } if (e.isTrusted) k.setPointerCapture(e.pointerId); show(); run(); };
      k.onpointermove = e => { if (at < 0) return; const P = curves[ch], [a, b] = pos(e); P[at] = [lim(a, at ? P[at - 1][0] + .01 : 0, at < P.length - 1 ? P[at + 1][0] - .01 : 1), b]; show(); run(); };
      k.onpointerup = k.onpointercancel = () => at = -1;
      k.ondblclick = e => { const P = curves[ch], [a, b] = pos(e), i = P.findIndex(z => Math.hypot(z[0] - a, z[1] - b) < .07); if (i > 0 && i < P.length - 1) { P.splice(i, 1); show(); run(); } };
      const h = document.createElement("p"); h.className = "hint"; h.textContent = "Nokta eklemek için dokun, silmek için noktaya iki kez dokun."; box.append(k, h);
    } else box.append(k);
    show(); return box;
  }

  /* ---- Seçim ---- */
  function setSel(c, add) { if (add && D.sel && c) { const n = copy(D.sel); g2(n).drawImage(c, 0, 0); c = n; } D.sel = c; edge = null; save(); }
  function selPath(p, add) { const c = mk(D.w, D.h), x = g2(c); x.fill(p); setSel(c, add); }
  function invert() { const c = mk(D.w, D.h), x = g2(c); x.fillRect(0, 0, D.w, D.h); if (D.sel) { x.globalCompositeOperation = "destination-out"; x.drawImage(D.sel, 0, 0); } setSel(c); }
  function flood(im, X, Y, tol) {
    const w = im.width, h = im.height, d = im.data, s = (Y * w + X) * 4, R = d[s], G = d[s + 1], B = d[s + 2], A = d[s + 3], T = tol * tol * 3, m = new Uint8Array(w * h), st = [X, Y];
    const ok = i => { const k = i * 4, a = d[k] - R, b = d[k + 1] - G, c = d[k + 2] - B, e = d[k + 3] - A; return !m[i] && a * a + b * b + c * c + e * e <= T; };
    while (st.length) { const y = st.pop(); let x = st.pop(), i = y * w + x; if (!ok(i)) continue; while (x > 0 && ok(i - 1)) { x--; i--; } let u = false, v = false; for (; x < w && ok(i); x++, i++) { m[i] = 1; if (y > 0) { const z = ok(i - w); if (z && !u) st.push(x, y - 1); u = z; } if (y < h - 1) { const z = ok(i + w); if (z && !v) st.push(x, y + 1); v = z; } } }
    const o = new ImageData(w, h); for (let i = 0; i < m.length; i++) if (m[i]) o.data[i * 4 + 3] = 255; const c = mk(w, h); g2(c).putImageData(o, 0, 0); return c;
  }
  function bounds(c) { const d = g2(c).getImageData(0, 0, c.width, c.height).data, w = c.width; let a = w, b = c.height, e = -1, f = -1; for (let i = 3, k = 0; i < d.length; i += 4, k++) if (d[i] > 8) { const x = k % w, y = k / w | 0; if (x < a) a = x; if (x > e) e = x; if (y < b) b = y; if (y > f) f = y; } return e < 0 ? null : [a, b, e - a + 1, f - b + 1]; }

  /* ---- Fırça darbeleri ---- */
  let st = null;
  const GIZLI = "Bu katman gizli. Önce görünür yap.";
  function begin(x, y) {
    const l = L(), onMask = D.maskOn && l.mask; if (!l.vis) return note(GIZLI); if (onMask && tool !== "brush" && tool !== "erase") return note("Maskede fırça, silgi, boya kovası ve renk geçişi çalışır.");
    if (tool === "clone") { if (!src0) { src0 = { x, y }; note("Kaynak seçildi. Şimdi boya."); draw(); return; } }
    const from = onMask ? l.mask : l.c; st = { l, onMask, from, ink: mk(D.w, D.h), t: tool, last: null, fx: null, dx: 0, dy: 0 };
    if (tool === "clone") { if (!src0.off) { src0.off = [src0.x - x, src0.y - y]; st.yeniOff = true; } st.fx = l.c; st.dx = -src0.off[0]; st.dy = -src0.off[1]; }
    if (tool === "dodge") st.fx = ADJ["Pozlama"].f(l.c, { e: 6, g: 115 }); if (tool === "burn") st.fx = ADJ["Pozlama"].f(l.c, { e: -6, g: 90 });
    if (tool === "soft") st.fx = blurCanvas(l.c, Math.max(2, opt.size / 12)); if (tool === "crisp") st.fx = FIL["Ayrıntılı keskinlik"].f(l.c, { a: 130, r: 2, t: 1 });
    dab(x, y);
  }
  function dab(x, y) {
    if (!st) return; const c = g2(st.ink), r = opt.size / 2, h = lim(opt.hard / 100, 0, .98), a = st.last || [x, y], n = Math.max(1, Math.ceil(Math.hypot(x - a[0], y - a[1]) / Math.max(.7, r * .18)));
    const rgb = st.t === "brush" && !st.onMask ? [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16)).join() : "0,0,0";
    for (let i = st.last ? 1 : 0; i <= n; i++) { const X = a[0] + (x - a[0]) * i / n, Y = a[1] + (y - a[1]) * i / n, g = c.createRadialGradient(X, Y, r * h, X, Y, r); g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(X - r, Y - r, 2 * r, 2 * r); if (!st.last) break; }
    st.last = [x, y]; st.dirty = true; draw();
  }
  function apply() {
    let ink = st.ink; if (st.fx || D.sel) { ink = copy(ink); const x = g2(ink); if (st.fx) { x.globalCompositeOperation = "source-in"; x.drawImage(st.fx, st.dx, st.dy); } if (D.sel) { x.globalCompositeOperation = "destination-in"; x.drawImage(D.sel, 0, 0); } }
    const o = copy(st.from), x = g2(o); x.globalAlpha = opt.alpha / 100; if (st.t === "heal") x.globalAlpha = .5; if (st.t === "erase") x.globalCompositeOperation = "destination-out"; x.drawImage(ink, 0, 0);
    st.dirty = false; if (st.onMask) st.l.mask = o; else st.l.c = o;
  }
  function finish() { if (!st) return; if (st.dirty) apply(); if (st.t === "heal" && !st.onMask) st.l.c = heal(st.from, st.ink); st = null; save(); }
  // Boyanan bölgeyi çevresinden içeri doğru doldurur, dokuyu yakındaki temiz bölgeden alır
  function heal(from, ink) {
    if (D.sel) { ink = copy(ink); const t = g2(ink); t.globalCompositeOperation = "destination-in"; t.drawImage(D.sel, 0, 0); }
    const b = bounds(ink); if (!b) return from; const p = 6, X = Math.max(0, b[0] - p), Y = Math.max(0, b[1] - p), W = Math.min(D.w, b[0] + b[2] + p) - X, H = Math.min(D.h, b[1] + b[3] + p) - Y;
    const o = copy(from), x = g2(o), im = x.getImageData(X, Y, W, H), d = im.data, m = g2(ink).getImageData(X, Y, W, H).data, N = W * H, f = new Float32Array(N * 3), un = new Uint8Array(N), bos = new Uint8Array(N); let todo = [], dolu = 0;
    for (let i = 0; i < N; i++) { bos[i] = d[i * 4 + 3] < 8 ? 1 : 0; dolu += 1 - bos[i]; un[i] = m[i * 4 + 3] > 40 || bos[i] ? 1 : 0; for (let k = 0; k < 3; k++) f[i * 3 + k] = d[i * 4 + k]; if (un[i] && !bos[i]) todo.push(i); }
    if (!todo.length) { if (dolu < N / 20) note("Bu katman burada boş. Fotoğrafın olduğu katmanı seç."); return from; }
    if (todo.length === dolu) return from; const all = Int32Array.from(todo), M = all.length, kom = new Int32Array(M * 4), say = new Uint8Array(M), yer = new Int32Array(N);
    for (let q = 0; q < M; q++) { const i = all[q], a = i % W, c = i / W | 0; let n = q * 4; yer[i] = q; if (a && !bos[i - 1]) kom[n++] = i - 1; if (a < W - 1 && !bos[i + 1]) kom[n++] = i + 1; if (c && !bos[i - W]) kom[n++] = i - W; if (c < H - 1 && !bos[i + W]) kom[n++] = i + W; say[q] = n - q * 4; }
    const sinirda = q => { for (let z = q * 4, e = z + say[q]; z < e; z++) if (!un[kom[z]]) return true; return false; };
    let dalga = []; for (let q = 0; q < M; q++) if (sinirda(q)) dalga.push(q);
    while (dalga.length) { // un: 1 bilinmiyor, 0 biliniyor, 2 sırada
      for (const q of dalga) { let a = 0, b = 0, c = 0, n = 0; for (let z = q * 4, e = z + say[q]; z < e; z++) { const j = kom[z]; if (!un[j]) { n++; a += f[j * 3]; b += f[j * 3 + 1]; c += f[j * 3 + 2]; } } const i = all[q] * 3; f[i] = a / n; f[i + 1] = b / n; f[i + 2] = c / n; un[all[q]] = 2; }
      for (const q of dalga) un[all[q]] = 0; const s = []; for (const q of dalga) for (let z = q * 4, e = z + say[q]; z < e; z++) if (un[kom[z]] === 1) { un[kom[z]] = 2; s.push(yer[kom[z]]); } for (const q of s) un[all[q]] = 1; dalga = s;
    }
    for (let it = lim(Math.round(60 * 9e4 / M), 12, 60); it--;) for (let q = 0; q < M; q++) { /* büyük alanda daha az tur */ const n = say[q]; if (!n) continue; let a = 0, b = 0, c = 0; for (let z = q * 4, e = z + n; z < e; z++) { const j = kom[z] * 3; a += f[j]; b += f[j + 1]; c += f[j + 2]; } const i = all[q] * 3; f[i] = a / n; f[i + 1] = b / n; f[i + 2] = c / n; }
    // doku: komşu aynı boyutlu bölgenin ince ayrıntısı
    let tx = null; for (const [ox, oy] of [[W, 0], [-W, 0], [0, H], [0, -H]]) if (X + ox >= 0 && Y + oy >= 0 && X + ox + W <= D.w && Y + oy + H <= D.h) { const c = mk(W, H); g2(c).drawImage(from, -X - ox, -Y - oy); tx = [g2(c).getImageData(0, 0, W, H).data, g2(blurCanvas(c, 3)).getImageData(0, 0, W, H).data]; break; }
    for (const i of all) { const a = lim(m[i * 4 + 3] / 160, 0, 1); for (let k = 0; k < 3; k++) { const v = f[i * 3 + k] + (tx ? lim(tx[0][i * 4 + k] - tx[1][i * 4 + k], -18, 18) : 0); d[i * 4 + k] = d[i * 4 + k] * (1 - a) + v * a; } d[i * 4 + 3] = Math.max(d[i * 4 + 3], a * 255); }
    x.putImageData(im, X, Y); return o;
  }

  /* ---- Katman işlemleri ---- */
  const add = (c, name) => { D.layers.splice(D.act + 1, 0, layer(c, name)); D.act++; D.maskOn = false; };
  const OPS = {
    new: () => { add(mk(D.w, D.h), "Katman " + (D.layers.length + 1)); save(); },
    dup: () => { const l = L(); D.layers.splice(D.act + 1, 0, { ...l, name: l.name + " kopya" }); D.act++; save(); },
    del: () => { if (D.layers.length < 2) return note("Son katman silinemez."); D.layers.splice(D.act, 1); D.act = Math.max(0, D.act - 1); D.maskOn = false; save(); },
    up: () => { const i = D.act; if (i > D.layers.length - 2) return; [D.layers[i], D.layers[i + 1]] = [D.layers[i + 1], D.layers[i]]; D.act++; save(); },
    down: () => { const i = D.act; if (!i) return; [D.layers[i], D.layers[i - 1]] = [D.layers[i - 1], D.layers[i]]; D.act--; save(); },
    merge: () => { if (!D.act) return note("Altında katman yok."); const a = D.layers[D.act - 1], b = L(); if (!a.vis || !b.vis) return note("Gizli katman birleştirilemez. Önce görünür yap."); const o = mk(D.w, D.h), x = g2(o); x.globalAlpha = a.op; x.drawImage(masked(a), 0, 0); x.globalAlpha = b.op; x.globalCompositeOperation = b.blend; x.drawImage(masked(b), 0, 0); D.layers.splice(D.act - 1, 2, { ...a, c: o, op: 1, blend: D.act > 1 ? a.blend : "source-over", mask: null }); D.act--; D.maskOn = false; save(); },
    flat: () => { D.layers = [layer(flat(), "Arka plan")]; D.act = 0; D.maskOn = false; save(); },
    mask: () => { const l = L(); if (l.mask) { const m = D.maskOn; l.mask = null; D.maskOn = false; maskeBitti(m); } else { if (D.sel) { l.mask = D.sel; D.sel = null; edge = null; } else { l.mask = mk(D.w, D.h); g2(l.mask).fillRect(0, 0, D.w, D.h); } D.maskOn = true; tool = "erase"; } save(); },
    cut: () => { if (!D.sel) return note("Önce bir alan seç."); const k = D.maskOn && L().mask ? "mask" : "c", c = copy(L()[k]), x = g2(c); x.globalCompositeOperation = "destination-out"; x.drawImage(D.sel, 0, 0); L()[k] = c; save(); },
    float: () => { if (!D.sel) return note("Önce bir alan seç."); const c = copy(masked(L())), x = g2(c); x.globalCompositeOperation = "destination-in"; x.drawImage(D.sel, 0, 0); add(c, "Seçimden katman"); save(); },
    all: () => { const c = mk(D.w, D.h); g2(c).fillRect(0, 0, D.w, D.h); setSel(c); }, none: () => { if (D.sel) setSel(null); }, inv: invert,
    feather: () => { if (!D.sel) return note("Önce bir alan seç."); setSel(blurCanvas(D.sel, Math.max(2, Math.max(D.w, D.h) / 250))); },
    crop: () => { const b = D.sel && bounds(D.sel); if (!b) return note("Önce bir alan seç."); remap(b[2], b[3], x => x.translate(-b[0], -b[1])); },
    rot: () => remap(D.h, D.w, x => { x.translate(D.h, 0); x.rotate(Math.PI / 2); }), mir: () => remap(D.w, D.h, x => { x.translate(D.w, 0); x.scale(-1, 1); }),
    trans: () => { const l = L(), b = bounds(l.c); if (!b) return note("Bu katman boş."); const cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2, sel = D.sel, m0 = l.mask; D.sel = null; openDlg("Katmanı dönüştür", { s: [S("s", "Boyut %", 5, 400, 100), S("a", "Döndür", -180, 180, 0), S("x", "Yatay konum", -100, 100, 0), S("y", "Dikey konum", -100, 100, 0)], f: (c0, p) => { const cevir = c => { const o = mk(D.w, D.h), x = g2(o); x.imageSmoothingQuality = "high"; x.translate(cx + p.x / 100 * D.w, cy + p.y / 100 * D.h); x.rotate(p.a * Math.PI / 180); x.scale(p.s / 100, p.s / 100); x.translate(-cx, -cy); x.drawImage(c, 0, 0); return o; }; if (m0) l.mask = cevir(m0); return cevir(c0); } }); const e = dlg.end; dlg.end = ok => { D.sel = sel; edge = null; if (!ok) l.mask = m0; e(ok); }; q(".s-dlg [data-ok]").onclick = () => dlg.end(true); q(".s-dlg [data-x]").onclick = () => dlg.end(false); },
    img: () => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.onchange = async () => { try { const b = await resimAc(i.files[0], 9e6), k = Math.min(1, D.w / b.width, D.h / b.height), c = mk(D.w, D.h), x = g2(c); x.imageSmoothingQuality = "high"; x.drawImage(b, (D.w - b.width * k) / 2, (D.h - b.height * k) / 2, b.width * k, b.height * k); add(c, i.files[0].name.slice(0, 24)); b.close(); save(); } catch (h) { note(h.sade ? h.message : "Bu dosya açılamadı."); } }; i.click(); },
  };
  function remap(w, h, f) { const m = c => { if (!c) return c; const o = mk(w, h), x = g2(o); f(x); x.drawImage(c, 0, 0); return o; }; D.layers.forEach(l => { l.c = m(l.c); l.mask = m(l.mask); }); D.sel = null; edge = null; D.w = w; D.h = h; src0 = null; fit(); save(); }

  /* ---- İşaretçi ---- */
  let drag = null, hover = null; const pts = new Map(); let pinch = null, space = false;
  const doc = e => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left - PX) / Z, (e.clientY - r.top - PY) / Z]; };
  // Tek dokunuşluk araçlar parmak kalkınca çalışır; ikinci parmak gelirse ya da parmak kayarsa çalışmaz
  const dokununca = (x, y, f) => { drag = { up: q => { if (Math.hypot(q.x - x, q.y - y) * Z < 16) f(); } }; };
  function down(e) {
    if (dlg) return; if (e.isTrusted) view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { if (st) { if (st.onMask) st.l.mask = st.from; else st.l.c = st.from; if (st.yeniOff && src0) delete src0.off; st = null; } if (drag?.undo) drag.undo(); drag = null; over = null; pinch = pinchOf(); draw(); return; } if (pts.size > 2) return;
    const [x, y] = doc(e), X = Math.floor(x), Y = Math.floor(y), inside = X >= 0 && Y >= 0 && X < D.w && Y < D.h, addSel = e.shiftKey || opt.addSel;
    if (tool === "hand" || space || e.button === 1) { drag = { move: q => { PX += q.dx; PY += q.dy; draw(); } }; return; }
    if (PAINT.includes(tool)) { if (tool === "clone" && e.altKey) { src0 = { x, y }; draw(); return; } if (tool === "clone" && !src0) return dokununca(x, y, () => begin(x, y)); begin(x, y); return; }
    if (tool === "pick") return dokununca(x, y, () => { if (inside) { const d = g2(flat("#fff")).getImageData(X, Y, 1, 1).data; col = "#" + [...d].slice(0, 3).map(v => v.toString(16).padStart(2, "0")).join(""); ui(); } });
    if (tool === "wand") return dokununca(x, y, () => { if (inside) setSel(flood(g2(flat()).getImageData(0, 0, D.w, D.h), X, Y, opt.tol), addSel); });
    const hedef = D.maskOn && L().mask ? "mask" : "c";
    if (tool === "fill") return dokununca(x, y, () => { if (!inside) return; if (!L().vis) return note(GIZLI); const m = flood(g2(flat()).getImageData(0, 0, D.w, D.h), X, Y, opt.tol), x2 = g2(m); if (D.sel) { x2.globalCompositeOperation = "destination-in"; x2.drawImage(D.sel, 0, 0); } x2.globalCompositeOperation = "source-in"; x2.fillStyle = col; x2.fillRect(0, 0, D.w, D.h); const c = copy(L()[hedef]), z = g2(c); z.globalAlpha = opt.alpha / 100; z.drawImage(m, 0, 0); L()[hedef] = c; save(); });
    if (tool === "text") return dokununca(x, y, () => { const t = opt.text.trim(); if (!t) return note("Önce yazıyı gir."); if (!inside) return note("Yazının yeri için fotoğrafın üstüne dokun."); add(yaz(t, x, y), t.slice(0, 20)); tool = "move"; save(); });
    if (tool === "move") {
      const l = L(), from = l.c, m0 = l.mask, sel = D.sel; let part = null, rest = from; if (sel) { part = copy(from); let z = g2(part); z.globalCompositeOperation = "destination-in"; z.drawImage(sel, 0, 0); rest = copy(from); z = g2(rest); z.globalCompositeOperation = "destination-out"; z.drawImage(sel, 0, 0); }
      if (sel === null && !l.vis) return note(GIZLI); const tam = (k, c) => { const t = l["tam_" + k]; return t && t.son === c ? t : { c, x: 0, y: 0, son: c }; }, tc = tam("c", from), tm = m0 && tam("mask", m0); // dışarı taşan kısım kaybolmaz, geri çekilince görünür
      const kay = (k, t, a, b) => { const o = shift(t.c, t.x + a, t.y + b); l["tam_" + k] = { c: t.c, x: t.x + a, y: t.y + b, son: o }; l[k] = o; };
      const shift = (c, a, b) => { const o = mk(D.w, D.h); g2(o).drawImage(c, a, b); return o; };
      drag = { undo: () => { l.c = from; l.mask = m0; l.tam_c = tc; l.tam_mask = tm; D.sel = sel; edge = null; }, move: q => { const a = Math.round(q.x - x), b = Math.round(q.y - y); if (part) { const o = copy(rest); g2(o).drawImage(part, a, b); l.c = o; D.sel = shift(sel, a, b); edge = null; } else { kay("c", tc, a, b); if (m0) kay("mask", tm, a, b); } draw(); }, up: q => { if (l.c !== from) save(); } }; return;
    }
    const path = (a, b) => { const p = new Path2D(), l = Math.min(x, a), t = Math.min(y, b), w = Math.abs(a - x), h = Math.abs(b - y); if (tool === "oval" || (tool === "shape" && opt.shape === "oval")) p.ellipse(l + w / 2, t + h / 2, w / 2, h / 2, 0, 0, 7); else if (tool === "grad" || (tool === "shape" && opt.shape === "line")) { p.moveTo(x, y); p.lineTo(a, b); } else p.rect(l, t, w, h); return p; };
    if (tool === "lasso") { const p = new Path2D(); p.moveTo(x, y); let n = 0; over = p; drag = { move: q => { p.lineTo(q.x, q.y); n++; draw(); }, up: () => { over = null; if (n > 2) { p.closePath(); selPath(p, addSel); } else OPS.none(); } }; return; }
    drag = { move: q => { over = path(q.x, q.y); draw(); }, up: q => {
      over = null; const small = Math.hypot(q.x - x, q.y - y) * Z < 4; if (small) { if (tool === "rect" || tool === "oval") OPS.none(); draw(); return; } const p = path(q.x, q.y);
      if (tool === "rect" || tool === "oval") return selPath(p, addSel);
      const c = mk(D.w, D.h), z = g2(c);
      if (tool === "shape") { z.lineWidth = Math.max(1, opt.size / 4); z.lineCap = "round"; z.fillStyle = z.strokeStyle = col; if (opt.fillS && opt.shape !== "line") z.fill(p); else z.stroke(p); add(c, "Şekil"); return save(); }
      if (!L().vis) return note(GIZLI); const mas = hedef === "mask", g = z.createLinearGradient(x, y, q.x, q.y); g.addColorStop(0, mas ? "#000000" : col); g.addColorStop(1, mas ? "#00000000" : opt.grad === "bg" ? col2 : col + "00"); z.fillStyle = g; z.fillRect(0, 0, D.w, D.h);
      if (mas) { L().mask = within(L().mask, c); return save(); } if (D.sel) { z.globalCompositeOperation = "destination-in"; z.drawImage(D.sel, 0, 0); } const o = copy(L().c), y2 = g2(o); y2.globalAlpha = opt.alpha / 100; y2.drawImage(c, 0, 0); L().c = o; save();
    } };
  }
  // Uzun yazı satırlara bölünür, sığmazsa küçülür; kenara dokununca da bütünü fotoğrafın içinde kalır
  function yaz(t, x, y) {
    const c = mk(D.w, D.h), z = g2(c), en = D.w * .94; let p = opt.tsize, l, w, ust, alt; z.textBaseline = "middle"; z.textAlign = "center";
    for (; ; p *= .92) { z.font = `700 ${p}px Bahnschrift,"Segoe UI",system-ui,sans-serif`; l = [""]; for (const k of t.split(/\s+/)) { const n = l.at(-1) ? l.at(-1) + " " + k : k; if (l.at(-1) && z.measureText(n).width > en) l.push(k); else l[l.length - 1] = n; } w = Math.max(...l.map(s => z.measureText(s).width));
      /* harfler satırdan taşabilir, ne kadar taştığı telefonun yazı tipine göre değişir */ const b = (l.length - 1) * p * .59, k = p * .59; ust = b + Math.max(k, z.measureText(l[0]).actualBoundingBoxAscent + 2); alt = b + Math.max(k, z.measureText(l.at(-1)).actualBoundingBoxDescent + 2); if (p < 7 || (w <= en && l.length * p * 1.18 <= D.h * .96 && ust + alt <= D.h)) break; }
    const s = p * 1.18, h = l.length * s; x = lim(x, Math.min(w / 2 + D.w * .02, D.w / 2), Math.max(D.w - w / 2 - D.w * .02, D.w / 2)); y = lim(y, ust, Math.max(D.h - alt, ust));
    z.direction = /^[^A-Za-z\u00c0-\u024f]*[\u0590-\u08ff]/.test(t) ? "rtl" : "ltr"; z.fillStyle = col; l.forEach((q, i) => z.fillText(q, x, y - h / 2 + s * (i + .5))); return c;
  }
  const pinchOf = () => { const [a, b] = [...pts.values()], r = view.getBoundingClientRect(); return { x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
  function move(e) {
    const r = view.getBoundingClientRect(); hover = e.pointerType === "touch" ? null : [e.clientX - r.left, e.clientY - r.top]; const o = pts.get(e.pointerId);
    if (!o) { if (PAINT.includes(tool)) draw(); return; } const dx = e.clientX - o[0], dy = e.clientY - o[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch) { if (pts.size !== 2) return; const n = pinchOf(); PX += n.x - pinch.x; PY += n.y - pinch.y; if (pinch.d > 5) zoomAt(n.x, n.y, n.d / pinch.d); pinch = n; draw(); return; }
    if (st) { for (const c of e.getCoalescedEvents?.() || []) dab(...doc(c)); dab(...doc(e)); return; }
    if (drag) { const [x, y] = doc(e); drag.move?.({ x, y, dx, dy }); }
  }
  function up(e) { pts.delete(e.pointerId); if (pinch) { if (!pts.size) pinch = null; return; } if (st) finish(); if (drag) { const [x, y] = doc(e), d = drag; drag = null; if (e.type === "pointercancel") { over = null; d.undo?.(); draw(); } else d.up?.({ x, y }); } }

  /* ---- Arayüz ---- */
  let nt; function note(t) { const n = q(".s-note"); n.textContent = t; n.hidden = false; clearTimeout(nt); nt = setTimeout(() => n.hidden = true, 3500); }
  const CSS = `.studio{outline:0;position:fixed;inset:0;z-index:10;background:var(--tas);display:grid;grid-template:auto minmax(0,1fr)/128px minmax(0,1fr) 290px;font-size:var(--yazi-govde)}
.studio button{border:0;border-radius:var(--kose-m);background:var(--panel);padding:var(--b8) var(--b12)}@media(hover:hover){.studio button:hover:not(:disabled){background:var(--kuyu)}}.studio button:disabled{opacity:.45;cursor:default}
.studio .btn{background:var(--dolu);padding:var(--b8) var(--b16)}@media(hover:hover){.studio .btn:hover:not(:disabled){background:var(--dolu-koyu)}}.studio .btn.alt{background:none}
.studio button[aria-pressed=true]{background:var(--sun-ince);color:var(--sun-koyu);font-weight:600;box-shadow:inset 0 0 0 1.5px var(--sun)}
.s-top{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:var(--b8);align-items:center;padding:max(var(--b8),env(safe-area-inset-top)) var(--b12) var(--b8);border-bottom:1px solid var(--line)}.s-top .sp{flex:1}
.s-menu{position:relative}.s-menu>button{background:var(--t)}@media(hover:hover){.studio .s-menu>div button:hover:not(:disabled){background:var(--t)}.studio .s-menu>button:hover{background:var(--t2)}}.s-menu>div{position:absolute;top:calc(100% + 6px);left:0;z-index:3;width:230px;max-height:70vh;overflow:auto;background:var(--deep);border:1px solid var(--line);border-radius:var(--kose-m);padding:var(--b8);display:grid;gap:var(--b2)}
.s-menu>div button{background:none;text-align:left}.s-menu>div[hidden]{display:none}
.s-tools{overflow:auto;scrollbar-width:none;padding:var(--b8);display:grid;grid-template-columns:minmax(0,1fr);gap:var(--b4);align-content:start}.studio .ctl b{font-weight:400}.s-tools button{min-width:var(--dokun);padding:var(--b8) var(--b8);font-size:var(--yazi-kucuk);text-align:left}
.s-view{position:relative;overflow:hidden;min-width:0;min-height:0}.s-view>canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
.s-note{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);background:var(--ortu);color:var(--text);box-shadow:var(--golge);padding:var(--b8) var(--b12);border-radius:var(--kose-s);width:max-content;max-width:calc(100% - 24px);font-size:var(--yazi-kucuk);pointer-events:none}
.s-side{overflow:auto;padding:var(--b12);border-left:1px solid var(--line)}.s-side .ctl{margin-bottom:var(--b12)}.s-side .hint{color:var(--soft);margin:0 0 var(--b12);font-size:var(--yazi-kucuk)}
.s-side h3,.s-dlg h3{margin:0 0 var(--b12);font:600 var(--yazi-baslik) var(--display)}.s-side select,.s-side input[type=text]{width:100%;padding:var(--b8);border-radius:var(--kose-s);border:1px solid var(--line);background:var(--deep);color:var(--text);font-size:var(--yazi-govde);margin-top:var(--b4)}
.s-cols{display:flex;gap:var(--b12);align-items:center;margin-bottom:var(--b12)}.s-cols input{width:44px;height:36px;padding:0;border:1px solid var(--line);border-radius:var(--kose-s);background:none}
.s-seg{display:flex;flex-wrap:wrap;gap:var(--b4);margin-bottom:var(--b12)}.s-seg button{flex:1;font-size:var(--yazi-kucuk)}
.s-lay{display:grid;gap:var(--b4);margin:var(--b12) 0}.s-lay>div{display:flex;gap:var(--b8);align-items:center;background:var(--deep);border-radius:var(--kose-s);padding:var(--b4)}.s-lay>div.on{box-shadow:inset 0 0 0 2px var(--sun)}.s-lay canvas{width:44px;height:36px;object-fit:contain;background:#c9d1cf;border-radius:var(--kose-xs);flex:none}
.s-lay .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:none;text-align:left;padding:var(--b8) var(--b2)}.s-lay .ey{font-size:var(--yazi-kucuk);padding:var(--b8) var(--b8)}
.s-dlg{position:absolute;right:12px;top:12px;width:min(300px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;background:var(--deep);border:1px solid var(--line);border-radius:var(--kose-m);padding:var(--b12);z-index:2}.s-dlg .row{display:flex;gap:var(--b8)}.s-dlg .row button{flex:1}.s-dlg .plot{width:100%;display:block;border-radius:var(--kose-s);margin-bottom:var(--b12)}
@media(max-width:900px) and (min-height:521px){.studio{grid-template:auto minmax(0,1fr) auto minmax(0,34svh)/minmax(0,1fr)}.s-view{grid-row:2}.s-tools{grid-row:3;grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:max-content;border-top:1px solid var(--line)}.s-side{grid-row:4;border-left:0;border-top:1px solid var(--line);padding-bottom:calc(var(--b12) + env(safe-area-inset-bottom))}.s-top{padding-left:var(--b8);padding-right:var(--b8)}.s-top button{padding:var(--b8) var(--b8);font-size:var(--yazi-kucuk)}.s-dlg{position:fixed;left:0;right:0;top:auto;bottom:0;width:auto;height:calc(34svh + 58px);max-height:none;border-radius:20px 20px 0 0;border-width:1px 0 0;padding-bottom:calc(var(--b12) + env(safe-area-inset-bottom));z-index:4}.s-dlg .row{position:sticky;bottom:-1px;background:var(--deep);padding:var(--b8) 0 var(--b2)}.s-dlg .plot{max-width:170px;margin-left:auto;margin-right:auto}}
/* Dar ekran: ilk satır geri al ve bitir, ikinci satır menüler */
@media(max-width:560px){.s-top{gap:var(--b4)}.s-top .s-menu>button,.s-top [data-fit]{padding-left:var(--b4);padding-right:var(--b4)}.s-top::after{content:"";order:2;flex:0 0 100%;height:0}.s-menu,.s-top [data-fit]{order:3;flex:1 1 auto}.s-menu>button{width:100%}}
@media(max-width:345px){.s-top{column-gap:var(--b4)}.s-top .s-menu>button,.s-top [data-fit]{padding-left:var(--b4);padding-right:var(--b4)}}
@media(pointer:coarse){.studio button,.s-side select,.s-side input[type=text],.s-cols input{min-height:var(--dokun)}}
/* Yan çevrilmiş telefon: araçlar solda, fotoğraf ortada, ayarlar sağda */
@media(max-height:520px){.studio{grid-template-columns:128px minmax(0,1fr) min(34vw,290px);padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)}.s-dlg{position:fixed;top:0;bottom:0;right:env(safe-area-inset-right);width:min(34vw,290px);max-height:none;border-radius:0;z-index:4}}`;
  function build() {
    if (!document.getElementById("s-css")) { const s = document.createElement("style"); s.id = "s-css"; s.textContent = CSS; document.head.append(s); }
    root = document.createElement("div"); root.className = "studio"; root.tabIndex = -1; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Stüdyo");
    root.innerHTML = `<div class="s-top"><button data-u>Geri al</button><button data-r>Yinele</button><span class="ms" style="display:contents"></span><button data-fit>Sığdır</button><span class="sp"></span><button class="btn alt" data-close>Vazgeç</button><button class="btn" data-done>Bitti</button></div><div class="s-tools"></div><div class="s-view"><canvas></canvas><div class="s-note" role="status" hidden></div><div class="s-dlg" hidden></div></div><div class="s-side"><div class="op"></div><h3>Katmanlar</h3><div class="lo"></div><div class="s-lay"></div><div class="s-seg lb"></div></div>`;
    document.body.append(root); document.body.style.overflow = "hidden"; document.getElementById("work").inert = true; view = q(".s-view canvas"); vx = view.getContext("2d"); chk = null;
    const MTON = { "Görüntü": "adacayi", "Ayarlamalar": "seftali", "Filtreler": "lavanta", "Seçim": "gok" };
    const menu = (n, list) => { const m = document.createElement("div"); m.className = "s-menu"; m.dataset.ton = MTON[n]; const b = document.createElement("button"), p = document.createElement("div"); b.textContent = n; b.setAttribute("aria-expanded", false); p.hidden = true; b.onclick = () => { const h = p.hidden; shut(); p.hidden = !h; b.setAttribute("aria-expanded", h); if (h) { p.style.left = "0"; const r = p.getBoundingClientRect(); if (r.right > innerWidth - 8) p.style.left = innerWidth - 8 - r.right + "px"; } }; for (const [t, f] of list) { const i = document.createElement("button"); i.textContent = t; i.onclick = () => { shut(); if (!dlg) f(); }; p.append(i); } m.append(b, p); q(".ms").append(m); };
    menu("Görüntü", [["Resim ekle", OPS.img], ["Katmanı dönüştür", OPS.trans], ["Seçime kırp", OPS.crop], ["Sağa döndür", OPS.rot], ["Yatay çevir", OPS.mir], ["Katmanları tek yap", OPS.flat]]);
    menu("Ayarlamalar", Object.keys(ADJ).map(n => [n, () => openDlg(n, ADJ[n])])); menu("Filtreler", Object.keys(FIL).map(n => [n, () => openDlg(n, FIL[n])]));
    menu("Seçim", [["Tümünü seç", OPS.all], ["Seçimi kaldır", OPS.none], ["Tersini seç", OPS.inv], ["Kenarını yumuşat", OPS.feather], ["Yeni katmana kopyala", OPS.float], ["Seçileni sil", OPS.cut]]);
    for (const [id, n, k] of TOOLS) { const b = document.createElement("button"); b.textContent = n; b.dataset.t = id; b.title = `${n} (${k})`; b.onclick = () => setTool(id); q(".s-tools").append(b); }
    for (const [id, n] of [["new", "Yeni"], ["dup", "Çoğalt"], ["del", "Sil"], ["up", "Yukarı"], ["down", "Aşağı"], ["merge", "Alttakiyle birleştir"], ["mask", "Maske ekle"]]) { const b = document.createElement("button"); b.textContent = n; b.dataset.o = id; b.onclick = () => dlg || OPS[id](); q(".lb").append(b); }
    q("[data-u]").onclick = () => go(-1); q("[data-r]").onclick = () => go(1); q("[data-fit]").onclick = fit; q("[data-close]").onclick = () => { if (degisti() && !confirm("Yaptığın değişiklikler silinsin mi?")) return; close(); };
    q("[data-done]").onclick = e => { const dug = e.currentTarget; if (dug.disabled) return; dug.disabled = true; if (dlg) dlg.end(true); const c = flat(), { w, h } = D, clear = g2(c).getImageData(0, 0, D.w, D.h).data; let tr = false; for (let i = 3; i < clear.length; i += 4) if (clear[i] < 250) { tr = true; break; } c.toBlob(b => { if (!root?.contains(dug)) return; if (!b) { dug.disabled = false; return note("Sonuç kaydedilemedi."); } const f = onDone; close(); f(b, tr, w, h, olcek); }, "image/png"); };
    view.onpointerdown = down; view.onpointermove = move; view.onpointerup = view.onpointercancel = up; view.onpointerleave = () => { hover = null; draw(); };
    view.addEventListener("wheel", e => { e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * .0015)); }, { passive: false });
    root.addEventListener("pointerdown", e => { if (!e.target.closest(".s-menu")) shut(); });
    addEventListener("keydown", keys, true); addEventListener("keyup", keyup, true); ro = new ResizeObserver(() => D && fit()); ro.observe(q(".s-view"));
  }
  let ro, onClose; const shut = () => root.querySelectorAll(".s-menu>div").forEach(p => { p.hidden = true; p.previousSibling.setAttribute("aria-expanded", false); });
  function keyup(e) { if (e.key === " ") space = false; }
  function keys(e) {
    e.stopPropagation(); const typing = e.target.matches?.("input[type=text],select"), k = e.key.toLowerCase().replace("ı", "i"); if (typing) return;
    if (e.ctrlKey || e.metaKey) { if (k === "z") { e.preventDefault(); go(e.shiftKey ? 1 : -1); } else if (k === "y") { e.preventDefault(); go(1); } else if (k === "d") { e.preventDefault(); OPS.none(); } else if (k === "a") { e.preventDefault(); OPS.all(); } return; }
    if (e.key === "Escape") { if (dlg) dlg.end(false); else shut(); return; } if (dlg) return;
    if (e.key === " " && !e.target.matches("button")) { e.preventDefault(); space = true; return; }
    if (e.key === "Delete") return OPS.cut(); if (k === "[" || k === "]") { opt.size = lim(Math.round(opt.size * (k === "]" ? 1.2 : .83)), 1, 500); ui(); draw(); return; }
    const t = TOOLS.find(t => t[2].toLowerCase().replace("ı", "i") === k); if (t && !e.altKey) setTool(t[0]);
  }
  function setTool(t) { tool = t; if (t === "clone") src0 = null; ui(); draw(); if (HELP[t] && coarse) note(HELP[t]); }
  const kimlik = e => (e.closest(".op,.lo,.s-lay")?.className || "") + "|" + (e.getAttribute("aria-label") || e.textContent) + "|" + (e.closest(".s-lay>div") ? [...e.closest(".s-lay").children].indexOf(e.closest(".s-lay>div")) + e.className : "");
  function ui() { const e = document.activeElement, k = root?.contains(e) && e.closest(".op,.lo,.s-lay") && kimlik(e); ciz(); if (k && !e.isConnected) [...root.querySelectorAll(".op button,.op input,.lo button,.lo input,.lo select,.s-lay button")].find(q => kimlik(q) === k || (q.className === "ey" && kimlik(q).replace("Göster", "Gizle") === k.replace("Göster", "Gizle")))?.focus({ preventScroll: true }); }
  function ciz() {
    if (!root) return; const l = L(), op = q(".op"); op.inert = q(".lo").inert = !!dlg; q("[data-u]").disabled = !!dlg || !hi; q("[data-r]").disabled = !!dlg || hi >= hist.length - 1;
    root.querySelectorAll("[data-t]").forEach(b => { const on = b.dataset.t === tool; if (on && b.getAttribute("aria-pressed") !== "true") requestAnimationFrame(() => { const k = b.parentElement, q = b.getBoundingClientRect(), p = k.getBoundingClientRect(); if (k.scrollWidth > k.clientWidth) k.scrollLeft += q.left - p.left - (p.width - q.width) / 2; else if (q.top < p.top || q.bottom > p.bottom) k.scrollTop += q.top - p.top - (p.height - q.height) / 2; }); b.setAttribute("aria-pressed", on); }); view.style.cursor = tool === "hand" ? "grab" : tool === "move" ? "move" : "crosshair";
    op.innerHTML = `<h3></h3>`; op.firstChild.textContent = TOOLS.find(t => t[0] === tool)[1]; if (HELP[tool]) { const p = document.createElement("p"); p.className = "hint"; p.textContent = HELP[tool]; op.append(p); }
    const sl = (n, k, a, b) => op.append(slider(S(k, n, a, b, opt[k]), v => { opt[k] = v; draw(); }));
    if (["brush", "fill", "grad", "shape", "text", "pick"].includes(tool)) { const d = document.createElement("div"); d.className = "s-cols"; d.innerHTML = `Renk <input type="color" aria-label="Renk"> <input type="color" aria-label="İkinci renk"><button>Yer değiştir</button>`; const [a, b] = d.querySelectorAll("input"); a.value = col; b.value = col2; a.oninput = () => col = a.value; b.oninput = () => col2 = b.value; d.querySelector("button").onclick = () => { [col, col2] = [col2, col]; ui(); }; op.append(d); }
    if (PAINT.includes(tool)) { sl("Boyut", "size", 1, 500); sl("Sertlik", "hard", 0, 100); } if ([...PAINT, "fill", "grad"].includes(tool) && tool !== "heal") sl(tool === "brush" || tool === "erase" ? "Opaklık" : "Güç", "alpha", 1, 100); if (tool === "wand" || tool === "fill") sl("Tolerans", "tol", 0, 150);
    const seg = (k, list) => { const d = document.createElement("div"); d.className = "s-seg"; for (const [v, n] of list) { const b = document.createElement("button"); b.textContent = n; b.setAttribute("aria-pressed", opt[k] === v); b.onclick = () => { opt[k] = v; ui(); }; d.append(b); } op.append(d); };
    if (["rect", "oval", "lasso", "wand"].includes(tool)) seg("addSel", [[undefined, "Yeni seçim"], [true, "Seçime ekle"]]);
    if (tool === "shape") { seg("shape", [["rect", "Dikdörtgen"], ["oval", "Elips"], ["line", "Çizgi"]]); if (opt.shape !== "line") seg("fillS", [[true, "Dolu"], [false, "Çerçeve"]]); sl("Çizgi kalınlığı", "size", 4, 200); }
    if (tool === "grad") seg("grad", [["bg", "İkinci renge"], ["none", "Saydama"]]);
    if (tool === "text") { const t = document.createElement("label"); t.className = "ctl"; t.innerHTML = `Yazı<input type="text" maxlength="120">`; const i = t.querySelector("input"); i.value = opt.text; i.oninput = () => opt.text = i.value; op.append(t); sl("Boyut", "tsize", 10, 600); }
    const lo = q(".lo"); lo.innerHTML = ""; const bl = document.createElement("label"); bl.className = "ctl"; bl.innerHTML = `Karışım modu<select>${BLEND.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select>`; const sel = bl.querySelector("select"); sel.value = l.blend; sel.onchange = () => { l.blend = sel.value; save(); }; lo.append(bl);
    const os = slider(S("op", "Katman opaklığı", 0, 100, Math.round(l.op * 100)), v => { l.op = v / 100; draw(); }); os.querySelector("input").onchange = () => save(); lo.append(os);
    if (l.mask) { const d = document.createElement("div"); d.className = "s-seg"; for (const [v, n] of [[false, "Görüntüyü boya"], [true, "Maskeyi boya"]]) { const b = document.createElement("button"); b.textContent = n; b.setAttribute("aria-pressed", !!D.maskOn === v); b.onclick = () => { D.maskOn = v; ui(); draw(); }; d.append(b); } lo.append(d); if (D.maskOn) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "Silgi gizler, fırça ve boya kovası geri getirir, renk geçişi yumuşakça gizler. Gizlenen yerler kırmızı görünür."; lo.append(p); } }
    const box = q(".s-lay"); box.replaceChildren(); [...D.layers].map((y, i) => [y, i]).reverse().forEach(([y, i]) => { const d = document.createElement("div"); d.className = i === D.act ? "on" : ""; const e = document.createElement("button"); e.className = "ey"; e.textContent = y.vis ? "Gizle" : "Göster"; e.onclick = () => { if (dlg) return; y.vis = !y.vis; save(); }; const t = mk(88, 72), k = Math.min(88 / D.w, 72 / D.h); g2(t).drawImage(y.c, (88 - D.w * k) / 2, (72 - D.h * k) / 2, D.w * k, D.h * k); const n = document.createElement("button"); n.className = "nm"; n.textContent = y.name; n.onclick = () => { if (dlg) return; D.act = i; D.maskOn = false; ui(); draw(); }; d.append(t, n, e); box.append(d); });
    q("[data-o=mask]").textContent = l.mask ? "Maskeyi kaldır" : "Maske ekle"; q("[data-o=del]").disabled = D.layers.length < 2; q("[data-o=up]").disabled = D.act > D.layers.length - 2; q("[data-o=down]").disabled = q("[data-o=merge]").disabled = !D.act;
  }
  function close() { removeEventListener("keydown", keys, true); removeEventListener("keyup", keyup, true); ro.disconnect(); clearTimeout(nt); root.remove(); document.body.style.overflow = ""; document.getElementById("work").inert = false; const ac = ["studyoAc", "studio"].map(i => document.getElementById(i)).find(b => b.offsetParent); ac?.focus({ preventScroll: true }); root = D = hist = dlg = src0 = edge = over = st = drag = pinch = null; pts.clear(); onClose?.(); }
  let olcek = 1; // açılırken küçültme oranı; baskı ölçüsü buna göre düzeltilir. Kırpma, döndürme oranı değiştirmez.
  async function open(blob, done, bitti) {
    if (root) return; const b = await createImageBitmap(blob); if (root) return b.close(); // çift dokunuş
    const k = Math.min(1, Math.sqrt((coarse ? 4e6 : 9e6) / (b.width * b.height))), w = Math.max(1, Math.round(b.width * k)), h = Math.max(1, Math.round(b.height * k)), c = mk(w, h), x = g2(c); olcek = w / b.width; x.imageSmoothingQuality = "high"; x.drawImage(b, 0, 0, w, h); b.close();
    D = { w, h, act: 0, sel: null, layers: [layer(c, "Arka plan")] }; hist = [ilk = snapshot()]; hi = 0; onDone = done; onClose = bitti; tool = "brush"; opt.size = Math.max(6, Math.round(Math.max(w, h) / 30)); opt.tsize = Math.min(600, Math.max(10, Math.round(Math.min(w, h) / 10)));
    build(); ui(); fit(); root.focus({ preventScroll: true }); if (k < 1) note(`Fotoğraf düzenleme için ${w}×${h} boyutuna küçültüldü.`);
  }
  // Kapanırsa kaybolmasın diye dışarısı işin değişip değişmediğini ve son hâlini sorar
  return { open, get degisti() { return !!root && degisti(); }, get an() { return hist?.[hi]; }, get olcek() { return olcek; }, yedek: () => flat(), _t: { get D() { return D; }, OPS, ADJ, FIL, get hist() { return hist; }, setTool, opt, openDlg, get dlg() { return dlg; }, view: () => ({ Z, PX, PY, el: view }), setCol: c => col = c } };
})();
