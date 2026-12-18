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

// Nombor tertinggi bagi BIB berprefix sama (0 jika tiada) — asas kaunter tempahBib
export function nomborBibTertinggi(existing = [], prefix = '') {
  const p = String(prefix || '').toUpperCase()
  let maks = 0
  existing.forEach(b => {
    const s = String(b || '').toUpperCase()
    if (!s.startsWith(p)) return
    const rest = s.slice(p.length)
    if (!/^\d+$/.test(rest)) return
    const n = parseInt(rest, 10)
    if (n > maks) maks = n
  })
  return maks
}

// `bilangan` BIB berturutan selepas nombor `dari` (cth dari 7 → MRH008, MRH009)
export function janaBibBerturut(prefix = '', format = 3, dari = 0, bilangan = 1) {
  const p = String(prefix || '').toUpperCase()
  return Array.from({ length: bilangan }, (_, i) => p + String(dari + i + 1).padStart(Number(format) || 3, '0'))
}

// Prefix BIB bertindih antara sekolah/rumah (B4) — prefix mesti unik SELURUH tenant
// kerana noBib ialah identiti murid dalam heat/keputusan. Pulang [{ prefix, sekolah: [..] }]
export function prefixBertindih(sekolahList = []) {
  const peta = {}
  sekolahList.forEach(s => {
    const p = String(s.bibPrefix || '').trim().toUpperCase()
    if (!p) return
    ;(peta[p] = peta[p] || []).push(s)
  })
  return Object.entries(peta).filter(([, v]) => v.length > 1).map(([prefix, sekolah]) => ({ prefix, sekolah }))
}

// B4 import sekolah: prefix bertindih dengan sekolah/rumah LAIN selepas import (fail + sedia
// ada; kod sama = ditimpa nilai fail). rows: [{ kod, prefix }]. Pulang mesej ikut indeks ('' = OK)
export function ralatPrefixImport(rows = [], sedia = []) {
  const up = v => String(v || '').trim().toUpperCase()
  const akhir = {}
  sedia.forEach(s => { const kod = up(s.kodSekolah || s.id); if (kod) akhir[kod] = up(s.bibPrefix) })
  rows.forEach(r => { if (up(r.kod)) akhir[up(r.kod)] = up(r.prefix) })
  return rows.map(r => {
    const kod = up(r.kod), p = up(r.prefix)
    if (!kod || !p) return ''
    const lain = Object.entries(akhir).filter(([k, v]) => k !== kod && v === p).map(([k]) => k)
    return lain.length ? `bibPrefix "${p}" sudah digunakan oleh ${lain.join(', ')}` : ''
  })
}
