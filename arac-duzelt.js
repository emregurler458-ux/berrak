// Tek dokunuşla düzeltme: fotoğrafı ölçer, ayarları seçer. Fotoğrafa kendisi dokunmaz, yalnızca ayar önerir.
const Duzelt = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lum = (d, i) => (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) / 255;
  const small = (src, n) => { const k = Math.min(1, n / Math.max(src.width, src.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
    const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.fillStyle = "#808080"; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); return c; };
  const data = c => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;

  // Işık dağılımı, renk canlılığı ve gri olması gereken yerlerdeki renk sapması
  function tone(c) {
    const d = data(c), n = d.length / 4, H = new Uint32Array(256); let sat = 0, live = 0, r = 0, b = 0, gray = 0;
    for (let i = 0; i < d.length; i += 4) { const L = lum(d, i); H[Math.min(255, L * 255 | 0)]++;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      if (mx > 40 && mn < 245) { const s = (mx - mn) / mx; sat += s; live++; if (s < .5 && L > .15 && L < .95) { const w = 1 - s; r += d[i] * w; b += d[i + 2] * w; gray++; } } }
    const at = q => { let s = 0; for (let i = 0; i < 256; i++) if ((s += H[i]) >= n * q) return i / 255; return 1; }, over = v => { let s = 0; for (let i = Math.round(v * 255); i < 256; i++) s += H[i]; return s / n; };
    const top = at(.93); let hr = 0, hb = 0, hn = 0; for (let i = 0; i < d.length; i += 4) if (lum(d, i) >= top - .01 && Math.min(d[i], d[i + 2]) < 250 && Math.max(d[i], d[i + 2]) > 60) { hr += d[i]; hb += d[i + 2]; hn++; }
    const g1 = gray > n * .1 ? Math.log((r + 1) / (b + 1)) : 0, g2 = hn > n * .015 ? Math.log((hr + 1) / (hb + 1)) : 0;
    return { p2: at(.02), p5: at(.05), p25: at(.25), mid: at(.5), p95: at(.95), p98: at(.98), blown: over(.98), sat: live > n * .02 ? sat / live : 0, cast: g1 * g2 > 0 ? Math.sign(g1) * Math.min(Math.abs(g1), Math.abs(g2)) : 0 };
  }
  // Bulanıklık: net fotoğraf yeniden bulandırılınca çok ayrıntı yitirir, zaten bulanık olan yitirmez (0 net, 1 bulanık)
  function blur(src) {
    const w = Math.min(640, src.width), h = Math.min(640, src.height); if (w < 16 || h < 16) return 0;
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(src, (w - src.width) / 2, (h - src.height) / 2);
    const d = data(c), L = new Float32Array(w * h), B = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = lum(d, i * 4);
    for (let y = 1; y < h - 1; y++) for (let i = y * w + 1, e = i + w - 2; i < e; i++) B[i] = (L[i] * 2 + L[i - 1] + L[i + 1] + L[i - w] + L[i + w]) / 6;
    // Yalnız en belirgin çizgilere bakılır; arkası flu ama yüzü net portre bulanık sayılmasın
    const D = (Q, i) => Math.abs(Q[i + 1] - Q[i]) + Math.abs(Q[i + w] - Q[i]), G = new Uint32Array(512); let n = 0;
    const each = f => { for (let y = 2; y < h - 2; y++) for (let i = y * w + 2, e = i + w - 5; i < e; i++) f(i, D(L, i)); };
    each((i, g) => { if (g >= .035) { G[Math.min(511, g * 256 | 0)]++; n++; } }); if (n < w * h * .004) return 0;
    let cut = 511, s = 0; while (cut > 0 && (s += G[cut]) < n * .08) cut--;
    let a = 0, b = 0; each((i, g) => { if (g >= cut / 256) { a += g; b += D(B, i); } });
    return a ? clamp((b / a - .8) / .14, 0, 1) : 0;
  }
  function measure(src, noise) { const ham = small(src, 256); return { ...tone(ham), noise, blur: blur(src), ham }; }
  // Sonuç, fotoğrafın aslına göre ne kadar taştı: beyaz, yanan yerlerin payı; tek, tek rengi düzleşen yerlerin payı; ten, ten rengi olan yerlerde doygunluğun kaç kat arttığı
  function asma(ham, c) {
    const a = data(ham), b = data(c), w = c.width, h = c.height; let t = 0, u = 0, n = 0, s0 = 0, s1 = 0;
    const doy = (d, i) => { const x = Math.max(d[i], d[i + 1], d[i + 2]); return x ? (x - Math.min(d[i], d[i + 1], d[i + 2])) / x : 0; }, max = (r, g, l) => Math.max(r, g, l);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = (y * w + x) * 4, i = ((y * ham.height / h | 0) * ham.width + (x * ham.width / w | 0)) * 4, r = a[i], g = a[i + 1], l = a[i + 2];
      if (max(r, g, l) < 246 && max(b[j], b[j + 1], b[j + 2]) > 252) Math.min(b[j], b[j + 1], b[j + 2]) > 247 ? t++ : u++;
      if (r > g && g > l && r > 60 && (r - g) / (r - l) > .3 && (r - g) / (r - l) < .85) { const s = doy(a, i); if (s > .12 && s < .7) { s0 += s; s1 += doy(b, j); n++; } } }
    return { beyaz: t / (w * h), tek: u / (w * h), ten: n > w * h * .02 && s1 / n > .42 ? s1 / s0 : 1 }; // soluk ten renklenebilir, zaten renkli olan abartılmaz
  }

  // draw(set) küçük kopyayı uygulamanın kendi motoruyla çizer. Işık, tahminle değil gerçek sonuca bakılarak ayarlanır.
  async function choose(m, draw) {
    const said = [], mono = m.sat < .035, night = m.mid < .13 && m.p98 > .55;
    const set = { sharp: .2 + .5 * m.blur,  noise: 0, color: .35, br: 0, ct: 0, sa: 0, te: 0, vi: 0, lt: 0 };
    set.noise = m.noise > .006 ? clamp((m.noise - .004) * 28, .1, .75) : .08; if (m.noise > .011) said.push("kumlanma azaltıldı");
    if (m.blur > .35) { set.sharp = .2 + .6 * m.blur * (m.noise > .02 ? .5 : 1); said.push("netlik artırıldı"); }
    const range = m.p95 - m.p5; const dim = m.p98 < .62; if (range < .6) { set.color = clamp(.35 + (.6 - range) * 1.5, .35, .85); set.ct = dim ? .3 : clamp((.66 - range) * 1.5, 0, .55); }
    if (!mono) {
      // küçük sapma ortamın sıcaklığıdır, kalsın
      const over = Math.sign(m.cast) * Math.max(0, Math.abs(m.cast) - .1), c = Math.exp(-over * .85), te = clamp((c - 1) / (.18 * (1 + c)), -.9, .9); if (Math.abs(te) > .12) { set.te = te; said.push("renk sapması düzeltildi"); }
      if (m.sat < .3) { set.sa = clamp((.3 - m.sat) * .7, 0, .16); if (set.sa > .06) said.push("soluk renkler canlandırıldı"); } else if (m.sat > .55) set.sa = -.06; }
    const see = async q => tone(await draw(q)); let now = await see(set);
    const find = async (k, a, b, ok) => { for (let n = 0; n < 5; n++) { const v = (a + b) / 2; if (ok(await see({ ...set, [k]: v }))) a = v; else b = v; } return Math.round(a * 100) / 100; };
    if (dim && !night) { // her yeri karanlık: bütününü aç, beyaz olması gereken yer beyaza yaklaşsın
      set.br = await find("br", 0, m.sat > .6 ? .4 : 1, q => q.p98 < .94 && q.mid < Math.max(.46, m.mid / m.p98 * .86)); said.unshift("karanlık fotoğraf aydınlatıldı"); now = await see(set); }
    else if (m.mid < .26 || night) { // karanlık: orta tonu kademeli aç, parlak yerleri patlatma
      const goal = m.mid + (.42 - m.mid) * (night ? .25 : .6);
      if (now.mid < goal - .02) { set.lt = await find("lt", 0, night ? .4 : .75, q => q.mid < goal && q.blown < m.blown + .02); if (set.lt > .06) said.unshift("karanlık yerler açıldı"); now = await see(set); } }
    else if (m.p5 > .3 && m.mid > .5 && m.mid < .85 && range < .62) { set.br = await find("br", 0, -.4, q => q.mid > Math.max(.5, m.mid - .16)); said.unshift("fazla ışık azaltıldı"); now = await see(set); }
    set.noise = Math.max(set.noise, clamp((m.noise * now.mid / Math.max(m.mid, .02) - .004) * 14, .08, .4)); // açılan karanlıkta kumlanma ortaya çıkar
    if (now.blown > m.blown + .04) { set.ct *= .6; set.color *= .8; } // parlak yerlerde ayrıntı kaybolmasın
    const fit = q => { const o = {}; for (const k in q) o[k] = Math.round(clamp(q[k], ["br", "ct", "sa", "te"].includes(k) ? -1 : 0, 1) * 100) / 100; return o; };
    // Beyaz yanmasın, tek renk düzleşmesin, ten turuncuya kaçmasın: taşan sonuç, sınıra gelene dek geri çekilir
    const olculu = async (q, pay, ten, en) => { for (let n = 0; n < 6; n++) { const a = asma(m.ham, await draw(q)), t = a.beyaz > pay, u = a.tek > pay, k = u || a.ten > ten; if (!t && !k) break; const e = JSON.stringify(q);
      q.color = Math.max(en.color, q.color * .85); if (k) q.sa = Math.max(en.sa, q.sa < .03 ? 0 : q.sa * .6); if (t || u) q.ct = Math.max(en.ct, q.ct * .55); if (JSON.stringify(q) === e) break; } };
    await olculu(set, .015, 1.2, { color: 0, sa: Math.min(0, set.sa), ct: 0 }); if (range < .6 && set.ct > .08) said.push("kontrast güçlendirildi");
    const soft = { ...set, sharp: set.sharp * .7, noise: set.noise * .8, color: set.color * .6, br: set.br * .75, ct: set.ct * .6, sa: set.sa * .5, te: set.te * .7, lt: set.lt * .65 };
    const vivid = { ...set, sharp: Math.min(.95, set.sharp + .12), color: Math.min(.9, set.color + .1), ct: set.ct + .14, sa: mono ? 0 : set.sa + .2 - .15 * clamp((m.sat - .25) / .25, 0, 1) }; await olculu(vivid, .025, 1.3, set);
    return { said, sets: [["Doğal", fit(soft)], ["Dengeli", fit(set)], ["Canlı", fit(vivid)]] };
  }
  return { measure, choose, tone, small };
})();
