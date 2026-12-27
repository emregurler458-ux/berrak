// Telefon, harita ve tarif metni için saf işlevler.

/** Numarayı aranabilir hâle getirir; geçersizse '' döner. */
export function telefonTemizle(ham) {
  const s = String(ham ?? '').trim();
  if (!s || /[^\d\s()+.\-/]/.test(s)) return '';
  const rakam = s.replace(/\D/g, '');
  if (s.lastIndexOf('+') > 0 || rakam.length < 10 || rakam.length > 15) return '';
  return (s.startsWith('+') ? '+' : '') + rakam;
}

/** 05321234567 → 0532 123 45 67. Tanımadığı biçime dokunmaz. */
export function telefonYaz(tel) {
  const m = /^(\+90|0)?(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(tel);
  if (!m) return tel;
  return `${m[1] === '+90' ? '+90 ' : '0'}${m[2]} ${m[3]} ${m[4]} ${m[5]}`;
}

function haritaMi(url) {
  const h = url.hostname.replace(/^www\./, '');
  if (h === 'maps.app.goo.gl' || h === 'maps.apple.com' || h === 'maps.apple') return true;
  if (h === 'goo.gl') return url.pathname.startsWith('/maps');
  if (/^maps\.google\.(com|com\.tr)$/.test(h)) return true;
  if (/^(google|yandex)\.(com|com\.tr)$/.test(h)) return /^\/(maps|harita)/.test(url.pathname);
  return false;
}

/** Adres, koordinat ya da harita bağlantısını açılacak adrese çevirir; geçersizse null. */
export function haritaAdresi(konum) {
  const s = String(konum ?? '').trim();
  if (!s) return null;
  if (/^[a-z][a-z\d+.-]*:/i.test(s) && !/\s/.test(s)) {
    try {
      const url = new URL(s);
      return url.protocol === 'https:' && haritaMi(url) ? url.href : null;
    } catch { return null; }
  }
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s);
}

/** Her satır bir adım; boş satırlar ve baştaki "1." / "-" işaretleri atılır. */
export function adimlar(metin) {
  return String(metin ?? '').split('\n')
    .map((s) => s.trim().replace(/^(\d{1,2}[.)]|[-•*])\s+/, ''))
    .filter(Boolean);
}
