/**
 * pembinaAcaraUtils — logik Pembina Acara (matriks acara × kumpulan umur).
 *
 * Satu tanda dalam matriks = acara Lelaki + Perempuan untuk kumpulan umur itu.
 * Jantina acara diambil dari kategori (jantinaKategori) — bukan dipilih manual,
 * jadi tiada lagi acara `jantina:'L'` dengan kategori perempuan (kes 123C).
 *
 * Corak (admin pilih): 'tf' Terus Final · 'sf' Saringan → Final · 'qf' Saringan → Separuh → Final.
 * Rantaian dicipta serentak, sama bentuk seperti AddAcaraRow + createNextAcara:
 *   sf: saringan_sf  → akhir (parentAcaraId = saringan)
 *   qf: saringan_qf  → separuh_akhir (parent QF, adaHeat) → akhir (parent SF)
 *
 * Acara sendiri (campuran / beberapa kumpulan) → Terbuka: kategoriKod 'TERBUKA' +
 * kategoriTerbuka. Campuran dengan kategori L12 akan singkir atlet P di skrin PP,
 * sebab itu campuran SENTIASA dijadikan Terbuka.
 */

import { jantinaKategori } from './kategoriUtils'

export const TEMPLAT_LALAI = {
  SR: ['80M', '100M', '200M', '4 x 100M', 'Lompat Jauh', 'Lompat Tinggi', 'Lontar Peluru', 'Lontar Bola'],
  SM: ['100M', '200M', '400M', '800M', '1500M', '4 x 100M', '4 x 400M', 'Lompat Jauh', 'Lompat Tinggi',
    'Lompat Kijang', 'Lontar Peluru', 'Lempar Cakera', 'Rejam Lembing'],
}

export const CORAK = [
  { value: 'tf', label: 'Terus Final' },
  { value: 'sf', label: 'Saringan → Final' },
  { value: 'qf', label: 'Saringan → Separuh → Final' },
]

export function jenisDariNama(nama) {
  const n = (nama || '').toLowerCase()
  if (/\d\s*x\s*\d|4\s*x/.test(n)) return 'relay'
  if (/jalan kaki|3000|5000|1500|800/.test(n)) return 'mass_start'
  if (/lompat jauh|lompat kijang|lompat tinggi/.test(n)) return 'padang_lompat'
  if (/lontar|lempar|rejam|peluru|cakera|lembing/.test(n)) return 'padang_balin'
  return 'lorong'
}

export function windDariNama(nama) {
  return /100\s*m|200\s*m|lompat jauh|lompat kijang/.test((nama || '').toLowerCase())
}

export function jenisLorongDariNama(nama) {
  const n = (nama || '').toLowerCase()
  if (/\d\s*x\s*\d|relay/.test(n)) return 'selekoh'
  if (/\b200\s*m/.test(n)) return 'dua_ratus'
  if (/\b400|\b800|\b1500|\b3000|\b5000/.test(n)) return 'selekoh'
  return 'lurus'
}

// Kunci pasangan L/P: 'L12'/'P12' → '12' · 'L-THN6'/'P-THN6' → 'THN6' · 'BDL12'/'BDP12' → 'BD12'
export function kunciPasangan(k) {
  const kod = String(k.kod || k.id || '')
  const j = jantinaKategori(k)
  if (!j) return kod
  const tengah = kod.replace(new RegExp(`${j}(\\d)`), '$1')
  if (tengah !== kod) return tengah
  return kod.startsWith(j) ? kod.slice(1).replace(/^-/, '') : kod
}

export function labelKumpulan(kunci) {
  if (/^\d+$/.test(kunci)) return `B${kunci}`
  const thn = kunci.match(/^THN(\d+)$/)
  if (thn) return `Thn ${thn[1]}`
  const t = kunci.match(/^T(\d+)$/)
  if (t) return `Ting ${t[1]}`
  return kunci
}

// Kumpulan umur dari kategori, umur tertua dulu: [{ kunci, label, umurHad, L, P, U }]
export function kumpulanKategori(kategoriList = []) {
  const map = {}
  kategoriList.filter(k => k.isAktif !== false).forEach(k => {
    const kunci = kunciPasangan(k)
    if (!map[kunci]) map[kunci] = { kunci, label: labelKumpulan(kunci), umurHad: Number(k.umurHad) || 0, L: null, P: null, U: null, urutan: Number(k.urutan) || 99 }
    const j = jantinaKategori(k) || 'U'
    map[kunci][j] = k
    map[kunci].urutan = Math.min(map[kunci].urutan, Number(k.urutan) || 99)
  })
  return Object.values(map).sort((a, b) => b.umurHad - a.umurHad || a.urutan - b.urutan)
}

export function templatUntuk(kumpulan) {
  const umur = kumpulan.map(g => g.umurHad).filter(Boolean)
  return umur.length && umur.every(u => u >= 13) ? 'SM' : 'SR'
}

const kodKat = k => k.kod || k.id

// kumpulan: true → acara pasukan (jenisAcara 'relay' — aliran pasukan PP/StartList/keputusan),
// false → individu walaupun nama seperti relay, undefined → teka dari nama
function jenisAcaraDari(nama, kumpulan) {
  const auto = jenisDariNama(nama)
  if (kumpulan === true) return 'relay'
  if (kumpulan === false && auto === 'relay') return 'lorong'
  return auto
}

function asasDoc({ nama, kelas, jantina, kategoriKod, had, kejDefaultLorong, terbuka = null, kumpulan }) {
  const jenisAcara = jenisAcaraDari(nama, kumpulan)
  const isPadang   = ['padang_lompat', 'padang_balin'].includes(jenisAcara)
  const isRelay    = jenisAcara === 'relay'
  const adaLorong  = ['lorong', 'relay'].includes(jenisAcara)
  return {
    namaAcara: `${nama} ${kelas}`.trim(),
    namaAcaraPendek: nama,
    kelas, jantina, kategoriKod,
    jenisAcara,
    isIndividu: !isRelay,
    isLompatTinggi: /lompat tinggi/i.test(nama),
    tarikhAcara: '', masa: '',
    lokasi: isPadang ? 'Padang A' : 'Trek Utama',
    sesi: 'Pagi',
    isWindReading: windDariNama(nama),
    adaHandTiming: false,
    unitUkuran: isPadang ? 'm' : 's',
    bilanganLorong: isPadang ? null : kejDefaultLorong,
    jenisLorong: adaLorong ? jenisLorongDariNama(nama) : null,
    bilanganFinalis: 8,
    bilanganCubaan: isPadang ? 6 : 0,
    hadAtletPerSekolah: isRelay ? had.pasukan : had.atlet,
    ...(isRelay ? { saizPasukan: had.saiz, simpananPasukan: had.simpanan } : {}),
    isTerbuka: !!terbuka,
    kategoriTerbuka: terbuka || [],
    statusAcara: 'akan_datang',
    isAktif: true,
  }
}

/**
 * Bina semua doc acara. Nombor berturutan dari `mula`: acara utama dulu (ikut susunan
 * baris → kumpulan → L, P), kemudian Separuh Akhir, kemudian Final — Jadual (P3) susun semula.
 *
 * baris:   [{ nama, corak, tanda: string[] (kunci kumpulan),
 *             mod?: 'ikut' (lalai) | 'terbuka', jantina?: 'LP' (lalai) | 'L' | 'P' | 'C',
 *             kumpulan?: boolean (acara pasukan; tiada = teka dari nama),
 *             had?: { atlet, pasukan, saiz, simpanan } (menimpa had global), kuotaJantina?: {L,P} }]
 *   ikut    — setiap umur acara sendiri; LP = L + P (+ kategori tanpa jantina), C = satu acara campuran setiap umur
 *   terbuka — umur ditanda digabung: satu acara setiap jantina (LP = dua acara L dan P)
 * sendiri: [{ nama, jantina: 'L'|'P'|'C', kumpulan: string[], corak, kuotaJantina: null|{L,P} }]
 * had:     { atlet, pasukan, saiz, simpanan }
 * Pulang:  [{ id, data }]
 */
export function binaDocAcara({ baris = [], sendiri = [], kumpulan = [], had, kejDefaultLorong = 8, mula = 101 }) {
  const gMap = Object.fromEntries(kumpulan.map(g => [g.kunci, g]))
  const utama = []   // { data, corak }

  // Acara gabungan / campuran → Terbuka (lebih dari satu kategori), satu kategori → acara biasa
  function tolakSendiri(s, hadS) {
    const nama = (s.nama || '').trim()
    const gs = (s.kumpulan || []).map(kc => gMap[kc]).filter(Boolean)
    if (!nama || gs.length === 0) return
    const jantinaList = s.jantina === 'C' ? ['L', 'P', 'U'] : [s.jantina, 'U']
    const kats = gs.flatMap(g => jantinaList.map(j => g[j]).filter(Boolean))
    if (kats.length === 0) return
    const kumpulanLabel = gs.map(g => g.label).join('/')
    const jantinaLabel = s.jantina === 'C' ? 'Campuran' : s.jantina === 'L' ? 'Lelaki' : 'Perempuan'
    const terbuka = s.jantina === 'C' || kats.length > 1
    const data = terbuka
      ? asasDoc({ nama, kelas: `${jantinaLabel} ${kumpulanLabel}`, jantina: s.jantina, kategoriKod: 'TERBUKA', had: hadS, kejDefaultLorong, terbuka: kats.map(kodKat), kumpulan: s.kumpulanAcara })
      : asasDoc({ nama, kelas: kats[0].label || kodKat(kats[0]), jantina: s.jantina, kategoriKod: kodKat(kats[0]), had: hadS, kejDefaultLorong, kumpulan: s.kumpulanAcara })
    if (s.jantina === 'C' && s.kuotaJantina) data.kuotaJantina = { L: Number(s.kuotaJantina.L) || 0, P: Number(s.kuotaJantina.P) || 0 }
    utama.push({ corak: s.corak || 'tf', data })
  }

  baris.forEach(r => {
    const nama = (r.nama || '').trim()
    if (!nama) return
    const jr = r.jantina || 'LP'
    const hadR = r.had ? { ...had, ...r.had } : had
    const corak = r.corak || 'tf'
    const tanda = r.tanda || []
    if (r.mod === 'terbuka') {
      const kc = kumpulan.filter(g => tanda.includes(g.kunci)).map(g => g.kunci)
      ;(jr === 'LP' ? ['L', 'P'] : [jr]).forEach(j =>
        tolakSendiri({ nama, jantina: j, kumpulan: kc, corak, kuotaJantina: r.kuotaJantina, kumpulanAcara: r.kumpulan }, hadR))
      return
    }
    kumpulan.forEach(g => {
      if (!tanda.includes(g.kunci)) return
      if (jr === 'C') return tolakSendiri({ nama, jantina: 'C', kumpulan: [g.kunci], corak, kuotaJantina: r.kuotaJantina, kumpulanAcara: r.kumpulan }, hadR)
      ;(jr === 'LP' ? ['L', 'P', 'U'] : [jr]).forEach(j => {
        const k = g[j]
        if (!k) return
        utama.push({
          corak,
          data: asasDoc({ nama, kelas: k.label || kodKat(k), jantina: j === 'U' ? 'C' : j, kategoriKod: kodKat(k), had: hadR, kejDefaultLorong, kumpulan: r.kumpulan }),
        })
      })
    })
  })

  sendiri.forEach(s => tolakSendiri(s, had))

  let no = mula
  const hasil = []
  const peringkatUtama = { tf: 'akhir', sf: 'saringan_sf', qf: 'saringan_qf' }
  utama.forEach(u => {
    u.id = String(no++)
    hasil.push({ id: u.id, data: { ...u.data, noAcara: u.id, aceraId: u.id, peringkat: peringkatUtama[u.corak] || 'akhir',
      parentAcaraId: null, adaHeat: u.corak !== 'tf' } })
  })
  utama.filter(u => u.corak === 'qf').forEach(u => {
    u.sfId = String(no++)
    hasil.push({ id: u.sfId, data: { ...u.data, noAcara: u.sfId, aceraId: u.sfId, peringkat: 'separuh_akhir',
      parentAcaraId: u.id, adaHeat: true } })
  })
  utama.filter(u => u.corak !== 'tf').forEach(u => {
    const fId = String(no++)
    hasil.push({ id: fId, data: { ...u.data, noAcara: fId, aceraId: fId, peringkat: 'akhir',
      parentAcaraId: u.corak === 'qf' ? u.sfId : u.id, adaHeat: false } })
  })
  return hasil
}
