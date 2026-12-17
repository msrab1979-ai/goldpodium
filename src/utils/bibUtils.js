/**
 * bibUtils — nombor BIB automatik bila kejohanan tidak pakai BIB dada (kej.pakaiBib === false).
 * noBib tetap WAJIB wujud sebagai kunci dalaman heat/keputusan — cuma pengguna tidak isi.
 * Format sama dengan BIB biasa: prefix sekolah/rumah + nombor berpad (cth MRH001).
 */

// Nombor seterusnya selepas BIB tertinggi berprefix sama (minimum `mula`)
export function bibSeterusnya(existing = [], prefix = '', format = 3, mula = 1) {
  const p = String(prefix || '').toUpperCase()
  let maks = Number(mula) - 1
  existing.forEach(b => {
    const s = String(b || '').toUpperCase()
    if (!s.startsWith(p)) return
    const n = parseInt(s.slice(p.length), 10)
    if (!isNaN(n) && n > maks) maks = n
  })
  return p + String(maks + 1).padStart(Number(format) || 3, '0')
}

// Prefix BIB sekolah; tiada prefix → kod sekolah + '-' supaya unik merentas sekolah
export function prefixBib(sekolahData, kodSekolah) {
  return (sekolahData?.bibPrefix || (kodSekolah ? `${kodSekolah}-` : '')).toUpperCase()
}
