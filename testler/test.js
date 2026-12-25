// Son Dokunuş uçtan uca testi: uygulamayı telefon ekranında açar, araçların düğmelerine basar, sonucu denetler.
// Çalıştırma: node testler/test.js [ad filtresi]   PARCA=1/3 ile yalnızca üçte biri çalışır (playwright ve ffmpeg/ffprobe gerekir)
// Sonuç dosyaları CIKTI klasörüne yazılır (varsayılan: işletim sisteminin geçici klasörü).
"use strict";
const { chromium, devices } = require("playwright"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const KOK = path.join(__dirname, ".."), CIKTI = process.env.CIKTI || path.join(os.tmpdir(), "son-dokunus-test"), FILTRE = process.argv[2], [PAY, PAYDA] = (process.env.PARCA || "1/1").split("/").map(Number);
fs.mkdirSync(CIKTI, { recursive: true });
const TIP = { html: "text/html", js: "text/javascript", css: "text/css", jpg: "image/jpeg", png: "image/png", woff2: "font/woff2", webmanifest: "application/manifest+json" };
const sunucu = http.createServer((q, r) => {
  const f = path.join(KOK, decodeURIComponent(new URL(q.url, "http://a").pathname).replace(/\/$/, "/index.html"));
  if (!f.startsWith(KOK) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": TIP[f.split(".").pop()] || "application/octet-stream" }); fs.createReadStream(f).pipe(r);
});
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const olc = f => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_packets", "-show_streams", "-show_format", "-of", "json", f]));
const F = n => path.join(KOK, n), V1 = path.join(CIKTI, "video1.mp4"), V2 = path.join(CIKTI, "video2.mp4"), MUZIK = path.join(CIKTI, "muzik.wav");
const YUZ = F("giris-net.jpg"), MANZARA = F("kart-sil.jpg"), URUN = F("kart-urun.jpg");
const bekle = (kosul, mesaj) => { if (!kosul) throw new Error(mesaj); };

const testler = [];
const test = (ad, dosyalar, fn) => testler.push({ ad, dosyalar, fn });

class Uygulama {
  constructor(p) { this.p = p; }
  ac(...d) { return this.p.setInputFiles("#file", d); }
  async hazir() { // fotoğraf ön izlemesi ya da video açıldı
    await this.p.waitForFunction(() => cur && (cur.state === "error" || (cur.video ? cur.w : cur.still)), null, { timeout: 60000 });
    await this.hata();
  }
  async hata() { const e = await this.p.evaluate(() => cur.state === "error" ? cur.error : cur.say?.bad ? cur.say.m : ""); bekle(!e, "Uygulama hata gösterdi: " + e); }
  async sekme(v) { await this.p.locator(`label:has([name=tab][value=${v}])`).click(); }
  async arac(n) { await this.sekme("arac"); await this.p.locator(`[data-tool=${n}]:visible`).click(); }
  async sec(ad, v) { await this.p.locator(`label:has([name=${ad}][value="${v}"])`).click(); }
  async kaydir(k, v) { const l = this.p.locator(`[data-k=${k}]`); await l.scrollIntoViewIfNeeded(); await l.fill(String(v)); }
  // Tam boy sonucu hazırlatır, ölçüsünü ve küçük bir kopyasının piksellerini verir
  async sonuc(ad) {
    const r = await this.p.evaluate(async () => {
      await full(cur); const b = await createImageBitmap(cur.blob), c = document.createElement("canvas"); c.width = c.height = 64;
      const x = c.getContext("2d"); x.drawImage(b, 0, 0, 64, 64);
      const u = new Uint8Array(await cur.blob.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
      return { w: b.width, h: b.height, tip: cur.blob.type, px: [...x.getImageData(0, 0, 64, 64).data], veri: btoa(s) };
    });
    fs.writeFileSync(path.join(CIKTI, ad + "." + r.tip.split("/")[1].replace("jpeg", "jpg")), Buffer.from(r.veri, "base64")); delete r.veri; return r;
  }
  // Yeni dosya üreten araçlar: bitene kadar bekler
  async is(dugme, sure = 180000) {
    const n = await this.p.evaluate(() => items.length); await this.p.locator(dugme).click();
    await this.p.waitForFunction(n => items.length > n && (cur.state === "error" || (cur.video ? cur.w && cur.blob : cur.still)) || cur.say?.bad, n, { timeout: sure }); await this.hata();
  }
  async indir(dugme, ad, sure = 180000) {
    const [d] = await Promise.all([this.p.waitForEvent("download", { timeout: sure }), this.p.locator(dugme).click()]);
    const f = path.join(CIKTI, ad + path.extname(d.suggestedFilename())); await d.saveAs(f); return f;
  }
  async videoKaydet(ad) { // seçili videonun sonucunu dosyaya yazar ve ölçer
    const f = await this.indir("#down", ad); const o = olc(f);
    return { f, v: o.streams.find(s => s.codec_type === "video"), a: o.streams.find(s => s.codec_type === "audio"), sure: sureOlc(f) };
  }
}
const sureOlc = f => { const s = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "packet=pts_time", "-of", "csv=p=0", f]).toString().split(/\s+/).map(parseFloat).filter(Number.isFinite); return Math.max(...s) - Math.min(...s); };
const fark = (a, b) => a.px.reduce((t, v, i) => t + Math.abs(v - b.px[i]), 0) / a.px.length;
const yakin = (a, b, t, ne) => bekle(Math.abs(a - b) <= t, `${ne}: beklenen ${b}, çıkan ${a}`);
let taban; // ayarsız yüz fotoğrafının sonucu
const tabanAl = async u => taban ||= await u.sonuc("taban");

/* ---------- Fotoğraf ---------- */
test("foto: netleştir 2x", [YUZ], async u => { const r = await tabanAl(u); yakin(r.w, 1920, 1, "genişlik"); yakin(r.h, 2400, 1, "yükseklik"); });
const ayar = (ad, sekme, fn, alt = .15) => test("foto: " + ad, [YUZ], async u => { const t = await tabanAl(u); await u.sekme(sekme); await fn(u); const r = await u.sonuc(ad.replace(/ /g, "-")), f = fark(r, t); bekle(f > alt, "sonuç hiç değişmedi, fark " + f.toFixed(3)); return "fark " + f.toFixed(2); });
ayar("parlaklık", "renk", u => u.kaydir("br", 50), 3);
ayar("filtre siyah beyaz", "renk", u => u.p.locator('[data-n="Siyah beyaz"]').click(), 3);
ayar("karanlığı aydınlat", "renk", u => u.kaydir("lt", 80), 1);
ayar("renklendir", "renk", u => u.kaydir("clr", 100), 1);
ayar("göz altı", "yuz", u => u.kaydir("eye", 100), .005);
ayar("cilt", "yuz", u => u.kaydir("skin", 100), .02);
ayar("diş", "yuz", u => u.kaydir("teeth", 100), .001);
ayar("göz parlat", "yuz", u => u.kaydir("gl", 100), .001);
ayar("ruj", "yuz", async u => { await u.kaydir("lip", 100); await u.sec("lipc", "#7a1f3d"); }, .01);
for (const k of ["pixel", "blur", "black"]) ayar("yüz gizle " + k, "yuz", u => u.sec("face", k), .3);
ayar("yüz netleştir", "yuz", u => u.sec("face", "sharp"), .01);
for (const k of ["blur", "color", "gray"]) ayar("arka plan " + k, "arka", u => u.sec("bg", k), .3);
test("foto: arka plan sil", [YUZ], async u => { await u.sekme("arka"); await u.sec("bg", "clear"); const r = await u.sonuc("arka-sil"); bekle(r.tip === "image/png", "PNG değil"); const a = (x, y) => r.px[(y * 64 + x) * 4 + 3]; bekle(a(2, 2) < 30, "köşe saydam değil: " + a(2, 2)); bekle(a(32, 45) > 220, "kişi silinmiş: " + a(32, 45)); });
test("foto: yapay zeka netleştirme", [MANZARA], async u => { await u.p.locator("label:has(#ai)").click(); const r = await u.sonuc("yapay-zeka"); yakin(r.w, 780, 1, "genişlik"); });
test("foto: efektler", [YUZ], async u => { const t = await tabanAl(u); await u.arac("efekt"); for (const k of [1, 2, 3, 4]) { await u.sec("art", k); const f = fark(await u.sonuc("efekt-" + k), t); bekle(f > 1, "efekt " + k + " değiştirmedi"); } });
test("foto: filigran", [YUZ], async u => { const t = await tabanAl(u); await u.arac("filigran"); await u.p.locator("#wm").fill("Şükrü ĞÜİ"); bekle(fark(await u.sonuc("filigran"), t) > .2, "yazı görünmüyor"); });
test("foto: döndür, çevir, kırp, geri al", [YUZ], async u => {
  await u.sekme("duzen"); await u.p.locator("#rotate").click(); let r = await u.sonuc("dondur"); bekle(r.w === 2400 && r.h === 1920, `döndürme: ${r.w}x${r.h}`);
  await u.p.locator("#undo").click(); r = await u.sonuc("geri-al"); bekle(r.w === 1920 && r.h === 2400, `geri al: ${r.w}x${r.h}`);
  await u.p.locator("#flip").click(); bekle(fark(await u.sonuc("cevir"), r) > 2, "çevirme değiştirmedi");
  await u.p.locator("#crop").click(); await u.sec("ratio", "1"); await u.p.locator("#cropOk").click(); r = await u.sonuc("kirp"); yakin(r.w / r.h, 1, .01, "kırpma oranı");
});
test("foto: nesne sil", [MANZARA], async u => {
  const t = await u.sonuc("sil-once"); await u.arac("sil"); await u.p.locator("#erase").click(); const k = await u.p.locator("#paint").boundingBox();
  const at = (x, y) => [k.x + k.width * x, k.y + k.height * y]; await u.p.mouse.move(...at(.42, .22)); await u.p.mouse.down(); for (const y of [.35, .5, .65, .8, .87]) await u.p.mouse.move(...at(.45, y), { steps: 4 }); await u.p.mouse.up();
  await u.p.locator("#erase").click(); const r = await u.sonuc("sil-sonra"); bekle(fark(r, t) > .5, "silme sonucu değiştirmedi"); });
test("foto: vesikalık ve baskı", [YUZ], async u => { await u.arac("vesika"); await u.is("#passport"); let r = await u.sonuc("vesikalik"); yakin(r.w / r.h, 50 / 60, .01, "oran"); await u.is("[data-sheet=a4]"); r = await u.sonuc("vesika-a4"); yakin(Math.max(r.w, r.h) / Math.min(r.w, r.h), 297 / 210, .01, "A4 oranı"); });
test("foto: ürün", [URUN], async u => { await u.arac("urun"); await u.is("#product"); const r = await u.sonuc("urun"); bekle(r.w === 1200 && r.h === 1200, `${r.w}x${r.h}`); });
for (const [ad, arac, dugme] of [["pus", "pus", "#haze"], ["iki renk", "ikirenk", "#duoGo"], ["minyatür", "minyatur", "#tiltGo"], ["ayna", "ayna", "#mirGo"], ["polaroid", "polaroid", "#polGo"]])
  test("foto: " + ad, [YUZ], async u => { const t = await tabanAl(u); await u.arac(arac); await u.is(dugme); const f = fark(await u.sonuc(arac), t); bekle(f > .3, "değişmedi, fark " + f); });
test("foto: sosyal medya boyutları", [YUZ], async u => { const boy = await u.p.evaluate(() => [...document.querySelectorAll("[data-size]")].map(b => b.dataset.size)); for (const b of boy) { await u.p.evaluate(() => select(items[0])); await u.arac("boyut").catch(() => {}); await u.is(`[data-size="${b}"]`); const r = await u.sonuc("boyut-" + b); bekle(r.w + "x" + r.h === b, b + " yerine " + r.w + "x" + r.h); } });
test("foto: belge tara", [YUZ], async u => { await u.arac("belge"); await u.p.locator("#doc").click(); await u.is("#scanOk"); await u.sonuc("belge"); });
test("foto: çıkartma", [YUZ], async u => { await u.arac("cikart"); const f = await u.indir("#stick", "cikartma"); bekle(f.endsWith(".png") && fs.statSync(f).size > 10000, "PNG boş"); });
test("foto: parçalara böl", [YUZ], async u => { await u.arac("parca"); let n = 0; u.p.on("download", () => n++); await u.p.locator("#splitGo").click(); await u.p.waitForFunction(() => /parça indirildi/.test(cur.say?.m || "") || cur.say?.bad, null, { timeout: 120000 }); await u.p.waitForTimeout(1000); bekle(n === 3, n + " dosya indi, 3 olmalıydı"); });
test("foto: PDF", [YUZ, MANZARA], async u => { await u.p.waitForFunction(() => items.every(i => i.still)); await u.arac("pdf"); const b = fs.readFileSync(await u.indir("#pdf", "belge")).toString("latin1"); bekle(b.startsWith("%PDF") && b.trimEnd().endsWith("%%EOF"), "geçersiz PDF"); bekle((b.match(/\/Type\s*\/Page\b/g) || []).length === 2, "2 sayfa değil"); });
test("foto: kolaj", [YUZ, MANZARA, URUN], async u => { await u.p.waitForFunction(() => items.every(i => i.still)); await u.arac("kolaj"); await u.is("#makeCollage"); await u.sonuc("kolaj"); });
test("foto: slayt videosu", [YUZ, MANZARA], async u => { await u.p.waitForFunction(() => items.every(i => i.still)); await u.arac("slayt"); await u.is("#slide"); const r = await u.videoKaydet("slayt"); bekle(r.v.width === 1080 && r.v.height === 1920, `${r.v.width}x${r.v.height}`); yakin(r.sure, 5, 1.2, "süre"); });
test("foto: stüdyo açılır", [YUZ], async u => { await u.p.locator("#studio").evaluate(b => { for (const t of document.querySelectorAll("[name=tab]")) { if (b.offsetParent) break; t.click(); } }); await u.p.locator("#studio").click(); await u.p.waitForTimeout(6000); await u.p.screenshot({ path: path.join(CIKTI, "ekran-studyo.png") }); });
test("foto: uygulamaya kaydet, yenile, geri aç", [YUZ], async u => { await u.p.locator("#save").click(); await u.p.waitForFunction(() => cur.sid != null, null, { timeout: 90000 }); await u.p.reload(); await u.p.waitForFunction(() => document.querySelectorAll("#grid .tile .bin").length === 1, null, { timeout: 20000 }); await u.p.locator("#grid .tile button:not(.bin)").first().click(); await u.hazir(); });
test("foto: bozuk dosya düzgün hata verir", [], async u => { await u.p.setInputFiles("#file", { name: "bozuk.jpg", mimeType: "image/jpeg", buffer: Buffer.from("bozuk") }); await u.p.waitForFunction(() => cur?.state === "error", null, { timeout: 20000 }); bekle(/açılamadı/.test(await u.p.locator("#msg").textContent()), "hata iletisi yok"); });

/* ---------- Video ---------- */
const isle = async (u, sure = 240000) => { await u.p.locator("#run").click(); await u.p.waitForFunction(() => cur.state === "error" || (cur.state === "done" && cur.out && !cur.dirty), null, { timeout: sure }); await u.hata(); };
test("video: netleştir", [V1], async u => { await isle(u); const r = await u.videoKaydet("v-net"); yakin(r.sure, 4, .5, "süre"); bekle(r.a, "ses kayboldu"); return `${r.v.width}x${r.v.height}, ${r.v.nb_read_packets} kare`; });
test("video: kes ve hızlandır", [V1], async u => { await u.sekme("duzen"); await u.p.locator("#start").fill("1"); await u.p.locator("#end").fill("3"); await u.sec("speed", "2"); await isle(u); const r = await u.videoKaydet("v-kes"); yakin(r.sure, 1, .35, "süre"); });
test("video: titreme azalt", [V1], async u => { await u.arac("sabit"); await u.p.locator("label:has(#stab)").click(); await isle(u); yakin((await u.videoKaydet("v-sabit")).sure, 4, .5, "süre"); });
test("video: GIF", [V1], async u => { await u.arac("gif"); const o = olc(await u.indir("#gif", "v")); yakin(+o.format.duration, 4, .5, "süre"); return o.streams[0].nb_read_packets + " kare"; });
test("video: sesi ayır", [V1], async u => { await u.arac("ses"); const o = olc(await u.indir("#wav", "v-ses")); yakin(+o.format.duration, 4, .15, "süre"); });
test("video: geriye oynat", [V1], async u => { await u.arac("geri"); await u.is("#revGo"); yakin((await u.videoKaydet("v-geri")).sure, 4, .5, "süre"); });
test("video: bumerang", [V1], async u => { await u.arac("bumerang"); await u.is("#boomGo"); const r = await u.videoKaydet("v-bumerang"); bekle(r.sure > 2, "çok kısa: " + r.sure); return r.sure.toFixed(1) + " sn"; });
test("video: birleştir", [V1, V2], async u => { await u.p.waitForFunction(() => items.every(i => i.w)); await u.arac("birles"); await u.is("#mergeGo"); const r = await u.videoKaydet("v-birlesik"); yakin(r.sure, 7, 1, "süre"); bekle(r.a, "ses kayboldu"); });
test("video: müzik ekle", [V1], async u => { await u.arac("muzik"); const n = await u.p.evaluate(() => items.length); await u.p.setInputFiles("#musicFile", MUZIK); await u.p.waitForFunction(n => (items.length > n && cur.w && cur.blob) || cur.say?.bad, n, { timeout: 120000 }); await u.hata(); const r = await u.videoKaydet("v-muzik"); yakin(r.sure, 4, .5, "süre"); bekle(r.a, "ses yok"); });
test("video: 8 MB sınırı", [V1], async u => { await u.arac("kucult"); await u.sec("mb", "8"); await isle(u); bekle(fs.statSync((await u.videoKaydet("v-kucuk")).f).size < 8 * 1048576, "sınır aşıldı"); });

(async () => {
  ff("-loop", "1", "-i", YUZ, "-f", "lavfi", "-i", "sine=440", "-vf", "crop=640:800:160+20*sin(n/3):200+15*cos(n/4),scale=480:600", "-t", "4", "-r", "30", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", V1);
  ff("-f", "lavfi", "-i", "testsrc2=s=640x360:r=30", "-f", "lavfi", "-i", "sine=880", "-t", "3", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", V2);
  ff("-f", "lavfi", "-i", "sine=220", "-t", "2", MUZIK);
  await new Promise(r => sunucu.listen(0, "127.0.0.1", r)); const url = `http://127.0.0.1:${sunucu.address().port}/`;
  const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] }); let kotu = 0;
  const { deviceScaleFactor, ...telefon } = devices["Pixel 7"];
  for (const t of testler.filter(t => !FILTRE || t.ad.includes(FILTRE)).filter((_, n) => n % PAYDA === PAY - 1)) {
    const c = await b.newContext({ ...telefon, deviceScaleFactor: 1, locale: "tr-TR", acceptDownloads: true }), p = await c.newPage(), kayit = [], bas = Date.now();
    p.setDefaultTimeout(20000); p.on("pageerror", e => kayit.push("sayfa hatası: " + e.message)); p.on("console", m => m.type() === "error" && kayit.push("konsol: " + m.text())); p.on("request", q => { if (/^https?:/.test(q.url()) && !q.url().startsWith(url)) kayit.push("DIŞ İSTEK: " + q.url()); });
    let durum = "GEÇTİ", not = "";
    try { await p.goto(url); const u = new Uygulama(p); if (t.dosyalar.length) { await u.ac(...t.dosyalar); await u.hazir(); } not = await Promise.race([t.fn(u), new Promise((_, no) => setTimeout(() => no(new Error("5 dakikada bitmedi")), 300000).unref())]) || ""; if (kayit.length && !/bozuk/.test(t.ad)) throw new Error("hata kaydı var"); }
    catch (e) { durum = "KALDI"; kotu++; not = e.message.split("\n").slice(0, 6).join(" | ") + "\n      " + kayit.slice(0, 5).join("\n      "); await p.screenshot({ path: path.join(CIKTI, "HATA-" + t.ad.replace(/[^\wığüşöçİ]+/g, "-") + ".png") }).catch(() => {}); }
    console.log(durum, t.ad, ((Date.now() - bas) / 1000).toFixed(0) + "sn", not); await c.close();
  }
  await b.close(); sunucu.close(); console.log(kotu ? kotu + " test kaldı" : "Hepsi geçti"); process.exit(kotu ? 1 : 0);
})();
