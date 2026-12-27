"use strict";
/* Ana ekran: gezilen örnekler, açıklamalı araç listesi, kayıtlar ve telefonun geri tuşu.
   Örneklerin sonrası bu uygulamanın kendi araçlarıyla üretildi. once ve sonra: o-<ad>-1.jpg, o-<ad>-2.jpg */
const Kesfet = (() => {
  const el = (ad, sinif, yazi) => { const e = document.createElement(ad); if (sinif) e.className = sinif; if (yazi != null) e.textContent = yazi; return e; };
  const git = (tool, ek) => ({ tab: "arac", tool, ...ek }), sakin = matchMedia("(prefers-reduced-motion:reduce)");

  // [ad, görünen ad, tek cümle, konu, başlatacağı iş, not, örnek fotoğrafla denerken farklıysa işi]
  const KISI = "İlk seferde 13 MB iner, sonra internetsiz çalışır.", bas = id => () => $(id).click();
  const FILM = { slayt: ["cizim-1", "ikirenk-1", "sicak-1", "sipsak-1"] }; // sonucu video olan örnekler ve hangi fotoğraflardan yapıldığı
  function slaytDene() { document.querySelector("[name=ssize2][value='1080x1080']").checked = true; const l = items.filter(i => i.ornek && !i.video).slice(-FILM.slayt.length); olunca(() => l.every(i => i.still), () => { yalniz = l; try { $("slide").click(); } finally { yalniz = null; } }); } // kişinin kendi fotoğrafları karışmaz
  const olunca = (k, is, n = 100) => k() ? is() : n && setTimeout(olunca, 100, k, is, n - 1);
  const ORNEK = [
    ["galata", "Eski İstanbul'u renklendir", "1923'te Galata Köprüsü. Renkler tahmindir.", "eski yer", GO.renkli, "İlk seferde 8 MB iner, sonra internetsiz çalışır.", { ...GO.renkli, set: { ...GO.renkli.set, sa: .6 } }],
    ["maket", "Maket gibi göster", "Yüksekten çekilen şehri oyuncak gibi gösterir.", "yer", git("minyatur"), "", git("minyatur", { run: bas("tiltGo") })],
    ["slayt", "Fotoğraflardan video", "Dört fotoğraf sırayla geçer, yavaşça yakınlaşır. Sessiz video olur.", "yer renk", git("slayt"), "", git("slayt", { run: slaytDene })],
    ["duzelt", "Benim için düzelt", "Fotoğrafa bakar, ışığını ve rengini kendi ayarlar. Üç sonuçtan birini seçersin.", "eski", { tab: "net", run: bas("fix") }],
    ["vesika", "Vesikalık hazırla", "Yüzü ortalar, zemini beyaz yapar, 50×60 mm hazırlar.", "insan", GO.vesika, KISI, 0, 6],
    ["urun", "Ürün fotoğrafı", "Satacağın ürünü beyaz zemine ortalar, altına gölge koyar.", "esya", GO.urun, KISI],
    ["ikirenk", "İki renge boya", "Fotoğrafı seçtiğin iki renkle gösterir.", "renk", git("ikirenk"), "", git("ikirenk", { run: bas("duoGo") })],
    ["profil", "Arkayı düz renk yap", "Profil ve özgeçmiş fotoğrafı için sade bir zemin.", "insan", { tab: "arka", set: { bg: "color", bgc: "#d9e4e8" } }, KISI],
    ["cizim", "Çizime çevir", "Fotoğrafı karakalem, çizgi film ya da gazete gibi gösterir.", "renk", GO.cizim],
    ["cikart", "Çıkartma yap", "Kişiyi ya da hayvanı arkasından ayırır, mesajlarda kullanacağın çıkartmayı yapar.", "esya renk", git("cikart"), KISI, git("cikart", { run: bas("stick") })],
    ["belge", "Belge tara", "Eğik çekilmiş kâğıdı düzeltir, okunaklı yapar.", "esya", GO.belge, "", 0, 6],
    ["bulanik", "Arkayı bulanıklaştır", "Kişiyi öne çıkarır, arkasını yumuşatır.", "insan", GO.bulanik, KISI],
    ["isik", "Karanlığı aydınlat", "Karanlıkta kalan yerleri açar, parlak yerleri korur.", "yer", GO.isik],
    ["sipsak", "Şipşak çerçeve", "Beyaz kenar ekler, altına notunu yazar.", "renk esya", git("polaroid"), "", git("polaroid", { run: () => { $("polT").value = "Pazar kahvaltısı"; $("polGo").click(); } })],
    ["gizle", "Yüzleri gizle", "Paylaşmadan önce yüzleri okunmaz hâle getirir.", "insan", GO.gizle],
    ["sicak", "Hazır renkler", "Tek dokunuşla fotoğrafın havasını değiştirir.", "renk", GO.sicak],
    ["pus", "Sisi azalt", "Sisli ya da soluk duran manzarayı açar.", "yer", GO.pus],
    ["arka", "Arka planı sil", "Kişi, hayvan ya da eşya kalır, arkası gider.", "esya", GO.arka, KISI],
    ["sil", "Nesne sil", "İstemediğin kişiyi ya da eşyayı boya, fotoğraftan kaybolsun.", "yer", GO.sil, "İlk seferde 14 MB iner, sonra internetsiz çalışır.", 0, 88],
    ["net", "Bulanığı netleştir", "Küçük ve bulanık fotoğrafı büyütür, çizgileri belirginleştirir.", "esya", { tab: "net", set: { ai: true, scale: 2 } }, "Yapay zekâ çalışır; büyük fotoğrafta uzun sürebilir.", { tab: "net", set: { ai: true, scale: 4 } }],
    ["renkli", "Eski fotoğrafı renklendir", "1890 civarından bir aile fotoğrafı. Renkler tahmindir.", "eski", GO.renkli, "İlk seferde 8 MB iner, sonra internetsiz çalışır."],
    ["yuz", "Yüzü netleştir", "Küçük kalmış fotoğrafı büyütür, yüzü belirginleştirir.", "insan", { tab: "net", set: { ai: true, scale: 2 } }, "Yapay zekâ çalışır; büyük fotoğrafta uzun sürebilir.", { tab: "net", set: { ai: true, scale: 4 } }],
  ].map(([id, ad, soz, konu, go, not, dene, dur]) => ({ id, ad, soz, konu, go, not, dene: dene || go, dur: dur || 50 })); // dur: karşılaştırma çizgisinin duracağı yer
  // Senâ'nın Yeri: örnek ekranını kullanır, duvarda durmaz. Kişinin isteğiyle insan fotoğrafı yok; rötuş yalnız yüzde çalıştığı için karşılaştırma da yok, altında araçlar sıralanır
  const SENA = { id: "sena", ad: "Senâ'nın Yeri", soz: "Yüz rötuşu. Gözenek, kırışık ve ten rengi yerinde kalır.", konu: "", go: git("sena", { set: DOGAL }) };
  // Örnek ekranındaki asıl düğme aracın işini söyler; adı bir iş olmayan örneklerin düğmesi burada
  const DUGME = { sena: "Doğal rötuş yap", galata: "Eski fotoğrafı renklendir", slayt: "Video hazırla", duzelt: "Fotoğrafımı düzelt", urun: "Ürün fotoğrafı hazırla", sipsak: "Şipşak çerçeve ekle", sicak: "Hazır renk uygula" };
  // Her konunun ve araç grubunun tonu; sıraları KONU ve ARAC ile aynı
  const KTON = ["gul", "seftali", "tereyagi", "adacayi", "gok", "lavanta"], ATON = ["seftali", "gul", "adacayi", "gok", "lavanta", "tereyagi", "gok"];
  const KONU = [["", "Hepsi"], ["insan", "İnsan"], ["eski", "Eski fotoğraf"], ["yer", "Manzara"], ["esya", "Hayvan ve eşya"], ["renk", "Renk ve efekt"]];

  // Her satır: simge, ad, ne işe yarar, aramada geçebilecek başka sözler, başlatacağı iş, varsa örneği
  const ARAC = [
    ["Fotoğrafı güzelleştir", [
      ["t:net", "Benim için düzelt", "Fotoğrafa bakar, üç hazır sonuç gösterir.", "otomatik tek dokunuş iyileştir", { tab: "net", run: bas("fix") }, "duzelt"],
      ["t:net", "Bulanığı netleştir", "Çizgileri belirginleştirir, fotoğrafı büyütür.", "net keskin büyüt kalite çözünürlük flu gürültü kum hd 4k", GO.net, "net"],
      ["t:renk", "Karanlığı aydınlat", "Karanlık yerleri açar, parlak yerleri korur.", "ışık gece karanlık parlaklık aç", GO.isik, "isik"],
      ["t:renk", "Işık ve renk ayarı", "Parlaklık, kontrast, canlılık ve sıcaklık.", "kontrast parlaklık doygunluk ton ışık koyu açık", { tab: "renk", set: { br: .15 } }],
      ["t:renk", "Tek rengi ayarla", "Yalnız göğü mavileştirir ya da yaprağı canlandırır.", "mavi yeşil gökyüzü yaprak renk değiştir hsl", { tab: "renk", run: () => goster2("rkbox") }],
      ["t:renk", "Siyah beyaz yap", "Renkleri kaldırır, gölgeleri korur.", "siyah beyaz gri nostalji", { tab: "renk", set: { ...PRESETS["Siyah beyaz"] } }],
      ["t:renk", "Hazır renkler", "Tek dokunuşla renk havasını değiştirir.", "filtre canlı sıcak soğuk sinema", GO.sicak, "sicak"],
      ["t:renk", "Eski fotoğrafı renklendir", "Siyah beyaz fotoğrafa tahmini renk verir.", "siyah beyaz nostalji aile renk ver", GO.renkli, "renkli"],
      ["onar", "Eski fotoğrafı onar", "Solan, sararan tonları toparlar, ince çizikleri doldurur.", "eski solmuş sararmış çizik leke restore tamir aile", git("onar")],
      ["pus", "Sisi azalt", "Sisli ya da soluk manzarayı açar.", "pus sis duman soluk", GO.pus, "pus"],
      ["t:duzen", "Kırp, döndür, düzelt", "Kenarı keser, yan duran fotoğrafı düzeltir.", "kes çevir eğim oran yamuk yan", { tab: "duzen" }],
      ["perspektif", "Perspektif düzelt", "Arkaya yatan binayı, tabelayı ve tabloyu dik gösterir.", "eğik bina yamuk dik mimari tablo tabela düzelt", git("perspektif")],
      ["#studyoAc", "Stüdyo", "Katman, fırça ve seçimle ayrıntılı çalışırsın.", "photoshop katman fırça maske elle seçim", { tab: "arac", run: () => $("studio").click() }]]],
    ["Yüzüm güzel çıksın", [
      ["sena", "Senâ'nın Yeri", "Yüz rötuşu. Her ayar ayrı, sonuç doğal.", "rötuş yüz güzel doğal sena makyaj cilt", git("sena"), "sena"],
      ["t:yuz", "Sivilce ve lekeyi azalt", "Küçük lekeleri çevresindeki tenle kapatır.", "sivilce leke akne pürüz cilt yüz", git("sena", { set: { leke: .6 } })],
      ["t:yuz", "Parlamayı azalt", "Alın, burun ve yanaktaki yağlı parlamayı alır.", "parlak yağlı mat cilt yüz ter", git("sena", { set: { par: .5 } })],
      ["t:yuz", "Cilt ve diş", "Cildi yumuşatır, dişleri beyazlatır.", "pürüz beyazlat yüz pürüzsüz rötuş güzel", git("sena", { set: { skin: .4, teeth: .4 } })],
      ["t:yuz", "Göz altını düzelt", "Göz altındaki koyuluğu azaltır.", "morluk torba yorgun yüz güzel", GO.goz],
      ["t:yuz", "Ruj ve gözler", "Dudağa renk verir, gözleri parlatır.", "makyaj dudak yüz güzel", git("sena", { set: { lip: .45, gl: .4 } })],
      ["t:yuz", "Kırmızı gözü düzelt", "Flaştan kızaran gözü düzeltir.", "flaş", git("sena", { set: { red: true } })]]],
    ["Sil, gizle, arkayı değiştir", [
      ["sil", "Nesne sil", "Boyadığın kişiyi ya da eşyayı çıkarır.", "kaldır temizle leke sivilce yok et insan çıkar yazıyı tarihi arkadaki adam kişi turist", GO.sil, "sil"],
      ["zemin", "Arka planı sil", "Kişi ya da eşya kalır, arkası boş olur.", "arka fon dekupe saydam zemin", GO.arka, "arka"],
      ["t:arka", "Arkayı bulanıklaştır", "Kişiyi öne çıkarır, arkasını yumuşatır.", "portre arka plan fon bokeh", GO.bulanik, "bulanik"],
      ["t:arka", "Arkayı düz renk yap", "Kişinin arkasına seçtiğin rengi koyar.", "arka plan fon değiştir profil cv özgeçmiş linkedin renk", { tab: "arka", set: { bg: "color", bgc: "#d9e4e8" } }, "profil"],
      ["t:arka", "Arkaya başka fotoğraf koy", "Kişiyi seçtiğin fotoğrafın önüne alır.", "arka plan fon değiştir manzara", { tab: "arka", run: () => document.querySelector("[name=bg][value=photo]").click() }],
      ["t:yuz", "Yüzleri gizle", "Yüzleri mozaikle, bulanıkla ya da siyahla kapatır.", "sansür mozaik gizlilik yüz", GO.gizle, "gizle"],
      ["#gizleAc", "Parmağınla gizle", "Boyadığın yazıyı ya da plakayı okunmaz yapar.", "sansür plaka numara karala kapat", { tab: "yazi", run: bas("brush") }]]],
    ["Resmi iş ve satış", [
      ["vesika", "Vesikalık hazırla", "Kimlik, vize ve ABD ölçülerinde hazırlar.", "pasaport kimlik biyometrik ehliyet vize schengen amerika", GO.vesika, "vesika"],
      ["belge", "Belge tara", "Eğik çekilmiş kâğıdı düz sayfa yapar.", "kağıt fatura evrak tarayıcı", GO.belge, "belge"],
      ["imza", "İmza çıkar", "Kâğıttaki imzayı saydam resme çevirir.", "imza kaşe saydam png arka plan", git("imza")],
      ["pdf", "PDF yap", "Fotoğrafları A4 sayfası yapar, istersen dosyayı küçültür.", "belge evrak dosya mb küçült", git("pdf")],
      ["urun", "Ürün fotoğrafı", "Bir ya da çok ürünü beyaz zemine ortalar, gölge koyar.", "satış ilan pazar trendyol eşya", GO.urun, "urun"],
      ["filigran", "Üstüne adını yaz", "Adını bütün görüntüye silik yazar.", "filigran imza telif koruma", git("filigran")],
      ["t:cikti", "Dosya boyutunu sınırla", "Başvuru için fotoğrafı istenen boyuta küçültür.", "kb küçült jpg png başvuru", { tab: "cikti" }]]],
    ["Eğlenceli hâle getir", [
      ["efekt", "Çizime çevir", "Karakalem, çizgi film ya da gazete gibi.", "efekt sanat karikatür", GO.cizim, "cizim"],
      ["cikart", "Çıkartma yap", "Kişiyi ya da hayvanı ayırır, çevresine beyaz kenar ekler.", "sticker whatsapp etiket", git("cikart"), "cikart"],
      ["polaroid", "Şipşak çerçeve", "Beyaz kenar ekler, altına notunu yazar.", "polaroid anı", git("polaroid"), "sipsak"],
      ["t:yazi", "Yazı ve emoji ekle", "Fotoğrafa yazı, emoji ya da çerçeve koyar.", "metin kalp çerçeve", { tab: "yazi" }],
      ["dijital", "Eski dijital makine", "2000'lerin flaşlı ve kumlu görüntüsünü, tarihiyle verir.", "retro nostalji y2k digicam flaş tarih damgası film", git("dijital")],
      ["ikirenk", "İki renge boya", "Fotoğrafı seçtiğin iki renkle gösterir.", "poster afiş", git("ikirenk"), "ikirenk"],
      ["minyatur", "Maket gibi göster", "Yüksekten çekilen yeri maket gibi gösterir.", "minyatür tilt oyuncak", git("minyatur"), "maket"],
      ["ayna", "Yarısını yansıt", "Seçtiğin yarıyı karşı tarafa yansıtır.", "ayna simetri", git("ayna")]]],
    ["Birleştir ve paylaş", [
      ["kolaj", "Kolaj", "2-9 fotoğrafı tek karede toplar.", "birleştir yan yana", git("kolaj")],
      ["slayt", "Fotoğraflardan video", "Fotoğrafların sırayla geçtiği sessiz video yapar.", "slayt sunum klip", git("slayt"), "slayt"],
      ["boyut", "Paylaşım boyutu", "Instagram, WhatsApp, LinkedIn ya da kapak boyuna getirir.", "sosyal medya linkedin youtube hikaye reels profil durum story", git("boyut")],
      ["oncesi", "Öncesi ve sonrası videosu", "Yaptığın değişikliği kayan çizgiyle gösteren video yapar.", "karşılaştır reels tiktok paylaş fark", git("oncesi")],
      ["kaydirma", "Kaydırmalı gönderi", "Geniş fotoğrafı yana kaydırılan 2-5 kareye böler.", "instagram carousel panorama albüm yan yana", git("kaydirma")],
      ["serit", "Fotoğraf şeridi", "2-4 fotoğrafı kabinde çekilmiş gibi alt alta dizer.", "photobooth kabin vesikalık anı arkadaş kolaj", git("serit")],
      ["parca", "Parçalara böl", "Profilde yan yana duracak 3, 6 ya da 9 parça yapar.", "instagram ızgara profil", git("parca")]]],
    ["Videomu düzenle", [
      ["t:duzen", "Kes ve hızlandır", "Videoyu kısaltır, hızını ve sesini ayarlar.", "kırp süre yavaş sessiz ses kapat döndür çevir video", { tab: "duzen", v: 1 }],
      ["sabit", "Titremeyi azalt", "Sallanan videoyu sakinleştirir, kenarlardan biraz kırpar.", "sallantı sabitle", GO.sabit],
      ["muzik", "Müzik ekle", "Videoya seçtiğin müziği koyar.", "şarkı ses", git("muzik", { v: 1 })],
      ["dikey", "Dik ekrana sığdır", "Yatay videoyu hikâye boyuna getirir, boşluğu doldurur.", "dikey reels tiktok story oran 9:16 yatay", git("dikey", { v: 1 })],
      ["zamanli", "Zamanlı yazı", "Videonun seçtiğin saniyelerinde görünen yazılar koyar.", "altyazı alt yazı metin başlık söz caption", git("zamanli", { v: 1 })],
      ["durum", "Durum için böl", "Uzun videoyu 30, 60 ya da 90 saniyelik parçalara ayırır.", "hikaye story parça bölme kes uzun paylaş", git("durum", { v: 1 })],
      ["birles", "Videoları birleştir", "2-10 videoyu sırayla tek video yapar.", "ekle montaj", git("birles", { v: 1 })],
      ["gif", "GIF yap", "Kısa bölümü sessiz, dönen bir görüntüye çevirir.", "hareketli resim video", GO.gif],
      ["geri", "Geriye oynat", "İlk 10 saniyeyi tersten ve sessiz oynatır.", "ters video", git("geri", { v: 1 })],
      ["bumerang", "İleri geri oynat", "1,5 saniyeyi ileri geri ve sessiz oynatır.", "bumerang boomerang döngü video", git("bumerang", { v: 1 })],
      ["ses", "Sesi ayır", "Videonun sesini ayrı dosya olarak indirir.", "mp3 müzik çıkar", git("ses", { v: 1 })],
      ["kucult", "Videoyu küçült", "Videoyu seçtiğin boyuta küçültür.", "mb sıkıştır whatsapp", git("kucult", { v: 1 })]]],
  ];

  const res = (id, n) => id === "sena" ? "o-kutu-sena.jpg" : `o-${id}-${n}.jpg`, bul = id => id === "sena" ? SENA : ORNEK.find(o => o.id === id);
  function resim(id, n, ad = "") { const m = new Image(); m.alt = ad; m.decoding = "async"; m.loading = "lazy"; m.src = res(id, n); m.draggable = false; return m; }

  /* Dokunuş: sonrası, dokunulan noktadan yayılır */
  function yay(kutu, x = 50, y = 45, ac = !kutu.classList.contains("acik")) {
    kutu.style.setProperty("--px", x + "%"); kutu.style.setProperty("--py", y + "%"); kutu.classList.add("ani"); kutu.offsetWidth; kutu.classList.remove("ani"); kutu.classList.toggle("acik", ac);
    const d = kutu.querySelector(".vdurum"); if (d) d.textContent = kutu.dataset.film ? (ac ? "Video" : "Fotoğraflar") : ac ? "Sonrası" : "Öncesi";
  }
  const nokta = (e, k) => { const r = k.getBoundingClientRect(); return e.clientX || e.clientY ? [(e.clientX - r.left) / r.width * 100, (e.clientY - r.top) / r.height * 100] : [50, 45]; };

  /* Açılış fotoğrafı ve dört iş kutusu index.html içinde yazılı gelir. Çizgi açılışta bir kez sola gidip döner, dokununca durur. */
  function vitrin() {
    const k = $("vitrin"), dur = () => { bitti = true; k.getAnimations().forEach(a => a.cancel()); }; let bitti = sakin.matches; k.addEventListener("pointerdown", dur); k.querySelector("input").addEventListener("input", dur);
    document.querySelectorAll("#kutular button").forEach(b => b.onclick = () => ac(b.dataset.ornek));
    return () => Promise.all([...k.querySelectorAll("img")].map(m => m.decode())).then(() => { if (!bitti && !document.hidden) k.animate([{ "--x": "50%" }, { "--x": "24%", offset: .45 }, { "--x": "50%" }], { duration: 2400, delay: 500, easing: "ease-in-out" }); }, () => {});
  }
  /* Örnek duvarı: farklı boylarda, sonu olan sütunlar */
  let konu = "";
  function karo(o) {
    const b = el("button", "karo"), k = el("span", "res"); b.dataset.id = o.id; const m1 = resim(o.id, 1), m2 = resim(o.id, 2); k.append(m1, m2, el("span", "vdurum" + (o.id === "sipsak" ? " ust" : ""), "Öncesi")); k.style.aspectRatio = ORAN[o.id] || 1; if (FILM[o.id]) { k.dataset.film = 1; k.lastChild.textContent = "Fotoğraflar"; }
    b.append(k, el("b", "", o.ad), el("small", "", o.soz)); b.onclick = () => ac(o.id);
    b.onpointerenter = b.onpointerleave = e => { if (e.pointerType === "mouse" && k.dataset.bitti) yay(k, ...nokta(e, k), e.type === "pointerleave"); }; return b;
  }
  const ORAN = { yuz: 1.2, renkli: 1.279, sil: 1.005, isik: 1.554, arka: 0.993, urun: 1, cizim: 0.873, vesika: 0.833, pus: 1.333, belge: 1.705, bulanik: 0.923, sicak: 1.08, net: 1.141, sipsak: 1.012, gizle: 1.155, duzelt: 1.489, galata: 1.363, cikart: 1, maket: 1.876, ikirenk: 1.05, profil: 1.587, slayt: 1 }; // en/boy oranı: resimler inmeden yer ayrılsın diye
  function duvar() {
    const kutu = $("cards"), n = innerWidth < 640 ? 2 : innerWidth < 1100 ? 3 : 4, l = ORNEK.filter(o => !konu || o.konu.split(" ").includes(konu)), sut = Array.from({ length: n }, () => el("div", "sutun"));
    const kart = l.map(karo), en = (innerWidth - (n < 3 ? 51 : 118)) / n, ilk = diz(l.map(o => en / (ORAN[o.id] || 1) + 21 * Math.ceil(o.ad.length * 7.9 / en) + 19.5 * Math.ceil(o.soz.length * 6.7 / en) + 34), n); kart.forEach((k, i) => sut[ilk[i]].append(k)); kutu.replaceChildren(...sut); // önce boylar tahmin edilir
    const son = diz(kart.map(k => k.offsetHeight + 24), n), fark = son.findIndex((s, i) => s !== ilk[i]); if (fark >= 0) for (let i = fark; i < l.length; i++) sut[son[i]].append(kart[i]); // sonra gerçek boyla yalnız yeri değişenler taşınır
    kutu.dataset.n = n;
    if (!("IntersectionObserver" in window) || sakin.matches) { kutu.querySelectorAll(".res").forEach(k => hazirla(k).then(() => ackarti(k), () => {})); return; }
    goz?.disconnect(); once?.disconnect(); once = new IntersectionObserver(g => { for (const q of g) if (q.isIntersecting) { once.unobserve(q.target); hazirla(q.target).catch(() => {}); } }, { root: document.querySelector(".mscroll"), rootMargin: "500px 0px" }); goz = new IntersectionObserver(g => { for (const q of g) if (q.isIntersecting) { goz.unobserve(q.target); hazirla(q.target).then(() => setTimeout(() => ackarti(q.target), 250 + 180 * (Math.random() * 3 | 0)), () => setTimeout(() => q.target.isConnected && goz.observe(q.target), 8000)); } }, { threshold: .55 });
    kutu.querySelectorAll(".res").forEach(k => { goz.observe(k); once.observe(k); });
  }
  let goz = null, once = null;
  const ackarti = k => { yay(k, 50, 50, true); k.dataset.bitti = 1; };
  const hazirla = k => k.hazir ||= (() => { const l = [...k.querySelectorAll("img")]; for (const m of l) { if (m.loading === "eager" && m.complete && !m.naturalWidth) m.src = m.src; m.loading = "eager"; } return l[1].decode().catch(e => { k.hazir = null; throw e; }); })(); // inmeyen resmin kartı "Öncesi" olarak kalır
  // Kartları sütunlara dağıtır: sıra korunur, son birkaç kart sütun sonları yakın bitecek biçimde yerleşir
  function diz(boy, n) {
    const l = boy, kac = Math.min(6, l.length - n), sabit = l.length - Math.max(0, kac), top = Array(n).fill(0), yer = [];
    const koy = (t, i) => { const s = t.indexOf(Math.min(...t)); t[s] += boy[i]; return s; }; for (let i = 0; i < sabit; i++) yer.push(koy(top, i)); if (kac < 1) return yer;
    let iyi = Infinity, sec = null; const dene = (t, k, i) => { if (i === l.length) { const f = Math.max(...t) - Math.min(...t); if (f < iyi) { iyi = f; sec = k; } return; } for (let s = 0; s < n; s++) { const u = [...t]; u[s] += boy[i]; dene(u, [...k, s], i + 1); } }; dene(top, [], sabit); return [...yer, ...sec];
  }

  /* Video örneği: dosya baştan sona indirilip açılır, iPhone parça parça istediği için */
  let filmAdres = null;
  function film(o) {
    const f = $("ornekFilm"), k = $("ornekKiyas"), v = !!FILM[o?.id]; f.replaceChildren(); if (filmAdres) URL.revokeObjectURL(filmAdres); filmAdres = null; f.hidden = !v; k.hidden = v;
    if (!v) return;
    const m = el("video"); m.muted = m.loop = m.playsInline = m.controls = true; m.poster = res(o.id, 2); m.setAttribute("aria-label", o.ad + ", örnek video"); f.append(m);
    fetch("o-" + o.id + ".mp4").then(r => r.ok ? r.blob() : Promise.reject(new Error(r.status))).then(b => { if (!m.isConnected || !$("ornek").open) return; m.src = filmAdres = URL.createObjectURL(b); if (!sakin.matches) m.play().catch(() => {}); }).catch(() => { if (m.isConnected) $("ornekNot").textContent = "Video açılamadı. İnternetini kontrol edip yeniden dene."; });
  }

  /* Fotoğrafın izi: renkleri kalan, ışığı eşitlenmiş çok yumuşak küçük bir resim. Panelin arkasında durur.
     Işığı fotoğrafa göre değişmez (beyaz fotoğraf paneli ağartmaz) ve hiçbir yeri 54'ten açık olamaz: yazı her fotoğrafta okunur. */
  function izle(m) {
    const n = 7, tuval = b => { const c = el("canvas"); c.width = c.height = b; return [c, c.getContext("2d", { willReadFrequently: b === n })]; }; let [c, x] = tuval(48); x.fillStyle = "#fff"; x.fillRect(0, 0, 48, 48); x.drawImage(m, 0, 0, 48, 48);
    let [k, y] = tuval(n); y.imageSmoothingQuality = "high"; y.drawImage(c, 0, 0, n, n); const r = y.getImageData(0, 0, n, n), d = r.data, isik = i => d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114, sinir = (v, a) => Math.max(-a, Math.min(a, v)); let ort = 0; const renk = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) { const q = isik(i); ort += q / (n * n); for (let j = 0; j < 3; j++) renk[j] += (d[i + j] - q) / (n * n); }
    for (let i = 0; i < d.length; i += 4) { const q = isik(i), w = sinir((q - ort) * .06, 5), s = [38, 50, 69].map((v, j) => v + w + sinir((d[i + j] - q) * .16 + renk[j] * .1, 13)), fazla = s[0] * .299 + s[1] * .587 + s[2] * .114 - 54; for (let j = 0; j < 3; j++) d[i + j] = s[j] - Math.max(0, fazla); }
    y.putImageData(r, 0, 0); for (const b of [24, 48, 96]) { [c, x] = tuval(b); x.imageSmoothingQuality = "high"; x.drawImage(k, 0, 0, b, b); k = c; } return `url(${k.toDataURL("image/jpeg", .9)})`;
  }
  let izi = "";
  function izKoy() { // açık fotoğraf değişince düzenleyici ve Stüdyo yeni izi alır; gizlenen yüz izde de gizli resimden gelir
    const u = cur ? kapak(cur) || "" : ""; if (u === izi) return; izi = u; if (!u) return document.body.style.removeProperty("--iz");
    const m = new Image(); m.onload = () => { if (izi === u) document.body.style.setProperty("--iz", izle(m)); }; m.src = u;
  }

  /* Örnek ekranı */
  let simdi = null, acilis = 0;
  function senaEkrani() {
    const d = $("ornek"), m = $("ornekResim"); simdi = SENA; acilis++; film(null); $("ornekKiyas").hidden = true; if (!m.src) m.src = "o-sena.jpg"; $("ornekAd").textContent = SENA.ad; $("ornekSoz").textContent = SENA.soz; $("ornekNot").textContent = "İnternetsiz de çalışır."; $("ornekSec").textContent = DUGME.sena;
    $("ornekArac").lastChild.replaceChildren(...ARAC[1][1].map(([, a, s, , go], n) => { const b = el("button", "asatir"), y = el("span", "ayazi"); y.append(el("b", "", n ? a : "Hepsini kendim ayarlayayım"), el("small", "", n ? s : "Bütün çubuklar sıfırdan başlar.")); b.append(y); b.onclick = () => ask(go); return b; }));
    if (!d.open) d.showModal(); d.scrollTop = 0; $("ornekAd").focus?.({ preventScroll: true }); m.decode().then(() => { if (simdi === SENA) d.style.setProperty("--iz", izle(m)); }, () => {});
  }
  function ac(id) {
    const sn = id === "sena"; $("ornekResim").hidden = $("ornekArac").hidden = !sn; $("ornekSon").hidden = $("ornekDene").hidden = sn; if (sn) return senaEkrani();
    const o = bul(id), d = $("ornek"), k = $("ornekKiyas"); simdi = o; film(o); $("ornekDene").disabled = false; const [son, on] = k.querySelectorAll("img"); const no = ++acilis, ac1 = () => no === acilis && k.classList.remove("bekle"); k.classList.add("bekle"); setTimeout(ac1, 1800); on.src = res(id, 1); son.src = res(id, 2); on.alt = o.ad + ", öncesi"; son.alt = o.ad + ", sonrası";
    k.style.setProperty("--ar", ORAN[id] || 1); $("ornekAd").textContent = o.ad; $("ornekSec").textContent = DUGME[id] || o.ad; $("ornekSoz").textContent = o.soz; $("ornekNot").textContent = o.not || "İnternetsiz de çalışır."; const s = k.querySelector("input"); s.value = o.dur; s.oninput(); etiket(k, o.dur);
    const i = ORNEK.indexOf(o), sira = [...ORNEK.slice(i + 1), ...ORNEK.slice(0, i)], kon = o.konu.split(" "), ayni = sira.filter(q => q.konu.split(" ").some(x => kon.includes(x))).slice(0, 2), l = [...ayni, ...sira.filter(q => !ayni.includes(q))].slice(0, 4); // ikisi benzer, ikisi sıradaki: gezdikçe değişir
    $("ornekBenzer").replaceChildren(...l.map(q => { const b = el("button", "mini"); b.append(resim(q.id, 2), el("span", "", q.ad)); b.onclick = () => ac(q.id); return b; }));
    if (!d.open) d.showModal(); d.scrollTop = 0; if (FILM[id]) return ac1(); $("ornekAd").focus?.({ preventScroll: true });
    k.getAnimations().forEach(a => a.cancel()); Promise.allSettled([on, son].map(m => m.decode?.())).then(() => { if (no !== acilis) return; ac1(); if (son.naturalWidth) d.style.setProperty("--iz", izle(son)); if (!sakin.matches && d.open) k.animate([{ "--x": "100%" }, { "--x": "6%", offset: .62 }, { "--x": o.dur + "%" }], { duration: 1900, delay: 250, fill: "backwards", easing: "ease-in-out" }); }); // önce bütün fark görünür, sonra çizgi durur
  }
  const etiket = (k, v) => { k.classList.toggle("sol", v < 20); k.classList.toggle("sag", v > 80); }; // çizgi etiketin üstünden geçmesin
  const kapat = () => $("ornek").open && $("ornek").close();
  async function dene(o) { // örnek fotoğrafı düzenleyicide açar
    const b = $("ornekDene"); b.disabled = true;
    try { const govdeler = await Promise.all((FILM[o.id] || [o.id + "-1"]).map(async a => { const r = await fetch("o-" + a + ".jpg"); if (!r.ok) throw new Error(); return r.blob(); })); if (!$("ornek").open || simdi !== o) return; // beklerken vazgeçti
      const f = govdeler.map((g, n) => new File([g], o.ad.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-") + (n ? "-" + (n + 1) : "") + ".jpg", { type: "image/jpeg" })); const it = basla(f, o.dene); for (const i of items) if (f.includes(i.file)) i.ornek = true; }
    catch { if (simdi === o) $("ornekNot").textContent = "Örnek açılamadı. İnternetini kontrol edip yeniden dene."; } finally { if (simdi === o) b.disabled = false; }
  }

  /* Bütün araçlar */
  const simge = k => (k.startsWith("t:") ? document.querySelector(`[name=tab][value=${k.slice(2)}]`)?.nextElementSibling : document.querySelector(k[0] === "#" ? k : `[data-tool=${k}]`))?.querySelector("svg")?.cloneNode(true) || el("i");
  const sade = t => t.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const BOS = new Set("yap yapma et etme icin bir ve bu su nasil istiyorum bana benim foto fotograf fotografi fotografimi resim resmi resmimi".split(" ").map(w => w.replaceAll("k", "g")));
  const kok = t => sade(t).replaceAll("k", "g"); // müzik ile müziği aynı sayılsın
  function araclar(aranan = "") {
    // Sözlerin başı karşılaştırılır ("fonu" ile "fon" aynıdır); en çok sözü tutan araçlar kalır
    const q = kok(aranan).trim().split(/[^a-z0-9]+/).filter(w => w && !BOS.has(w)), kutu = $("aracListe"), o = [];
    const yok = /\S/.test(aranan) && !/[a-z0-9]/.test(sade(aranan)); // yalnız simge ya da başka alfabe
    const uy = (w, t) => w.startsWith("argadag") ? t.startsWith("argadag") : t.startsWith(w) || (w.length > 4 && t.startsWith(w.slice(0, 5))) || (t.length > 2 && w.startsWith(t));
    const puan = ([, a, s, ek]) => { const A = kok(a).split(/[^a-z0-9]+/), T = kok([s, ek].join(" ")).split(/[^a-z0-9]+/); return q.reduce((n, w) => n + (A.some(t => uy(w, t)) ? 1.6 : T.some(t => w.length < 4 ? t === w : uy(w, t)) ? 1 : 0), 0); };
    const P = new Map(ARAC.flatMap(([, l]) => l.map(r => [r, puan(r)]))), en = Math.max(...P.values());
    for (const [ad, l] of ARAC) {
      const uyan = l.filter(r => !yok && (!q.length || (P.get(r) >= 1 && P.get(r) > en - (q.length === 1 ? .65 : .5)))); if (!uyan.length) continue;
      const g = el("section", "agrup"); g.dataset.ton = ATON[ARAC.findIndex(r => r[0] === ad)]; g.append(el("h3", "", ad)); const u = el("div", "aliste");
      for (const [ik, a, s, , go, orn] of uyan) { const b = el("button", "asatir"), y = el("span", "ayazi"); y.append(el("b", "", a), el("small", "", s)); b.append(simge(ik), y); if (orn) { const m = resim(orn, 2); b.append(m); } b.onclick = () => orn ? ac(orn) : ask(go); u.append(b); }
      g.append(u); o.push(g);
    }
    if (!o.length) o.push(el("p", "mnote", "Böyle bir araç bulunamadı. Başka bir söz dene, örneğin: leke, renk, pasaport."));
    kutu.replaceChildren(...o);
  }

  /* Araçların adı ve açıklaması tek yerde, ARAC içinde durur; düzenleyici de buradan alır */
  const SOZ = { zemin: "Arkayı sil, bulanıklaştır ya da renk ve fotoğraf koy." };
  function adlar() {
    for (const [, l] of ARAC) for (const [k, ad, soz] of l) { if (/^(t:|#)/.test(k)) continue; SOZ[k] ||= soz; if (k !== "zemin") { document.querySelectorAll(`[data-tool=${k}] span`).forEach(s => s.textContent = ad); const p = document.querySelector(`[data-t=${k}]`); if (p) p.dataset.title = ad; } }
    document.querySelectorAll(".tlist [data-tool]").forEach(b => { const s = b.querySelector("span"); s.append(el("small", "", SOZ[b.dataset.tool] || "")); });
  }

  /* Bölümler */
  const yer = {}; let bolum = "kesfet";
  function goster(ad) {
    const m = document.querySelector(".mscroll"); yer[bolum] = m.scrollTop; if (ad === bolum) yer[ad] = 0; bolum = ad;
    document.querySelectorAll("[data-gor]").forEach(s => s.hidden = s.dataset.gor !== ad); document.querySelectorAll(".mnav [data-bolum]").forEach(b => b.dataset.bolum === ad ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
    if (ad === "araclar" && !$("aracListe").children.length) araclar(); if (ad === "isler") grid(); m.scrollTop = yer[ad] || 0;
  }

  /* Telefonun geri tuşu: açık olan her katman için geçmişte bir basamak durur, geri tuşu en üsttekini kapatır.
     Basamak dokunuş anında eklenir; tarayıcı, dokunuşsuz eklenen basamağı geri tuşunda atlar. */
  function geriTusu() {
    let ic = 0, atla = false, cik = false;
    const katmanlar = () => { const l = [];
      if (!cik && emanet()) l.push(() => { cik = true; toast("Kaydetmediğin iş var. Çıkmak için bir kez daha geri dön.", "İşlerime bak", () => { cik = false; goster("isler"); }); });
      if (bolum !== "kesfet") l.push(() => goster("kesfet"));
      if (!$("work").hidden) { l.push(() => $("goHome").click()); if (crop) l.push(() => $("cropCancel").click()); else if (tool && !$("thead").hidden) l.push(() => $("tback").click()); }
      for (const id of ["ornek", "info", "kurPen", "scan"]) if ($(id).open) l.push(() => $(id).close());
      const s = document.querySelector(".studio"); if (s) { l.push(() => s.querySelector("[data-close]").click()); const p = s.querySelector(".s-dlg:not([hidden]) [data-x]"), m = s.querySelector(".s-menu>div:not([hidden])"); if (p) l.push(() => p.click()); else if (m) l.push(() => m.previousSibling.click()); }
      return l; };
    const bak = () => { if (atla) return; const d = katmanlar().length; while (ic < d) history.pushState({ ic: ++ic }, ""); if (ic > d) { const n = ic - d; ic = d; atla = true; history.go(-n); } };
    addEventListener("popstate", e => { if (atla) { atla = false; bak(); return; } const h = e.state?.ic || 0; if (h >= ic) { ic = h; bak(); return; }
      const l = katmanlar(); for (let n = ic - h; n > 0 && l.length; n--) l.pop()(); ic = h; setTimeout(bak, 0); });
    if (history.state?.ic) history.replaceState(null, "");
    addEventListener("pointerdown", e => { if (!$("toast").contains(e.target)) cik = false; }, true); for (const t of ["pointerup", "keyup", "click"]) addEventListener(t, () => setTimeout(bak, 0), true); // yapılan ayar da korunacak iş sayılır
    const g = new MutationObserver(bak); for (const id of ["scan", "info", "kurPen", "ornek", "work", "thead", "cropbar"]) g.observe($(id), { attributes: true, attributeFilter: ["open", "hidden"] });
    document.querySelectorAll("[data-gor]").forEach(s => g.observe(s, { attributes: true, attributeFilter: ["hidden"] })); g.observe(document.body, { childList: true });
  }

  /* Uygulamayı indir: tarayıcı izin veriyorsa kurma penceresini açar, vermiyorsa o cihazın adımlarını yazar */
  function kurulum() {
    const d = $("kurPen"), b = $("uygIndir"), ua = navigator.userAgent, mod = matchMedia("(display-mode:standalone)"), telefon = ios || /Android/.test(ua); let istek = null;
    const icinde = /; wv\)|Instagram|FBA[NV]|TikTok|musical_ly|BytedanceWebview|Snapchat/.test(ua), mac = /Mac/.test(ua) && !ios && /Safari/.test(ua) && !/Chrome|Firefox/.test(ua), kuramaz = !telefon && /Firefox/.test(ua);
    const PAYLAS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14.500V3.500M8.500 7 12 3.500 15.500 7M8 10.500H6V20.500H18V10.500H16"/></svg>';
    const ADIM = icinde ? ["Bu ekranın köşesindeki üç noktaya dokun.", ios ? "“Safari'de aç” ya da “Tarayıcıda aç” seçeneğine dokun." : "“Chrome'da aç” ya da “Tarayıcıda aç” seçeneğine dokun.", "Açılan sayfada “Uygulamayı indir” düğmesine yeniden dokun."]
      : ios ? ["Paylaş düğmesine dokun " + PAYLAS + ". Göremezsen önce üç noktaya dokun.", "Listede aşağı in, “Ana Ekrana Ekle” seçeneğine dokun.", "Sağ üstteki “Ekle” düğmesine dokun."]
      : telefon ? ["Tarayıcının menüsünü aç (üç nokta ya da üç çizgi).", "“Uygulamayı yükle” ya da “Ana ekrana ekle” seçeneğine dokun.", "“Yükle” düğmesine dokun."]
      : mac ? ["Ekranın üstündeki “Dosya” menüsünü aç.", "“Dock'a Ekle” seçeneğine bas.", "“Ekle” düğmesine bas."]
      : kuramaz ? ["Linki kopyala.", "Chrome ya da Edge tarayıcısında aç.", "Orada “Uygulamayı indir” düğmesine bas."]
      : ["Tarayıcının sağ üstteki menüsünü aç.", "“Yükle” yazan satırı bul. Chrome'da kaydetme ve paylaşma, Edge'de uygulamalar bölümündedir.", "“Yükle” düğmesine bas."];
    const ciz = () => { b.hidden = mod.matches || navigator.standalone === true; $("kurAdim").hidden = $("kurNot").hidden = !!istek; $("kurYap").hidden = !istek; $("kurLink").hidden = !!istek || !(icinde || kuramaz);
      $("kurSoz").textContent = istek || !icinde ? "Kendi simgesiyle açılır, internetsiz de çalışır." : "Bu ekrandan kurulamıyor, önce tarayıcıda açman gerekiyor."; };
    const sor = async () => { const e = istek; istek = null; ciz(); try { await e.prompt(); } catch (x) { console.warn("kurulum", x); if (!d.open) d.showModal(); } }; // tarayıcı aynı izni bir kez kullandırır
    $("kurAdim").innerHTML = ADIM.map(a => "<li>" + a + "</li>").join(""); $("kurNot").textContent = "Daha önce kurduysan " + (telefon ? "ana ekranındaki" : "uygulamaların arasındaki") + " Last Touch simgesinden aç.";
    b.onclick = () => { if (istek) sor(); else { ciz(); d.showModal(); } }; $("kurYap").onclick = () => { d.close(); sor(); }; $("kurKapat").onclick = () => d.close();
    $("kurLink").onclick = async () => { const l = location.origin + location.pathname; try { await navigator.clipboard.writeText(l); toast("Link kopyalandı."); } catch { toast(l); } };
    addEventListener("beforeinstallprompt", e => { e.preventDefault(); istek = e; ciz(); });
    addEventListener("appinstalled", () => { istek = null; if (d.open) d.close(); ciz(); b.hidden = true; toast("Kuruldu. Artık " + (telefon ? "ana ekranından" : "uygulamalarının arasından") + " açabilirsin."); });
    mod.addEventListener?.("change", ciz); ciz();
  }

  /* Ayarlar: her satır gerçekten bir iş yapar, boş bağlantı konmaz */
  function ayarlar() {
    const d = $("info"), mb = n => n < 1048576 ? "1 MB'tan az" : (n / 1048576).toLocaleString("tr", { maximumFractionDigits: 0 }) + " MB";
    const olc = async () => {
      Depo.usage().then(u => $("ayYer").textContent = u.count ? u.count + " kayıt, " + mb(u.bytes) : "Henüz kayıt yok.").catch(() => $("ayYer").textContent = "Kayıtların okunamadı.");
      let n = 0, s = 0; try { for (const k of await caches.keys()) s = Math.max(s, +k.match(/^berrak-(\d+)$/)?.[1] || 0); if (await caches.has("modeller-1")) { const c = await caches.open("modeller-1"); for (const q of await c.keys()) n += (await (await c.match(q)).blob()).size; } } catch { /* gizli sekme */ }
      $("infoSize").textContent = n ? mb(n) + ". Gerektiğinde yeniden iner." : "İnmiş dosya yok."; $("infoDel").disabled = !n; $("aySurum").textContent = s ? "Last Touch, sürüm " + s : "Last Touch";
    };
    $("gear").onclick = () => { $("ayIndir").hidden = $("uygIndir").hidden; $("infoDel").disabled = true; $("ayYer").textContent = $("infoSize").textContent = "Bakılıyor"; d.showModal(); d.scrollTop = 0; olc(); };
    $("infoClose").onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close(); };
    $("ayIndir").onclick = () => { d.close(); $("uygIndir").click(); }; $("ayIsler").onclick = () => { d.close(); goster("isler"); };
    $("ayPaylas").onclick = async () => { if (navigator.share && matchMedia("(pointer:coarse)").matches) try { return await navigator.share({ title: "Last Touch", url: location.origin + location.pathname }); } catch (e) { if (e.name === "AbortError") return; } $("kurLink").click(); };
    $("infoDel").onclick = async () => { $("infoDel").disabled = true; await caches.delete("modeller-1").catch(() => {}); $("infoSize").textContent = "Silindi. Gerektiğinde yeniden iner."; };
  }

  function kur() {
    kurulum(); ayarlar();
    for (const [ik, a, , , go] of ARAC.at(-1)[1].slice(0, 4)) { const b = el("button"); b.append(simge(ik), el("span", "", a)); b.onclick = () => ask(go); $("vidler").append(b); }
    const kaydir = vitrin();
    for (const [i, [k, ad]] of KONU.entries()) { const b = el("button", "pill", ad); b.dataset.ton = KTON[i]; b.setAttribute("aria-pressed", k === ""); b.onclick = () => { konu = k; [...$("konular").children].forEach(q => q.setAttribute("aria-pressed", q === b)); duvar(); }; $("konular").append(b); }
    document.querySelectorAll(".mnav [data-bolum]").forEach(b => b.onclick = () => goster(b.dataset.bolum)); $("hepsiArac").onclick = () => goster("araclar"); $("senaAc").onclick = () => ac("sena");
    $("aracAra").oninput = e => { araclar(e.target.value); const n = $("aracListe").querySelectorAll("button").length; $("aracSay").textContent = !e.target.value.trim() ? "" : n === ARAC.reduce((t, [, l]) => t + l.length, 0) ? "Bütün araçlar. Ne yapmak istediğini yaz." : n ? n + " araç bulundu." : "Araç bulunamadı."; };
    for (const k of [$("vitrin"), $("ornekKiyas")]) { const s = k.querySelector("input"), oku = () => etiket(k, +s.value); s.addEventListener("input", oku); for (const t of ["pointerdown", "pointermove"]) k.addEventListener(t, oku); } $("ornekKapat").onclick = kapat; $("ornek").addEventListener("close", () => film(null)); $("ornek").onclick = e => { if (e.target === $("ornek")) kapat(); };
    $("ornekSec").onclick = () => ask(simdi.go); // dosya seçilince pencere kapanır, vazgeçerse örnekte kalır
    $("ornekKiyas").addEventListener("pointerdown", () => $("ornekKiyas").getAnimations().forEach(a => a.cancel())); $("ornekDene").onclick = () => dene(simdi);
    let n = 0; addEventListener("resize", () => { const y = innerWidth < 640 ? 2 : innerWidth < 1100 ? 3 : 4; if (y !== n && +$("cards").dataset.n !== y) duvar(); n = y; });
    geriTusu(); new MutationObserver(izKoy).observe($("name"), { childList: true });
    // Kayan yer çubukların altından geçer; çubuklar büyürse (iri yazı) baştaki ve sondaki pay da büyür
    const pay = new ResizeObserver(() => { const g = $("mhome"), y = q => document.querySelector(q).offsetHeight, m = y(".mtop"); if (!g.offsetHeight) return; for (const [a, v] of [["--ust", m || y(".mtop h1")], ["--alt", m ? y(".mnav") : 0]]) if (Math.abs(parseFloat(pay[a] ?? -1) - v) > .5) { pay[a] = v; g.style.setProperty(a, v + "px"); } }); for (const q of [".mtop", ".mtop h1", ".mnav"]) pay.observe(document.querySelector(q));
    (window.requestIdleCallback || (f => setTimeout(f, 1500)))(() => { if (!$("aracListe").children.length) araclar(); }, { timeout: 4000 }); // liste boşta hazırlanır, bölüm beklemeden açılır
    let kuruldu = false; const sonra = () => { if (!kuruldu) { kuruldu = true; duvar(); kaydir(); } }; // duvar ekranın altında kalır, ilk görüntüyü bekletmesin
    const goster2 = () => { document.body.classList.remove("ilk"); requestAnimationFrame(() => setTimeout(sonra, 0)); setTimeout(sonra, 300); }; // önce sayfanın altı çizilir, duvar ayrı işte kurulur
    requestAnimationFrame(() => setTimeout(goster2, 0)); setTimeout(goster2, 400);
  }
  return { kur, adlar, goster, ac, ORNEK, ORAN, ARAC, SOZ, get bolum() { return bolum; } };
})();
