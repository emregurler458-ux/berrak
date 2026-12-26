// Çok fotoğrafla çalışan araçlar: hangi fotoğrafların, hangi sırayla gireceğini seçme ve ürün fotoğrafını toplu hazırlama.
const Toplu = (() => {
  "use strict";
  const SINIR = { kolaj: [2, 9], serit: [2, 4], slayt: [2, 40], pdf: [1, 999], urun: [1, 999] }; // en az, en çok
  const EK = /(-(pussuz|duz|imza|iki-renk|minyatur|ayna|polaroid|dijital|cikartma|belge|vesikalik|urun|stüdyo|\d+x\d+))*-last-touch$/;
  const vakit = ms => new Promise(r => setTimeout(r, ms));

  /* ---- Seçim ---- */
  const secme = {}; // araç → kişinin kendi seçimi: l sıradaki fotoğraflar, g daha önce görülenler
  const adaylar = t => { const l = own(items.filter(i => !i.video && i.state !== "error")), k = t === "urun" ? l.filter(i => !i.urun) : l; return k.length ? k : l; };
  // Düzenlenmiş kopya, geldiği fotoğrafla aynı soydandır. Kayıttan açılan kopya adından tanınır.
  const soyu = i => { const ad = stem(i), asil = EK.test(ad) && items.find(x => x !== i && stem(x) === ad.replace(EK, "")); return asil ? asil.soy : i.soy; };
  // Aslında bir yer sonradan gizlendiyse, önceki kopyada orası açıktır: yerine asıl fotoğraf kalır
  const gecer = (e, i) => (i.made || !e.made) && (!gizli(e) || gizIz(e) === i.giz);
  // Kişi seçmediyse: her fotoğrafın yalnızca son hâli girer, önceki kolaj ve şerit girmez
  function kendi(t, a) {
    if (t === "pdf" && cur?.toplu && a.includes(cur)) return [cur]; // kolajın kendisi PDF yapılıyor
    const son = new Map(); for (const i of a) { if (i.toplu) continue; const s = soyu(i), e = son.get(s); if (!e || gecer(e, i)) son.set(s, i); } return [...son.values()];
  }
  function secim(t) {
    const a = adaylar(t), en = SINIR[t][1], s = secme[t]; if (yalniz) return a; if (!s) return kendi(t, a).slice(0, en);
    s.l = s.l.filter(i => a.includes(i));
    for (const i of a) if (!s.g.has(i)) { s.g.add(i); if (i.toplu) continue; const n = s.l.findIndex(x => soyu(x) === soyu(i)); // sonradan gelen: yeni hâl eskisinin yerine geçer, yeni fotoğraf sona eklenir
      if (n >= 0) { if (gecer(s.l[n], i)) s.l[n] = i; } else if (s.l.length < en && !a.some(x => x !== i && soyu(x) === soyu(i))) s.l.push(i); }
    return [...s.l];
  }
  const degis = (t, l) => { secme[t] = { l, g: new WeakSet(adaylar(t)) }; ciz(); };

  const el = (ad, o = {}, ...ic) => { const e = Object.assign(document.createElement(ad), o); e.append(...ic); return e; };
  const kutu = el("div", { id: "secim", hidden: true }), say = el("p", { className: "ctl", id: "secSay" }), liste = el("div", { className: "strip", id: "secListe" }), ipucu = el("p", { className: "hint", id: "secIpucu", textContent: "Sırasını değiştirmek ya da çıkarmak için fotoğrafa dokun." });
  const one = el("button", { textContent: "Öne al" }), sona = el("button", { textContent: "Sonraya al" }), cik = el("button", { textContent: "Çıkar" }), is = el("div", { className: "tools three", id: "secIs" }, one, sona, cik);
  liste.setAttribute("role", "group"); liste.setAttribute("aria-label", "Girecek fotoğraflar"); kutu.append(say, liste, ipucu, is);
  let secili = null, iz = "";
  const tasi = d => { const l = secim(tool), n = l.indexOf(secili), m = n + d; if (n < 0 || m < 0 || m >= l.length) return; [l[n], l[m]] = [l[m], l[n]]; degis(tool, l); };
  one.onclick = () => tasi(-1); sona.onclick = () => tasi(1);
  cik.onclick = () => { const l = secim(tool).filter(i => i !== secili); secili = null; degis(tool, l); odak(liste.querySelector("button")); };
  function dokun(i) {
    const l = secim(tool), en = SINIR[tool][1];
    if (l.includes(i)) { secili = secili === i ? null : i; return ciz(); }
    if (l.length >= en) return toast("En çok " + en + " fotoğraf girer. Önce birini çıkar.");
    secili = i; degis(tool, [...l, i]);
  }
  function ciz() {
    const t = tool, var1 = !!SINIR[t] && !!cur && !cur.video, a = var1 ? adaylar(t) : []; kutu.hidden = a.length < 2; partiCiz(var1 && t === "urun" ? secim(t).length : 0, a.length); if (kutu.hidden) { iz = ""; return; }
    const yer = document.querySelector(`#tpanels [data-ekle=${t}]`); if (kutu.nextElementSibling !== yer) yer.before(kutu);
    const l = secim(t), sirali = [...l, ...a.filter(i => !l.includes(i))], kilit = !!crop || !cur.w || !!isleyen; if (!l.includes(secili)) secili = null;
    say.textContent = "Girecek fotoğraf: " + l.length + " / " + a.length;
    const resim = i => gizli(i) ? i.gk || "" : i.thumb || "", iz1 = [t, ...sirali.map(i => items.indexOf(i) + ":" + l.indexOf(i) + ":" + resim(i).length + resim(i).slice(-30))].join(); // gizlenen yer burada da gizli kalır
    if (iz !== iz1) { iz = iz1; const odakta = liste.contains(document.activeElement);
      liste.replaceChildren(...sirali.map(i => { const n = l.indexOf(i), b = el("button", { type: "button", onclick: () => dokun(i) }), r = resim(i); b.i = i; if (r) b.append(el("img", { src: r, alt: "" })); b.append(el("span", { textContent: n < 0 ? "" : n + 1 })); b.setAttribute("aria-pressed", n >= 0); b.setAttribute("aria-label", (n < 0 ? "Girmiyor: " : n + 1 + ". sırada: ") + i.file.name); return b; }));
      if (odakta) odak([...liste.children].find(b => b.i === secili) || liste.firstChild); }
    for (const b of liste.children) { b.setAttribute("aria-current", b.i === secili); b.disabled = kilit; }
    const n = l.indexOf(secili); is.hidden = n < 0; ipucu.hidden = n >= 0; one.disabled = kilit || n < 1; sona.disabled = kilit || n >= l.length - 1; cik.disabled = kilit;
  }

  /* ---- Ortak hazırlık: seçilen fotoğrafların son hâli ---- */
  const bayat = q => !q.out || q.dirty || q.state !== "done";
  async function topla(t) {
    const l = secim(t), en = SINIR[t][0], o = [], kalan = []; if (l.length < en) throw new Error(adaylar(t).length < en ? "Önce en az " + en + " fotoğraf aç." : "En az " + en + " fotoğraf seç.");
    for (const [n, q] of l.entries()) { toast("Fotoğraflar hazırlanıyor: " + (n + 1) + " / " + l.length); try { await hazirla(q); o.push(q); } catch (e) { console.warn("girmedi", e); kalan.push([q, e]); } }
    if (o.length < en) throw new Error(kalanSoz(kalan, "açılamadı").trim());
    for (let k = 0; k < 30 && o.some(bayat); k++) for (const q of o.filter(bayat)) await full(q); // beklerken bir yer gizlendiyse açık hâli girmez
    if (o.some(bayat)) throw new Error("Fotoğraflar değişmeyi sürdürüyor. Bir daha dene.");
    return { l: o, blob: o.map(q => q.blob), soz: kalanSoz(kalan, "girmedi") + yuzSoz(o.filter(q => veiled(q) && /yüz bulunamadı/.test(q.note || ""))) };
  }
  const adlar = l => l.map(q => q.file.name).slice(0, 3).join(", ") + (l.length > 3 ? " ve başkaları" : "");
  const yuzSoz = l => l.length ? " Yüz bulunamadığı için gizlenmedi, kontrol et: " + adlar(l) + "." : "";

  /* ---- Ürün fotoğrafı: hepsi birden ---- */
  let isleyen = null, parti = null; // isleyen: [kaçıncı, kaç]; parti: son biten takım
  async function urunler() {
    if (jobbing) return toast("Önceki işlem sürüyor. Bitince tekrar dene."); const l = secim("urun"); if (!l.length) return toast("Önce en az bir fotoğraf seç.");
    const isci = cur, ayar = urunAyar(), cikan = [], kalan = [], yaz = m => { isci.say = { m }; if (isci === cur) { $("msg").className = ""; $("msg").textContent = m; } ciz(); };
    setBrush(false); jobbing = true; halted = false; job.it = isci; job.arac = tool; parti = null; $("halt").hidden = false;
    try {
      for (const [n, q] of l.entries()) { if (halted) break; isleyen = [n + 1, l.length]; yaz("Ürün fotoğrafları hazırlanıyor: " + (n + 1) + " / " + l.length);
        try {
          for (let k = 0; !q.still && q.state !== "error" && !halted && k < 1200; k++) await vakit(50); if (halted) break; if (q.state === "error" && !q.w) throw new Error(q.error);
          // Her fotoğraf sıraya ayrı girer: aynı anda tek büyük resim açılır, arada kişinin öteki işleri de yürür
          let r, giz; do { giz = gizIz(q); await (chain = chain.then(async () => { try { r = await urunKes(q, ayar); r.b = await toBlob(r.c); } catch (e) { r = { hata: e }; } finally { if (r.c) r.c.width = r.c.height = 1; } }));
          } while (!r.hata && gizIz(q) !== giz); // hazırlanırken bir yer gizlendiyse baştan yapılır
          if (r.hata) throw r.hata; cikan.push({ q, giz, tip: r.tip, uyar: r.uyar, f: new File([r.b], stem(q) + "-urun.jpg", { type: "image/jpeg" }) });
        } catch (e) { console.warn("ürün", e); kalan.push([q, e]); } }
      const uyar = cikan.filter(x => x.uyar).map(x => x.q), soz = (halted ? "Durduruldu. " : "") + (cikan.length ? cikan.length + " ürün fotoğrafı hazır." : halted ? "" : "Hiçbiri hazırlanamadı.") + kalanSoz(kalan, "olmadı") + (uyar.length ? " Kontrol et: " + adlar(uyar) + "." : "");
      isci.say = null; isleyen = null; if (!cikan.length) { parti = { l: [], soz }; return toast(soz); }
      const n0 = items.length, burada = cur === isci && !$("work").hidden; addFiles(cikan.map(x => x.f), { ...CLEAN }, { made: true, sonuc: true, asis: true, urun: true, tip: soz });
      parti = { l: items.slice(n0), soz }; parti.l.forEach((i, k) => Object.assign(i, { soy: cikan[k].q.soy, giz: cikan[k].giz, koken: cikan[k].q, alet: "urun", tip: cikan[k].tip })); ciz(); if (burada && !$("partiSoz").offsetParent) toast(soz); // söz panelde duruyor, bildirim düğmelerin üstünü örtmesin
    } finally { jobbing = false; isleyen = null; $("halt").hidden = true; if (cur) render(cur); goster2("parti"); }
  }
  function partiCiz(secilen, acik) {
    const l = parti ? parti.l.filter(i => items.includes(i)) : [];
    $("productAll").hidden = acik < 2 && !isleyen; $("productAll").textContent = "Seçili " + secilen + " fotoğrafı hazırla"; $("productAll").disabled = !!isleyen || !secilen || !!crop;
    $("parti").hidden = !isleyen && !parti?.soz; $("partiSoz").textContent = isleyen ? "Hazırlanıyor: " + isleyen.join(" / ") : parti?.soz || ""; $("partiSure").hidden = !isleyen; if (isleyen) $("partiSure").value = (isleyen[0] - 1) / isleyen[1]; $("partiIs").hidden = !!isleyen || !l.length;
  }
  const kalanlar = () => parti.l.filter(i => items.includes(i));
  $("productAll").onclick = urunler; $("partiIndir").onclick = () => deliver(kalanlar()); $("partiKaydet").onclick = () => keep(kalanlar());

  return { secim, adaylar, topla, ciz, urunler };
})();
