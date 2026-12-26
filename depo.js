/* Last Touch deposu: biten fotoğraf ve videoları uygulamanın içinde (IndexedDB) saklar. */
const Depo = (() => {
  "use strict";
  const AD = "son-dokunus", SURUM = 1, BILGI = "bilgi", DOSYA = "dosya", ACMA_SURESI = 8000;
  const YOK = "Bu tarayıcı uygulamanın içine kaydetmeye izin vermiyor. Gizli sekmedeysen normal sekmede aç ya da dosyayı indir.";
  const YER = "Telefonunda yer kalmadı. Kayıtlı fotoğraflardan bazılarını sil.";
  const ACILMADI = "Kayıtların açılamadı. Uygulamayı kapatıp yeniden aç.";
  const BASKA = "Uygulama başka bir sekmede de açık. Onu kapatıp yeniden dene.";
  const ESKI = "Uygulama yenilendi. Kapatıp yeniden aç.";

  // Kullanıcıya gösterilecek hata; asıl sebep "cause" içinde durur
  const hata = (mesaj, sebep) => { const e = new Error(mesaj); e.depo = true; e.cause = sebep; return e; };
  const yerYok = e => !!e && (e.name === "QuotaExceededError" || e.code === 22);
  const cevir = (e, mesaj) => e && e.depo ? e : hata(yerYok(e) ? YER : mesaj, e);
  // Bağlantı kopunca görülen hatalar (iPhone arka plandan dönünce UnknownError verir)
  const kopuk = e => !!e && /^(InvalidStateError|UnknownError|AbortError|TransactionInactiveError)$/.test(e.name);

  let bag = null; // açık bağlantının sözü

  const birak = (soz, db) => {
    if (bag === soz) bag = null;
    if (db) try { db.close(); } catch (e) { /* zaten kapalı */ }
  };

  // İlk ihtiyaçta açılır, sonra aynı bağlantı kullanılır
  const ac = () => {
    if (bag) return bag;
    const soz = new Promise((tamam, ret) => {
      let idb = null, istek, bitti = false, engelli = false;
      try { idb = self.indexedDB; } catch (e) { /* çerezler kapalıysa erişim hata verir */ }
      if (!idb) return ret(hata(YOK));
      try { istek = idb.open(AD, SURUM); } catch (e) { return ret(hata(YOK, e)); }
      // Bazı iPhone'larda açma isteği hiç cevap vermez; sonsuza dek bekleme
      const sayac = setTimeout(() => son(hata(engelli ? BASKA : ACILMADI)), ACMA_SURESI);
      const son = e => { if (bitti) return; bitti = true; clearTimeout(sayac); ret(e); };
      istek.onupgradeneeded = () => {
        const db = istek.result;
        if (!db.objectStoreNames.contains(BILGI)) db.createObjectStore(BILGI, { keyPath: "id" });
        if (!db.objectStoreNames.contains(DOSYA)) db.createObjectStore(DOSYA);
      };
      istek.onblocked = () => { engelli = true; };
      istek.onerror = ev => {
        ev.preventDefault();
        const e = istek.error;
        son(e && e.name === "VersionError" ? hata(ESKI, e) : e && /^(SecurityError|NotSupportedError)$/.test(e.name) ? hata(YOK, e) : cevir(e, ACILMADI));
      };
      istek.onsuccess = () => {
        const db = istek.result;
        if (bitti) return db.close(); // geç kaldı, kimse beklemiyor
        bitti = true; clearTimeout(sayac);
        db.onclose = () => birak(soz);
        db.onversionchange = () => birak(soz, db); // başka sekme güncelliyor, yol ver
        tamam(db);
      };
    });
    bag = soz;
    soz.catch(() => birak(soz));
    return soz;
  };

  // Tek işlem: yalnızca hepsi diske yazılınca (oncomplete) biter
  const islem = (db, kip, is) => new Promise((tamam, ret) => {
    const tx = db.transaction([BILGI, DOSYA], kip, kip === "readwrite" ? { durability: "strict" } : undefined);
    const cikti = {};
    let ilk = null;
    // Geri çağrı içindeki hata yarım kayıt bırakmasın
    const koru = f => () => { try { f(); } catch (e) { ilk = ilk || e; try { tx.abort(); } catch (_) { /* zaten bitmiş */ } } };
    tx.oncomplete = () => tamam(cikti.deger);
    tx.onerror = ev => { ev.preventDefault(); ilk = ilk || (ev.target && ev.target.error); try { tx.abort(); } catch (_) { /* zaten bitmiş */ } };
    tx.onabort = () => ret(ilk || tx.error || new DOMException("İşlem yarıda kesildi", "AbortError"));
    koru(() => is(tx.objectStore(BILGI), tx.objectStore(DOSYA), cikti, koru))();
  });

  // Bağlantı kopmuşsa yeniden açıp bir kez daha dener
  const calistir = async (kip, is) => {
    for (let deneme = 0; ; deneme++) {
      const soz = ac(), db = await soz;
      try { return await islem(db, kip, is); }
      catch (e) {
        if (!kopuk(e)) throw e;
        birak(soz, db);
        if (deneme) throw e;
      }
    }
  };

  // Yazmalar sırayla gider: aynı kayıtta son çağrı kazanır, bellek şişmez
  let sira = Promise.resolve();
  const sirala = is => { const s = sira.then(is); sira = s.catch(() => {}); return s; };

  // Tarayıcıdan kayıtları kendiliğinden silmemesini bir kez iste, cevabı bekleme
  let istendi = false;
  const kaliciIste = () => {
    if (istendi) return;
    istendi = true;
    try { const s = navigator.storage && navigator.storage.persist && navigator.storage.persist(); if (s && s.catch) s.catch(() => {}); } catch (e) { /* desteklenmiyor */ }
  };

  const tampon = async blob => {
    try { return await (blob.arrayBuffer ? blob.arrayBuffer() : new Response(blob).arrayBuffer()); }
    catch (e) { throw hata("Dosya okunamadı. Fotoğrafı ya da videoyu yeniden açıp dene.", e); }
  };

  let sonZaman = 0;
  const save = async ({ id, blob, name, video, w, h, thumb } = {}) => {
    if (!(blob instanceof Blob) || !blob.size) throw hata("Kaydedilecek bir şey yok.");
    kaliciIste();
    const anahtar = id == null || id === "" ? Date.now().toString(36) + Math.random().toString(36).slice(2, 10) : String(id);
    const zaman = sonZaman = Math.max(Date.now(), sonZaman + 1); // art arda kayıtlarda sıra bozulmasın
    const tur = blob.type || "";
    const bilgi = {
      id: anahtar, name: String(name || blob.name || (video ? "video" : "fotograf")), video: !!video, w: +w || 0, h: +h || 0,
      thumb: typeof thumb === "string" ? thumb : "", size: blob.size, type: tur, created: zaman, updated: zaman, k2: 1
    };
    const yaz = veri => calistir("readwrite", (b, d, cikti, koru) => {
      const eski = b.get(anahtar);
      eski.onsuccess = koru(() => {
        d.put({ veri, type: tur }, anahtar);
        b.put(Object.assign({}, bilgi, eski.result ? { created: eski.result.created } : null));
      });
      cikti.deger = anahtar;
    });
    return sirala(async () => {
      try {
        try { return await yaz(blob); }
        catch (e) {
          // Eski iPhone Blob saklayamıyor: ham bayt olarak yaz
          if ((e && e.depo) || yerYok(e)) throw e;
          return await yaz(await tampon(blob));
        }
      } catch (e) { throw cevir(e, "Kaydedilemedi. Bir daha dene."); }
    });
  };

  const bilgiler = async () => {
    try { return await calistir("readonly", (b, d, cikti) => { const r = b.getAll(); r.onsuccess = () => { cikti.deger = r.result; }; }); }
    catch (e) { throw cevir(e, "Kayıtların okunamadı. Bir daha dene."); }
  };

  // En yeni kayıt başta; dosyaların kendisi okunmaz
  const list = async () => (await bilgiler()).sort((a, b) => b.updated - a.updated)
    .map(({ id, name, video, w, h, thumb, size, updated, k2 }) => ({ id, name, video, w, h, thumb, size, time: updated, eskiKapak: video && !k2 }));

  // Yalnızca küçük resmi değiştirir, dosyaya ve sıraya dokunmaz
  const kapak = (id, thumb) => sirala(async () => { // arada yeniden kaydedildiyse yenisine dokunmaz
    try { return await calistir("readwrite", (b, d, cikti, koru) => { const r = b.get(String(id)); r.onsuccess = koru(() => { if (r.result && !r.result.k2) { b.put({ ...r.result, thumb, k2: 1 }); cikti.deger = true; } }); }); }
    catch (e) { throw cevir(e, "Kaydedilemedi. Bir daha dene."); }
  });

  const file = async id => {
    let r;
    try {
      r = await calistir("readonly", (b, d, cikti) => {
        const x = b.get(String(id)), y = d.get(String(id));
        y.onsuccess = () => { cikti.deger = { bilgi: x.result, dosya: y.result }; };
      });
    } catch (e) { throw cevir(e, "Kayıt açılamadı. Bir daha dene."); }
    if (!r.bilgi || !r.dosya) throw hata("Bu kayıt bulunamadı. Silinmiş olabilir.");
    return new File([r.dosya.veri], r.bilgi.name, { type: r.dosya.type, lastModified: r.bilgi.updated });
  };

  const remove = id => sirala(async () => {
    try { await calistir("readwrite", (b, d) => { b.delete(String(id)); d.delete(String(id)); }); }
    catch (e) { throw cevir(e, "Silinemedi. Bir daha dene."); }
  });

  const usage = async () => { const l = await bilgiler(); return { count: l.length, bytes: l.reduce((t, x) => t + x.size, 0) }; };

  return { save, list, file, remove, usage, kapak };
})();

/* Yarım kalan iş: kaydedilmemiş fotoğraf ve ayarları, telefon uygulamayı kapatırsa kaybolmasın diye ayrı bir depoda durur.
   Kaydedilince ya da kapatılınca silinir. Hiçbir hata kişiye gösterilmez, asıl kayıtlara dokunmaz. */
const Yarim = (() => {
  "use strict";
  let bag = null;
  const ac = () => bag ||= new Promise((ok, no) => {
    const r = indexedDB.open("last-touch-yarim", 1), s = setTimeout(() => no(new Error("yarım deposu açılmadı")), 8000);
    r.onupgradeneeded = () => { r.result.createObjectStore("bilgi", { keyPath: "id" }); r.result.createObjectStore("dosya"); };
    r.onerror = () => { clearTimeout(s); no(r.error); };
    r.onsuccess = () => { clearTimeout(s); const d = r.result; d.onclose = () => bag = null; d.onversionchange = () => { d.close(); bag = null; }; ok(d); };
  }).catch(e => { bag = null; throw e; });
  // Bağlantı kopmuşsa (iPhone arka plandan dönünce olur) bir kez yeniden açıp dener
  const islem = async (kip, is, son) => { const db = await ac(); try { return await bir(db, kip, is); } catch (e) { if (son || /^(QuotaExceededError|DataCloneError)$/.test(e?.name)) throw e; bag = null; try { db.close(); } catch { /* zaten kapalı */ } return islem(kip, is, true); } };
  const bir = (db, kip, is) => new Promise((ok, no) => { const t = db.transaction(["bilgi", "dosya"], kip), c = {}; t.oncomplete = () => ok(c.r?.result); t.onabort = () => no(t.error); try { c.r = is(t.objectStore("bilgi"), t.objectStore("dosya")); } catch (e) { no(e); try { t.abort(); } catch { /* zaten bitmiş */ } } }); // yarım yazılan bilgi dosyasız kalmasın
  // dosyalar: { ana, zemin }; yalnızca değişince verilir. Eski iPhone Blob saklayamazsa ham bayt yazılır
  const yaz = async (bilgi, dosyalar) => {
    const koy = d => islem("readwrite", (b, f) => { b.put(bilgi); if (d) f.put(d, bilgi.id); });
    try { await koy(dosyalar); } catch (e) { if (!dosyalar || e?.name === "QuotaExceededError") throw e; await koy({ ana: await dosyalar.ana.arrayBuffer(), zemin: dosyalar.zemin && await dosyalar.zemin.arrayBuffer() }); }
  };
  return { yaz, liste: () => islem("readonly", b => b.getAll()), dosya: id => islem("readonly", (b, f) => f.get(id)), sil: id => islem("readwrite", (b, f) => { b.delete(id); f.delete(id); }) };
})();
