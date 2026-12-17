/**
 * terbukaUtils — acara Terbuka dipilih ikut jantina × kumpulan umur (PanelTerbuka).
 *
 * Admin pilih jantina (L / P / gabung) + umur (B12, B11, … atau BD12 untuk PPKI);
 * kod kategori dikira di sini. Data ditulis SAMA seperti dulu: kategoriKod 'TERBUKA'
 * + kategoriTerbuka[] — PP/validasi/StartList tidak berubah.
 *
 * Kelayakan PP = kategori TERENDAH atlet mesti dalam kategoriTerbuka
 * (senaraiKategoriLayak). Jadi pilih B12 sahaja ≠ "bawah 12" — atlet B10 tak masuk.
 */

import { kumpulanKategori } from './pembinaAcaraUtils'

export { kumpulanKategori }

const kodKat = k => k.kod || k.id

export function isGabung(jantina) {
  return jantina === 'C' || jantina === 'Campuran' || jantina === 'campuran'
}

export function labelJantina(jantina) {
  return isGabung(jantina) ? 'Campuran' : jantina === 'P' ? 'Perempuan' : 'Lelaki'
}

// Kod kategori satu kumpulan untuk jantina acara. Kategori tanpa jantina (U) sentiasa masuk.
export function kodKumpulan(g, jantina) {
  const js = isGabung(jantina) ? ['L', 'P', 'U'] : [jantina, 'U']
  return js.map(j => g[j]).filter(Boolean).map(kodKat)
}

// Kunci kumpulan yang ada sekurang-kurangnya satu kod dalam kategoriTerbuka
export function kumpulanDipilih(kumpulan, katTerbuka = []) {
  return kumpulan
    .filter(g => ['L', 'P', 'U'].some(j => g[j] && katTerbuka.includes(kodKat(g[j]))))
    .map(g => g.kunci)
}

// Kod kategori dari kumpulan dipilih, ikut susunan kumpulan
export function kodDariKumpulan(kumpulan, kunciList, jantina) {
  return kumpulan.filter(g => kunciList.includes(g.kunci)).flatMap(g => kodKumpulan(g, jantina))
}

// Boleh dipapar dalam mod mudah? (kategoriTerbuka = tepat jantina × kumpulan dipilih)
// Senarai kosong = acara baru / tetapan lama "semua" — mod mudah.
export function bolehMudah(kumpulan, katTerbuka = [], jantina) {
  if (katTerbuka.length === 0) return true
  const jangka = kodDariKumpulan(kumpulan, kumpulanDipilih(kumpulan, katTerbuka), jantina)
  return jangka.length === katTerbuka.length && jangka.every(k => katTerbuka.includes(k))
}

// Label kelas — format sama seperti Pembina Acara: "Lelaki B12/B11/B10"
export function kelasTerbuka(kumpulan, katTerbuka = [], jantina) {
  const label = kumpulan.filter(g => kumpulanDipilih(kumpulan, katTerbuka).includes(g.kunci)).map(g => g.label)
  return `${labelJantina(jantina)} ${label.length ? label.join('/') : 'Terbuka'}`
}

// kuotaJantina untuk ditulis — hanya acara Terbuka campuran dengan sekurang-kurangnya satu nilai
export function kuotaUntukSimpan(isTerbuka, jantina, kuota) {
  if (!isTerbuka || !isGabung(jantina) || !kuota) return null
  const ada = v => v !== '' && v != null
  if (!ada(kuota.L) && !ada(kuota.P)) return null
  return { L: Number(kuota.L) || 0, P: Number(kuota.P) || 0 }
}
