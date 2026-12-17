/**
 * hadAcaraUtils — had penyertaan acara, dikongsi validasiPendaftaran + PengurusDashboard.
 *
 * Individu vs kumpulan ikut `acara.isIndividu`; acara lama tanpa medan →
 * relay = kumpulan (corak KOAM `acaraIsKumpulan`). Dulu GP kira `undefined` =
 * individu, jadi relay lama tersalah masuk poket individu.
 *
 * Relay: had sekolah = pasukan × (saiz + simpanan).
 *   pasukan  = acara.hadAtletPerSekolah (makna lama dikekalkan)
 *   saiz     = acara.saizPasukan     → kategori.saizPasukan     → 4
 *   simpanan = acara.simpananPasukan → kategori.simpananPasukan → 0
 * Relay Terbuka: kategori dipilih dari kategoriTerbuka (kosong = semua), ambil
 * yang memberi had terbesar — dulu GP ambil kategori pertama koleksi (rawak).
 */

export function acaraIsKumpulan(acara) {
  if (!acara) return false
  return acara.isIndividu === false || (acara.isIndividu == null && acara.jenisAcara === 'relay')
}

function saizKat(k) {
  return (Number(k?.saizPasukan) || 4) + Math.max(0, Number(k?.simpananPasukan) || 0)
}

export function katRelay(acara, kategoriList = []) {
  if (!acara) return null
  const terbuka = acara.isTerbuka || acara.kategoriKod === 'TERBUKA'
  if (!terbuka) {
    return kategoriList.find(k => (k.kod || k.id) === acara.kategoriKod) || kategoriList[0] || null
  }
  const senarai = (acara.kategoriTerbuka || []).length > 0
    ? kategoriList.filter(k => acara.kategoriTerbuka.includes(k.kod || k.id))
    : kategoriList
  return senarai.reduce((best, k) => (!best || saizKat(k) > saizKat(best) ? k : best), null)
    || kategoriList[0] || null
}

// { saiz, simpanan, had (pasukan), total } — total = had atlet sekolah untuk acara relay
export function hadRelay(acara, kategoriList = []) {
  const kat      = katRelay(acara, kategoriList)
  const saiz     = Number(acara?.saizPasukan) || Number(kat?.saizPasukan) || 4
  const simpanan = Math.max(0, Number(acara?.simpananPasukan ?? kat?.simpananPasukan) || 0)
  const had      = Number(acara?.hadAtletPerSekolah) || 1
  return { saiz, simpanan, had, total: had * (saiz + simpanan) }
}

// Bilangan atlet yang sah untuk satu pasukan: saiz hingga saiz + simpanan
export function sahSaizPasukan(n, info) {
  return n >= info.saiz && n <= info.saiz + info.simpanan
}

export function teksSaizPasukan(info) {
  return info.simpanan > 0 ? `${info.saiz}–${info.saiz + info.simpanan}` : `${info.saiz}`
}

// ─── Kuota jantina acara campuran (acara.kuotaJantina = { L, P }) ─────────────
// Individu: MAKS L / P setiap sekolah (sediaAda + dipilih).
// Relay:    SEKURANG-KURANGNYA L / P dalam setiap pasukan (dipilih sahaja).
// Tiada kuotaJantina = bebas (tingkah laku asal). Pulang mesej ralat atau null.
const labelJ = { L: 'lelaki', P: 'perempuan' }

export function semakKuotaJantina(acara, { sediaAda = [], dipilih = [] } = {}, unit = 'sekolah') {
  const k = acara?.kuotaJantina
  if (!k) return null
  const kira = (list, j) => list.filter(x => x === j).length
  if (acaraIsKumpulan(acara)) {
    const kurang = ['L', 'P'].filter(j => Number(k[j]) > 0 && kira(dipilih, j) < Number(k[j]))
    return kurang.length ? `Setiap pasukan perlu sekurang-kurangnya ${Number(k.L) || 0} lelaki + ${Number(k.P) || 0} perempuan.` : null
  }
  for (const j of ['L', 'P']) {
    if (k[j] == null || k[j] === '') continue
    const jumlah = kira(sediaAda, j) + kira(dipilih, j)
    if (jumlah > Number(k[j])) return `Kuota ${labelJ[j]} penuh — maks ${Number(k[j])} ${labelJ[j]} setiap ${unit} untuk acara ini.`
  }
  return null
}

export function teksKuotaJantina(acara) {
  const k = acara?.kuotaJantina
  if (!k) return ''
  return `${Number(k.L) || 0} L + ${Number(k.P) || 0} P${acaraIsKumpulan(acara) ? ' setiap pasukan' : ''}`
}
