import { telefonTemizle, telefonYaz, haritaAdresi, adimlar } from './tarif.js';

const $ = (id) => document.getElementById(id);
const ANAHTAR = 'alo-cenap';

function oku() {
  try {
    const v = JSON.parse(localStorage.getItem(ANAHTAR));
    return { telefon: v.telefon ?? '', tarif: v.tarif ?? '', konum: v.konum ?? '' };
  } catch { return { telefon: '', tarif: '', konum: '' }; }
}

function goster() {
  const { telefon, tarif, konum } = oku();
  $('ara').hidden = !telefon;
  $('numara-ekle').hidden = !!telefon;
  if (telefon) $('ara').href = 'tel:' + telefon;
  $('numara').textContent = telefonYaz(telefon);

  const liste = adimlar(tarif);
  $('yol').hidden = !liste.length;
  $('bos').hidden = !!liste.length;
  $('yol').replaceChildren(...liste.map((yazi) => {
    const li = document.createElement('li');
    li.textContent = yazi;
    return li;
  }));

  const adres = haritaAdresi(konum);
  $('harita').hidden = !adres;
  if (adres) $('harita').href = adres;
}

function hataYaz(alan, mesaj) {
  $('h-' + alan).textContent = mesaj;
  $('f-' + alan).setAttribute('aria-invalid', String(!!mesaj));
}

function formuAc(odak) {
  const v = oku();
  $('f-telefon').value = telefonYaz(v.telefon);
  $('f-tarif').value = v.tarif;
  $('f-konum').value = v.konum;
  hataYaz('telefon', '');
  hataYaz('konum', '');
  $('ana').hidden = true;
  $('form').hidden = false;
  scrollTo(0, 0);
  odak.focus();
}

function formuKapat() {
  $('form').hidden = true;
  $('ana').hidden = false;
  goster();
  scrollTo(0, 0);
  $('duzenle').focus();
}

$('duzenle').onclick = () => formuAc($('form').querySelector('h1'));
$('numara-ekle').onclick = () => formuAc($('f-telefon'));
$('vazgec').onclick = formuKapat;

$('form').onsubmit = (e) => {
  e.preventDefault();
  const hamTel = $('f-telefon').value.trim();
  const telefon = telefonTemizle(hamTel);
  const konum = $('f-konum').value.trim();
  const telHata = hamTel && !telefon;
  const konumHata = konum && !haritaAdresi(konum);
  hataYaz('telefon', telHata ? 'Numara eksik ya da hatalı. Örnek: 05xx xxx xx xx' : '');
  hataYaz('konum', konumHata ? 'Bu bir harita bağlantısı değil. Google, Apple ya da Yandex Haritalar bağlantısı yapıştır veya adresi yaz.' : '');
  if (telHata || konumHata) return $(telHata ? 'f-telefon' : 'f-konum').focus();
  try {
    localStorage.setItem(ANAHTAR, JSON.stringify({ telefon, tarif: $('f-tarif').value.trim(), konum }));
  } catch {
    return hataYaz('konum', 'Kaydedilemedi. Tarayıcı bu sitenin veri saklamasına izin vermiyor.');
  }
  formuKapat();
};

goster();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
