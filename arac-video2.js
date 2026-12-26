// Last Touch video araçları 2: birleştirme, müzik ekleme, bumerang, tersine oynatma. Her şey cihazda, gerçek zamanlı kaydedilir.
const AracVideo2 = (() => {
  "use strict";
  const STOP = "Durduruldu", SONG_FADE = 1.2, SONG_MAX = 600, MB = 1048576;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d) => v != null && Number.isFinite(+v) ? +v : d;
  const hush = () => {};
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  // iPhone tuval belleğini geç bırakıyor, elle boşalt
  const free = c => { c.width = c.height = 0; };

  /* ---------- Saf hesaplar ---------- */
  // Uzun kenar sınırına sığan çift sayılı boyut. Büyütmez
  function fit(w, h, max) {
    const k = Math.min(1, max / Math.max(w, h)), even = v => Math.max(2, Math.round(v * k / 2) * 2);
    return [even(w), even(h)];
  }
  // Oranı bozmadan ortala (cover: taşır, değilse sığdırır)
  function place(w, h, W, H, cover) {
    const k = (cover ? Math.max : Math.min)(W / w, H / h);
    return [(W - w * k) / 2, (H - h * k) / 2, w * k, h * k];
  }
  // Birleştirmede parlaklık ve ses payı: baştan açılır, sona doğru kararır
  function level(t, dur, half, first, last) {
    const known = Number.isFinite(dur), h = known ? Math.min(half, dur / 3) : half;
    if (!(h > 0)) return 1;
    return Math.min(first ? 1 : clamp(t / h, 0, 1), last || !known ? 1 : clamp((dur - t) / h, 0, 1));
  }
  // Tüm iş içindeki pay. Süresi bilinmeyen parça 15 sn sayılır
  function share(durs, i, t) {
    const w = durs.map(d => Number.isFinite(d) ? d : 15), all = w.reduce((a, b) => a + b, 0);
    return all ? clamp((w.slice(0, i).reduce((a, b) => a + b, 0) + Math.min(t, w[i])) / all, 0, 1) : 0;
  }
  // Videonun t anında müziğin neresi çalmalı (kısa müzik seçilen başlangıçtan döner)
  const songAt = (t, start, dur) => start + Math.max(0, t) % (dur - start);
  function songLevel(t, dur, vol) {
    if (!Number.isFinite(dur)) return vol;
    return vol * clamp((dur - t) / Math.min(SONG_FADE, dur / 2), 0, 1);
  }
  // Kare süreleri: her kare sonrakine kadar durur
  const spans = (times, end) => times.map((t, i) => Math.max(0, (i + 1 < times.length ? times[i + 1] : end) - t));
  // İleri 0..n-1, geri n-2..1: uçtaki kareler iki kez görünmez
  function bounce(times, end, loops) {
    const d = spans(times, end), n = d.length, out = [];
    for (let k = 0; k < loops; k++) {
      for (let i = 0; i < n; i++) out.push({ i, d: d[i] });
      for (let i = n - 2; i > 0; i--) out.push({ i, d: d[i] });
    }
    return out;
  }
  const backward = (times, end) => spans(times, end).map((d, i) => ({ i, d })).reverse();
  // Adımların başlangıç anları, sonda toplam süre
  function starts(steps) { const s = [0]; for (const x of steps) s.push(s[s.length - 1] + x.d); return s; }
  function stepAt(s, t) {
    let a = 0, b = s.length - 2;
    while (a < b) { const m = (a + b + 1) >> 1; if (s[m] <= t + 1e-9) a = m; else b = m - 1; }
    return Math.max(0, a);
  }
  // Durdurulabilen saat (ms alır, saniye verir)
  function stopwatch() {
    let sum = 0, since = null;
    return { get on() { return since !== null; }, go(now) { since ??= now; }, hold(now) { if (since !== null) { sum += now - since; since = null; } },
      t: now => (sum + (since === null ? 0 : now - since)) / 1000 };
  }

  /* ---------- İş: durdurma, bekleme, temizlik ---------- */
  function job(alive) {
    const undo = new Set();
    const j = {
      over: false,
      check() { if (j.over || (alive && !alive())) throw new Error(STOP); },
      // Dönen işlev temizliği hemen yapar. Yapılmazsa iş bitince kendiliğinden yapılır
      add(fn) { const f = () => { if (undo.delete(f)) try { fn(); } catch { /* zaten bırakılmış */ } }; undo.add(f); return f; },
      on(el, type, fn) { el.addEventListener(type, fn); return j.add(() => el.removeEventListener(type, fn)); },
      // Sayfa gizliyken süre işlemez
      wait(p, ms, text) {
        return new Promise((ok, no) => {
          let left = ms;
          const id = setInterval(() => {
            try { j.check(); } catch (x) { off(); return no(x); }
            if (!document.hidden && (left -= 100) <= 0) { off(); no(new Error(text)); }
          }, 100);
          const off = j.add(() => clearInterval(id));
          Promise.resolve(p).then(v => { off(); ok(v); }, x => { off(); no(x); });
        });
      },
      end() { j.over = true; [...undo].reverse().forEach(f => f()); }
    };
    return j;
  }
  async function work(alive, fn) { const j = job(alive); try { return await fn(j); } finally { j.end(); } }

  function teller(say, label) {
    let last = -1;
    return p => { const q = clamp(Math.floor(p * 100 + 1e-6), 0, 100); if (q > last) { last = q; say?.(`${label}: %${q}`); } };
  }

  /* ---------- Video öğesi ---------- */
  function screen(j, muted) {
    const v = document.createElement("video"); let off = hush;
    v.muted = muted; v.playsInline = true; v.preload = "auto";
    const s = { v,
      // iPhone'da load() dokunuş anında çağrılırsa öğe sonradan da sesli oynatılabilir
      put(file) { off(); let url; try { url = URL.createObjectURL(file); } catch { throw new Error("Video okunamadı. Yeniden seçip dene."); } off = j.add(() => URL.revokeObjectURL(url)); v.src = url; v.load(); },
      drop: j.add(() => { v.pause(); v.removeAttribute("src"); v.load(); off(); }) };
    return s;
  }
  function until(j, v, types, test) {
    return new Promise((ok, no) => {
      const offs = [], end = (f, x) => { offs.forEach(o => o()); f(x); };
      const see = () => { if (test()) end(ok); };
      for (const t of types) offs.push(j.on(v, t, see));
      offs.push(j.on(v, "error", () => end(no, new Error("okunamadı"))));
      if (v.error) end(no, new Error("okunamadı")); else see();
    });
  }
  async function ready(j, v, name) {
    // Bazı iPhone'lar oynatılmadan kare yüklemiyor: gecikirse sessizce dürt
    let nudged = false; const quiet = v.muted;
    const id = setTimeout(() => { if (v.readyState < 2 && !v.error) { nudged = true; v.muted = true; v.play()?.catch?.(hush); } }, 1500), off = j.add(() => clearTimeout(id));
    try { await j.wait(until(j, v, ["loadeddata", "canplay", "playing"], () => v.readyState >= 2), 20000, "geç kaldı"); }
    catch (x) { if (x.message === STOP) throw x; throw new Error(`${name} açılamadı. MP4 (H.264) olarak dene.`); }
    finally { off(); if (nudged) { v.pause(); v.muted = quiet; } }
    if (nudged) await seek(j, v, 0);
    if (!v.videoWidth || !v.videoHeight) throw new Error(`${name} içinde görüntü yok. Başka bir dosya seç.`);
  }
  async function seek(j, v, t) {
    if (Math.abs(v.currentTime - t) < .001 && !v.seeking) return;
    v.currentTime = t;
    try { await j.wait(until(j, v, ["seeked"], () => !v.seeking), 8000, "geç kaldı"); }
    catch (x) { if (x.message === STOP) throw x; throw new Error("Videonun o yerine gidilemedi. Başka bir yer seç."); }
  }
  // Tarayıcıda kaydedilen videolarda süre sonsuz görünür. Sona atlatınca gerçek süre çıkar
  async function length(j, v) {
    const known = () => Number.isFinite(v.duration) && v.duration > 0;
    if (known()) return v.duration;
    try { v.currentTime = 1e7; await j.wait(until(j, v, ["durationchange", "seeked", "ended"], known), 5000, "geç kaldı"); }
    catch (x) { if (x.message === STOP) throw x; }
    const d = known() ? v.duration : Infinity;
    await seek(j, v, 0);
    return d;
  }
  // Her yeni karede cb(kare anı). Desteklenmiyorsa false
  function frames(j, v, cb) {
    if (!v.requestVideoFrameCallback) return false;
    let id; const see = (_, m) => { if (j.over) return; id = v.requestVideoFrameCallback(see); cb(m.mediaTime); };
    id = v.requestVideoFrameCallback(see);
    return j.add(() => v.cancelVideoFrameCallback?.(id));
  }
  // Durmuşsa yeniden oynatır. Sık sık denemez
  function player() {
    let last = -1e9;
    const p = { blocked: false, go(v, now) {
      if (!v.paused || v.ended || now - last < 300) return; last = now;
      v.play()?.then?.(() => { p.blocked = false; }, x => { if (x?.name === "NotAllowedError") p.blocked = true; });
    }, now() { last = -1e9; } };
    return p;
  }

  /* ---------- Döngü ve kayıt ---------- */
  // step(şimdi) true dönene dek yürür. rAF kısılsa bile zamanlayıcı götürür
  function loop(j, broken, step) {
    return new Promise((ok, no) => {
      let timer, raf, wake, done = false;
      const clear = () => { clearTimeout(timer); cancelAnimationFrame(raf); };
      const fin = (f, x) => { if (done) return; done = true; off(); f(x); };
      const run = () => {
        if (done) return; clear();
        try { j.check(); if (step(performance.now())) return fin(ok); } catch (x) { return fin(no, x); }
        timer = setTimeout(run, 34); raf = requestAnimationFrame(run);
      };
      const awake = () => { if (!wake || wake.released) navigator.wakeLock?.request("screen").then(l => { if (done) l.release()?.catch?.(hush); else wake = l; }).catch(hush); };
      const see = () => { if (!document.hidden) awake(); run(); };
      const off = j.add(() => { done = true; clear(); document.removeEventListener("visibilitychange", see); wake?.release()?.catch?.(hush); });
      document.addEventListener("visibilitychange", see);
      broken?.catch(x => fin(no, x));
      awake(); run();
    });
  }

  function tape(j, cv, sound) {
    const none = "Tarayıcın video kaydını desteklemiyor.";
    if (typeof MediaRecorder === "undefined" || !cv.captureStream) throw new Error(none);
    const pic = cv.captureStream(30), stream = new MediaStream([...pic.getVideoTracks(), ...sound]);
    j.add(() => [...pic.getTracks(), ...sound].forEach(t => t.stop()));
    const list = sound.length
      ? ["video/mp4;codecs=avc1.640033,mp4a.40.2", "video/mp4;codecs=avc1.640033,opus", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      : ["video/mp4;codecs=avc1.640033", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    let rec, type;
    for (const mimeType of list) if (MediaRecorder.isTypeSupported(mimeType)) {
      try { rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.round(clamp(cv.width * cv.height * 30 * .12, 2e6, 10e6)), audioBitsPerSecond: 128000 }); type = mimeType.split(";")[0]; break; } catch { /* sıradakini dene */ }
    }
    if (!rec) throw new Error(none);
    const parts = [], clock = stopwatch(); let closing = false, bad, ended;
    const broken = new Promise((_, no) => { bad = no; }), stopped = new Promise(ok => { ended = ok; }); broken.catch(hush);
    rec.ondataavailable = x => { if (x.data?.size) parts.push(x.data); };
    rec.onerror = () => bad(new Error("Video kaydedilemedi. Belleği boşaltıp yeniden dene."));
    rec.onstop = () => { if (!closing) bad(new Error("Kayıt yarıda kesildi. Yeniden dene.")); ended(); };
    j.add(() => { rec.ondataavailable = rec.onerror = rec.onstop = null; parts.length = 0; if (rec.state !== "inactive") rec.stop(); });
    return { broken, t: now => clock.t(now),
      start() { rec.start(1000); clock.go(performance.now()); },
      // Saat ile kayıt birlikte durur, birlikte yürür
      run(on, now) {
        if (on === clock.on || rec.state === "inactive") return;
        if (on) { if (rec.state === "paused") rec.resume(); clock.go(now); } else { clock.hold(now); if (rec.state === "recording") rec.pause(); }
      },
      async finish(W, H) {
        const dur = clock.t(performance.now()); closing = true;
        if (rec.state !== "inactive") rec.stop();
        await j.wait(Promise.race([stopped, broken]), 15000, "Video kaydedilemedi. Yeniden dene.");
        j.check();
        const blob = new Blob(parts, { type });
        if (!blob.size) throw new Error("Video kaydedilemedi. Daha küçük boyutla dene.");
        return { blob, ext: type.endsWith("mp4") ? "mp4" : "webm", W, H, dur };
      } };
  }

  /* ---------- Sesli oynatıp kaydetme (birleştirme ve müzik) ---------- */
  // o: {max, fade, vol, tell, song(ac, süre)}
  async function roll(j, files, o) {
    const n = files.length, name = i => n > 1 ? `${i + 1}. video` : "Video";
    // İlk await'e kadar olan her şey dokunuş anında çalışır: ses izni buna bağlı
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) throw new Error("Tarayıcın ses işlemeyi desteklemiyor.");
    const ac = new AC(); j.add(() => { ac.close()?.catch?.(hush); });
    const asked = Promise.resolve(ac.resume()).catch(hush);
    const el = files.slice(0, 2).map(f => { const s = screen(j, false); s.put(f); return s; });
    const dest = ac.createMediaStreamDestination(); j.add(() => dest.stream.getAudioTracks().forEach(t => t.stop()));
    for (const s of el) {
      const node = ac.createMediaElementSource(s.v); s.gain = ac.createGain(); s.gain.gain.value = s.set = 0;
      node.connect(s.gain); s.gain.connect(dest); j.add(() => { node.disconnect(); s.gain.disconnect(); });
    }
    // Sessiz videoda da ses akışı kesilmesin
    const hum = ac.createConstantSource?.(); if (hum) { hum.offset.value = 0; hum.connect(dest); hum.start(); j.add(() => { hum.stop(); hum.disconnect(); }); }
    const turn = (g, v) => { if (v === g.set || (Math.abs(v - g.set) < .004 && v !== 0)) return; g.set = v; g.gain.gain.setTargetAtTime(v, ac.currentTime, .012); };

    // Bozuk dosya kayıt ortasında değil, baştan anlaşılsın
    const durs = []; let W, H;
    for (let i = 0; i < n; i++) {
      const s = el[Math.min(i, 1)]; if (i > 1) s.put(files[i]);
      await ready(j, s.v, name(i)); durs.push(await length(j, s.v));
      if (!i) [W, H] = o.boy || fit(s.v.videoWidth, s.v.videoHeight, o.max);
    }
    if (n > 2) { el[1].put(files[1]); await ready(j, el[1].v, name(1)); }

    // Bazı iPhone sürümlerinde resume() hiç dönmeyebiliyor
    let late; await j.wait(Promise.race([asked, new Promise(r => { late = setTimeout(r, 2000); j.add(() => clearTimeout(late)); })]), 6000, "Ses açılamadı. Yeniden dene."); clearTimeout(late);
    const noSound = "Ses açılamadı. Ekrana dokunup yeniden dene.";
    if (ac.state !== "running") throw new Error(noSound);
    let song = null; if (o.song) { const made = await o.song(ac, durs[0]); song = { node: null, gain: ac.createGain(), set: 0, ...made }; song.gain.gain.value = 0; song.gain.connect(dest); j.add(() => song.gain.disconnect()); }
    const sing = (on, t) => {
      if (!song || on === !!song.node) return;
      if (on) {
        const b = ac.createBufferSource(); b.buffer = song.buffer; b.loop = true; b.loopStart = song.start; b.loopEnd = song.buffer.duration;
        b.connect(song.gain); b.start(0, songAt(t, song.start, song.buffer.duration)); song.node = b;
      } else { try { song.node.stop(); } catch { /* zaten durmuş */ } song.node.disconnect(); song.node = null; }
    };
    j.add(() => sing(false, 0));

    const cv = canvas(W, H), x = cv.getContext("2d", { alpha: false }); j.add(() => free(cv));
    const bk = 64 / Math.max(W, H), bg = canvas(Math.max(2, Math.round(W * bk)), Math.max(2, Math.round(H * bk))), bx = bg.getContext("2d", { alpha: false }); j.add(() => free(bg));
    x.imageSmoothingEnabled = bx.imageSmoothingEnabled = true;
    let tint = 0;
    const paint = (v, k) => {
      const w = v.videoWidth, h = v.videoHeight; if (!w || !h || v.readyState < 2) return;
      if (Math.abs(w / h / (W / H) - 1) < .015) x.drawImage(v, 0, 0, W, H);
      else if (o.kirp) x.drawImage(v, ...place(w, h, W, H, true));
      else {
        // Zemin: kare minicik çizilir, büyütülünce kendiliğinden bulanır. Üç karede bir yumuşakça yenilenir
        if (tint % 3 === 0) { bx.globalAlpha = tint ? .35 : 1; bx.drawImage(v, ...place(w, h, bg.width, bg.height, true)); }
        tint++;
        x.drawImage(bg, 0, 0, W, H); x.fillStyle = "rgba(0,0,0,.5)"; x.fillRect(0, 0, W, H);
        x.drawImage(v, ...place(w, h, W, H, false));
      }
      if (k < 1) { x.fillStyle = `rgba(0,0,0,${(1 - k).toFixed(3)})`; x.fillRect(0, 0, W, H); }
    };

    let i = 0, v = el[0].v, fresh = true, rvfc = false, next = null, broke = null;
    for (const s of el) rvfc = !!frames(j, s.v, () => { if (s.v === v) fresh = true; });
    const preload = () => {
      const k = i + 1, s = el[k % 2], me = next = { ok: false };
      if (k > 1) s.put(files[k]);
      ready(j, s.v, name(k)).then(() => { me.ok = true; }, e => { broke ??= e; });
    };
    paint(v, 1);
    const rec = tape(j, cv, dest.stream.getAudioTracks()), play = player();
    let seen = -1, moved = 0, drawn = -1e9, woke = -1e9, dark = true;
    rec.start(); moved = performance.now();
    await loop(j, rec.broken, now => {
      if (broke) throw broke;
      const t = v.currentTime, last = i === n - 1;
      if (t !== seen) { seen = t; moved = now; if (!rvfc) fresh = true; }
      const live = !document.hidden && ac.state === "running";
      if (!live) {
        // Ses kesilince görüntü de beklesin, yoksa arada kalan kısım kaybolur
        if (!v.paused && !v.ended) v.pause();
        rec.run(false, now); sing(false, t);
        if (document.hidden) { moved = now; dark = true; return false; }
        if (dark) { dark = false; moved = now; }
        if (now - woke > 500) { woke = now; ac.resume()?.catch?.(hush); }
        if (now - moved > 10000) throw new Error(noSound);
        return false;
      }
      if (dark) { dark = false; moved = now; play.now(); }
      const end = v.ended || (Number.isFinite(durs[i]) && durs[i] - t < .25 && now - moved > 500), flow = now - moved < 250;
      if (end && last) { sing(false, t); return true; }
      rec.run(flow, now); sing(flow, t);
      if (!end) {
        play.go(v, now);
        if (now - moved > (play.blocked ? 3000 : 10000)) throw new Error(play.blocked ? "Tarayıcı oynatmaya izin vermedi. Düğmeye yeniden dokun." : `${name(i)} takıldı. Daha küçük bir video dene.`);
      }
      if (!last && !next && (end || t > Math.min(.7, durs[i] / 3))) preload();
      if (end && next.ok) {
        // Yer değiştir: karanlıkta yeni parça başlar
        const old = el[i % 2]; old.v.pause(); turn(old, 0);
        i++; v = el[i % 2].v; next = null; seen = v.currentTime; moved = now; fresh = true; drawn = -1e9; tint = 0; play.now(); play.go(v, now);
        if (i === n - 1) old.drop();
        paint(v, o.fade > 0 ? 0 : 1); return false;
      }
      const k = level(t, durs[i], o.fade / 2, !i, last), a = level(t, durs[i], Math.max(.04, o.fade / 2), !i, last);
      turn(el[i % 2], (end ? 0 : a) * o.vol);
      if (song) turn(song, songLevel(t, durs[0], song.vol));
      if (now - drawn >= 28 && (fresh || now - drawn > 200)) { paint(v, end && o.fade > 0 ? 0 : k); drawn = now; fresh = false; }
      o.tell(share(durs, i, t) * .99);
      return false;
    });
    el.forEach(s => s.v.pause());
    const out = await rec.finish(W, H); o.tell(1);
    return out;
  }

  const side = (opt, most) => clamp(num(opt?.max, most), 64, 4096);

  function merge(files, opt, say, alive) {
    return work(alive, async j => {
      files = Array.from(files || []);
      if (files.length < 2) throw new Error("Birleştirmek için en az 2 video seç.");
      if (files.length > 10) throw new Error("En fazla 10 video birleştirebilirsin.");
      j.check();
      return roll(j, files, { max: side(opt, 1280), fade: clamp(num(opt?.fade, .4), 0, 2), vol: 1, tell: teller(say, "Videolar birleştiriliyor") });
    });
  }

  /* ---------- Müzik ---------- */
  // opt.start: müziğin kaçıncı saniyesinden başlansın
  function music(video, audio, opt, say, alive) {
    return work(alive, async j => {
      if (!video) throw new Error("Önce bir video seç.");
      if (!audio) throw new Error("Önce bir müzik dosyası seç.");
      if (audio.size > 150 * MB) throw new Error("Müzik dosyası çok büyük. En fazla 150 MB olmalı.");
      j.check();
      const start = Math.max(0, num(opt?.start, 0)), vol = clamp(num(opt?.vol, .8), 0, 2);
      const song = async (ac, dur) => {
        // Uzun müzik açılınca telefon belleğini doldurur: önce süresine bak
        let long = 0; const a = document.createElement("audio"), url = URL.createObjectURL(audio);
        const off = j.add(() => { a.removeAttribute("src"); a.load(); URL.revokeObjectURL(url); });
        a.preload = "metadata"; a.muted = true; a.src = url; a.load();
        try { await j.wait(until(j, a, ["loadedmetadata", "durationchange"], () => a.readyState >= 1), 4000, "geç kaldı"); long = a.duration; }
        catch (x) { if (x.message === STOP) throw x; } finally { off(); }
        if (Number.isFinite(long) && long > 0 ? long > SONG_MAX : audio.size > 15 * MB) throw new Error("Bu müzik çok uzun. En fazla 10 dakikalık bir parça seç.");
        let raw, buffer;
        try { raw = await j.wait(audio.arrayBuffer(), 30000, "geç kaldı"); } catch (x) { if (x.message === STOP) throw x; throw new Error("Müzik okunamadı. Yeniden seçip dene."); }
        try { buffer = await j.wait(ac.decodeAudioData(raw), 60000, "geç kaldı"); } catch (x) { if (x.message === STOP) throw x; }
        raw = null;
        if (!buffer?.length) throw new Error("Bu müzik dosyası açılamadı. MP3, M4A ya da WAV dene.");
        if (start >= buffer.duration - .05) throw new Error("Seçtiğin başlangıç müziğin süresini aşıyor. Daha önden başlat.");
        // Müzik videodan çok uzunsa yalnızca gereken kısmı tut
        const need = dur + 2;
        if (buffer.duration - start > need && buffer.duration > need * 1.3) {
          const r = buffer.sampleRate, from = Math.floor(start * r), len = Math.ceil(need * r), small = ac.createBuffer(buffer.numberOfChannels, len, r);
          for (let c = 0; c < buffer.numberOfChannels; c++) small.copyToChannel(buffer.getChannelData(c).subarray(from, from + len), c);
          return { buffer: small, start: 0, vol };
        }
        return { buffer, start, vol };
      };
      return roll(j, [video], { max: side(opt, 1280), fade: 0, vol: clamp(num(opt?.orig, .3), 0, 2), tell: teller(say, "Müzik ekleniyor"), song });
    });
  }

  /* ---------- Başka orana getirme ---------- */
  function reshape(file, opt, say, alive) {
    return work(alive, async j => {
      if (!file) throw new Error("Önce bir video seç.");
      j.check();
      return roll(j, [file], { max: 1280, boy: [opt.W, opt.H], kirp: !!opt.kirp, fade: 0, vol: 1, tell: teller(say, "Video hazırlanıyor") });
    });
  }

  /* ---------- Öncesi ve sonrası ---------- */
  // Çizginin yeri: 1 hep öncesi, 0 hep sonrası. [an, yer]
  const YOL = [[0, 1], [1, 1], [3, 0], [3.8, 0], [4.7, .5], [5.8, .5], [6.6, 0], [7.8, 0]];
  function lineAt(t) {
    for (let i = 1; i < YOL.length; i++) if (t < YOL[i][0]) { const [a, p] = YOL[i - 1], [b, q] = YOL[i], k = (t - a) / (b - a); return p + (q - p) * k * k * (3 - 2 * k); }
    return YOL[YOL.length - 1][1];
  }
  // once, sonra: aynı boyda iki tuval. yazi: köşelere ne olduğu yazılır. alt: fotoğrafın alt kenarı; yazılar orada durur, paylaşım uygulamasının düğmeleri örtmez
  function compare(once, sonra, opt, say, alive) {
    return work(alive, async j => {
      j.check();
      const W = once.width, H = once.height, cv = canvas(W, H), x = cv.getContext("2d", { alpha: false }), u = Math.min(W, H), total = YOL[YOL.length - 1][0], tell = teller(say, "Video hazırlanıyor"); j.add(() => free(cv));
      const etiket = (s, sol, gor) => {
        if (gor <= 0) return; const f = Math.round(u * .034), p = f * .7, y = Math.min(H, opt?.alt || H) - u * .045; x.globalAlpha = gor; x.font = "600 " + f + "px Yazi, sans-serif"; const w = x.measureText(s).width + 2 * p, l = sol ? u * .05 : W - u * .05 - w;
        x.fillStyle = "rgba(255,255,255,.94)"; x.beginPath(); x.roundRect ? x.roundRect(l, y - f * 1.9, w, f * 1.9, f * .4) : x.rect(l, y - f * 1.9, w, f * 1.9); x.fill(); x.fillStyle = "#2b1c20"; x.textBaseline = "middle"; x.textAlign = "left"; x.fillText(s, l + p, y - f * .92); x.globalAlpha = 1;
      };
      const paint = v => {
        const n = Math.round(v * W); if (n < W) x.drawImage(sonra, 0, 0); if (n > 0) x.drawImage(once, 0, 0, n, H, 0, 0, n, H);
        if (opt?.yazi !== false) { etiket("Öncesi", true, clamp((v - .24) / .08, 0, 1)); etiket("Sonrası", false, clamp((.76 - v) / .08, 0, 1)); }
        if (n > 0 && n < W) { x.fillStyle = "#fff"; x.fillRect(n - u * .003, 0, u * .006, H); x.beginPath(); x.arc(n, H / 2, u * .036, 0, 7); x.fill(); x.strokeStyle = "#2b1c20"; x.lineWidth = u * .005; x.lineCap = x.lineJoin = "round"; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(n + s * u * .01, H / 2 - u * .01); x.lineTo(n + s * u * .02, H / 2); x.lineTo(n + s * u * .01, H / 2 + u * .01); x.stroke(); } }
      };
      paint(1); const rec = tape(j, cv, []); let drawn = performance.now(); rec.start();
      await loop(j, rec.broken, now => {
        if (document.hidden) { rec.run(false, now); return false; }
        rec.run(true, now); const t = rec.t(now); if (t >= total) return true;
        if (now - drawn >= 28) { paint(lineAt(t)); drawn = now; tell(t / total); } return false;
      });
      return rec.finish(W, H);
    });
  }

  /* ---------- Kare toplama ---------- */
  // range(süre) -> [baş, son]. keep(v, W, H) kareyi saklar, yer yoksa null döner. busy(): saklama geride mi
  async function capture(j, file, range, fps, max, keep, busy, tell) {
    const s = screen(j, true), v = s.v; s.put(file);
    await ready(j, v, "Video");
    const [from, to] = range(await length(j, v)), [W, H] = fit(v.videoWidth, v.videoHeight, max);
    await seek(j, v, from);
    const items = [], times = []; let k = 0, done = false, last = from, sawAt = performance.now(), broke = null, held = false;
    const grab = t => {
      if (done || broke) return;
      if (t >= to - .001) { done = true; return; }
      if (t < from + k / fps - .004) return;
      try { const it = keep(v, W, H); if (it == null) return; items.push(it); times.push(t); last = t; k = Math.floor((t - from + .004) * fps) + 1; }
      catch (x) { broke = x; }
    };
    grab(from);
    frames(j, v, t => { sawAt = performance.now(); grab(t); });
    const play = player(); let seen = -1, moved = performance.now();
    await loop(j, null, now => {
      if (broke) throw broke;
      if (done || v.ended) return true;
      const t = v.currentTime;
      // Kare bildirimi yoksa ya da gelmiyorsa saatten yürü
      if (t !== seen) { seen = t; moved = now; if (now - sawAt > 1000) grab(t); }
      if (done) return true;
      const left = busy(); held = held ? left > 1 : left >= 4;
      if (document.hidden || held) { if (!v.paused) v.pause(); moved = now; if (document.hidden) play.now(); return false; }
      if (Number.isFinite(v.duration) && v.duration - t < .25 && now - moved > 500) return true;
      play.go(v, now);
      if (now - moved > 10000) throw new Error("Video takıldı. Daha küçük bir video dene.");
      tell(clamp((t - from) / (to - from), 0, 1));
      return false;
    });
    const stop = done ? to : Math.min(to, Math.max(v.currentTime, last + 1 / fps));
    s.drop();
    if (items.length < 2) throw new Error("Bu aralıkta yeterli kare yok. Başka bir yer seç.");
    return { items, times: times.map(t => t - from), end: stop - from, W, H };
  }

  // Adımları sırayla kaydeder. need(k): k ve sonrasını hazırla, k'nin görüntüsünü (yoksa null) döndür
  async function reel(j, steps, W, H, need, tell) {
    const s = starts(steps), total = s[s.length - 1], cv = canvas(W, H), x = cv.getContext("2d", { alpha: false }); j.add(() => free(cv));
    let first = need(0), poll = hush;
    if (!first) try {
      await j.wait(new Promise((ok, no) => {
        const id = setInterval(() => { try { if ((first = need(0))) ok(); } catch (e) { no(e); } }, 15); poll = j.add(() => clearInterval(id));
      }), 15000, "Kareler açılamadı. Yeniden dene.");
    } finally { poll(); }
    x.drawImage(first, 0, 0, W, H); first = null;
    const rec = tape(j, cv, []); let shown = 0, drawn = performance.now(), good = drawn;
    rec.start();
    await loop(j, rec.broken, now => {
      if (document.hidden) { rec.run(false, now); good = now; return false; }
      const t = rec.t(now); if (t >= total) return true;
      const k = stepAt(s, t), pic = need(k);
      if (pic) {
        good = now; rec.run(true, now);
        if (now - drawn >= 28 && (k !== shown || now - drawn > 100)) { x.drawImage(pic, 0, 0, W, H); shown = k; drawn = now; }
      } else if (now - good > 10000) throw new Error("Kareler açılamadı. Yeniden dene.");
      else if (now - good > 250) rec.run(false, now); // küçük gecikmede önceki kare kalır
      tell(t / total);
      return false;
    });
    return rec.finish(W, H);
  }

  /* ---------- Bumerang ---------- */
  const BOOM = 1.5, BOOM_FPS = 15;
  function boomerang(file, start, opt, say, alive) {
    return work(alive, async j => {
      if (!file) throw new Error("Önce bir video seç.");
      j.check();
      const tell = teller(say, "Bumerang hazırlanıyor");
      const range = d => {
        let a = Math.max(0, num(start, 0));
        if (Number.isFinite(d) && d - a < .4) a = Math.max(0, d - BOOM); // sona çok yakınsa geri kaydır
        return [a, Math.min(d, a + BOOM)];
      };
      const keep = (v, W, H) => { const c = canvas(W, H); j.add(() => free(c)); c.getContext("2d", { alpha: false }).drawImage(v, 0, 0, W, H); return c; };
      const shot = await capture(j, file, range, BOOM_FPS, Math.min(720, side(opt, 720)), keep, () => 0, p => tell(p * .15));
      const steps = bounce(shot.times, shot.end, 3);
      const out = await reel(j, steps, shot.W, shot.H, k => shot.items[steps[k].i], p => tell(.15 + p * .84));
      tell(1); return out;
    });
  }

  /* ---------- Tersine ---------- */
  const BACK = 10, BACK_FPS = 24, AHEAD = 6;
  function reverse(file, start, end, opt, say, alive) {
    return work(alive, async j => {
      if (!file) throw new Error("Önce bir video seç.");
      j.check();
      const tell = teller(say, "Video tersine çevriliyor");
      const range = d => {
        const a = Math.max(0, num(start, 0)), b = Math.min(num(end, Infinity), d, a + BACK);
        if (!(b - a >= .1)) throw new Error("Seçtiğin aralık çok kısa. Başlangıç ve bitişi kontrol et.");
        return [a, b];
      };
      // Kareler JPEG olarak saklanır, aynı birkaç tuval dönüşümlü kullanılır
      const pool = []; let made = 0, left = 0; const jobs = [];
      const keep = (v, W, H) => {
        let c = pool.pop();
        if (!c) { if (made >= AHEAD) return null; made++; c = canvas(W, H); const mine = c; j.add(() => free(mine)); }
        c.getContext("2d", { alpha: false }).drawImage(v, 0, 0, W, H);
        const it = { blob: null }; left++;
        const p = new Promise((ok, no) => c.toBlob(b => { left--; pool.push(c); if (b) { it.blob = b; ok(); } else no(new Error("Kareler saklanamadı. Bellek yetmemiş olabilir.")); }, "image/jpeg", .88));
        p.catch(hush); jobs.push(p); return it;
      };
      const shot = await capture(j, file, range, BACK_FPS, Math.min(720, side(opt, 720)), keep, () => left, p => tell(p * .5));
      await j.wait(Promise.all(jobs), 20000, "Kareler saklanamadı. Yeniden dene.");
      pool.forEach(free);
      const steps = backward(shot.times, shot.end), live = new Map(); let broke = null;
      const drop = k => { live.get(k)?.bmp?.close(); live.delete(k); };
      j.add(() => [...live.keys()].forEach(drop));
      const need = k => {
        if (broke) throw broke;
        for (const q of [...live.keys()]) if (q < k) drop(q);
        for (let q = k; q < Math.min(steps.length, k + AHEAD); q++) if (!live.has(q)) {
          const e = { bmp: null }; live.set(q, e);
          createImageBitmap(shot.items[steps[q].i].blob).then(b => { if (j.over || live.get(q) !== e) b.close(); else e.bmp = b; }, () => { broke ??= new Error("Kareler açılamadı. Bellek yetmemiş olabilir."); });
        }
        return live.get(k).bmp;
      };
      const out = await reel(j, steps, shot.W, shot.H, need, p => tell(.5 + p * .49));
      tell(1); return out;
    });
  }

  return { merge, music, boomerang, reverse, reshape, compare, math: { lineAt, fit, place, level, share, songAt, songLevel, spans, bounce, backward, starts, stepAt, stopwatch } };
})();
