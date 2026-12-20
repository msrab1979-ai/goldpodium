/**
 * kelasUtils — kelas murid (cth "4 Intel") untuk mod Rumah Sukan.
 *
 * Disimpan pada `atlet.kelas` + disalin ke `pendaftaran.kelas`. PAPARAN sahaja —
 * doc heat TIDAK diubah; start list PDF + skrin pencatat cari kelas melalui
 * peta noBib (pendaftaran) → idAtlet → kelas (atlet). Tidak dipapar di halaman awam.
 */

import { collection, getDocs, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/config'
import { bacaModTenant, MOD_RUMAH } from './modTenant'
import { idAtlet } from './atletIdUtils'

// Cache peta terakhir — komponen anak (pencatat) baca tanpa perlu prop
let petaSemasa = {}

// Peta noBib → kelas. Tenant bukan mod rumah → {} (tiada bacaan tambahan)
export async function bacaPetaKelas(schoolId, kejId) {
  petaSemasa = {}
  if (!schoolId || !kejId) return petaSemasa
  if (await bacaModTenant(schoolId) !== MOD_RUMAH) return petaSemasa
  try {
    // Kelas terkini dari atlet (import Excel kemas kini atlet sahaja), fallback pendaftaran
    const [snap, atletSnap] = await Promise.all([
      getDocs(collection(db, 'tenants', schoolId, 'kejohanan', kejId, 'pendaftaran')),
      getDocs(collection(db, 'tenants', schoolId, 'atlet')),
    ])
    const kelasKP = {}
    atletSnap.docs.forEach(d => { const a = d.data(); if (a.kelas) kelasKP[idAtlet({ id: d.id, ...a })] = a.kelas })
    const m = {}
    snap.docs.forEach(d => {
      const p = d.data()
      const k = kelasKP[idAtlet(p)] || p.kelas
      if (p.noBib && k) m[p.noBib] = k
    })
    petaSemasa = m
  } catch { /* paparan sahaja — gagal = tiada kelas */ }
  return petaSemasa
}

export function kelasBib(noBib, peta = petaSemasa) {
  return (noBib && peta[noBib]) || ''
}

export function namaDenganKelas(nama, noBib, peta = petaSemasa) {
  const k = kelasBib(noBib, peta)
  return k ? `${nama || '—'} (${k})` : (nama || '')
}

// Salinan heats dengan nama + kelas — untuk PDF sahaja, JANGAN tulis ke Firestore
export function heatsDenganKelas(heats, peta = petaSemasa) {
  if (!heats || !Object.keys(peta).length) return heats
  return heats.map(h => ({
    ...h,
    peserta: (h.peserta || []).map(p => ({
      ...p,
      ...(p.namaAtlet ? { namaAtlet: namaDenganKelas(p.namaAtlet, p.noBib, peta) } : {}),
      ...(p.ahliPasukan ? { ahliPasukan: p.ahliPasukan.map(a => ({ ...a, namaAtlet: namaDenganKelas(a.namaAtlet, a.noBib, peta) })) } : {}),
    })),
  }))
}

// Kemas: "4 intel" → "4 INTEL", ruang berlebihan dibuang
export function kemasKelas(v) {
  return String(v || '').trim().replace(/\s+/g, ' ').toUpperCase()
}

// Amaran kelas vs umur: digit pertama kelas = Tahun (SR, umur 7–12) atau Tingkatan (SM, umur 13–17)
export function semakKelasUmur(kelas, tarikhLahir, tahunKej) {
  const m = String(kelas || '').match(/\d+/)
  if (!m || !tarikhLahir || !tahunKej) return ''
  const d = Number(m[0])
  const umur = Number(tahunKej) - new Date(tarikhLahir).getFullYear()
  if (!Number.isFinite(umur)) return ''
  if (umur >= 7 && umur <= 12) {
    const tahun = umur - 6
    return d !== tahun ? `Kelas Tahun ${d}, tetapi umur (dari No. KP) ialah Tahun ${tahun}. Semak No. KP.` : ''
  }
  if (umur >= 13 && umur <= 17) {
    const ting = umur - 12
    return d !== ting ? `Kelas Tingkatan ${d}, tetapi umur (dari No. KP) ialah Tingkatan ${ting}. Semak No. KP.` : ''
  }
  return ''
}

// ─── Senarai Kelas Standard (mod Rumah Sukan) — tetapan/kelas ────────────────
// Admin tetapkan nama kelas + julat tahun → sistem jana "1 UNTEL"… "6 MAWAR".
// Doc TIADA / senarai kosong = taip bebas (perangai asal, tenant lama tidak berubah).
// { nama: ['UNTEL','LILI'], tahunDari: 1, tahunHingga: 6, senarai: ['1 UNTEL', …] }

const cacheKelas = {}

export async function bacaKelasStandard(schoolId, segar = false) {
  if (!schoolId) return null
  if (!segar && cacheKelas[schoolId] !== undefined) return cacheKelas[schoolId]
  try {
    const snap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'kelas'))
    cacheKelas[schoolId] = snap.exists() ? snap.data() : null
  } catch { cacheKelas[schoolId] = null }
  return cacheKelas[schoolId]
}

export async function simpanKelasStandard(schoolId, data) {
  const bersih = {
    nama: [...new Set((data.nama || []).map(kemasKelas).filter(Boolean))],
    tahunDari: Number(data.tahunDari) || 1,
    tahunHingga: Number(data.tahunHingga) || 6,
    senarai: susunKelas([...new Set((data.senarai || []).map(kemasKelas).filter(Boolean))]),
    updatedAt: serverTimestamp(),
  }
  await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'kelas'), bersih)
  cacheKelas[schoolId] = bersih
  return bersih
}

// Susun ikut tahun (digit) kemudian nama
export function susunKelas(list) {
  const t = k => Number(String(k).match(/\d+/)?.[0] ?? 99)
  return [...list].sort((a, b) => t(a) - t(b) || a.localeCompare(b, 'ms'))
}

export function janaSenaraiKelas(nama, tahunDari, tahunHingga) {
  const n = [...new Set((nama || []).map(kemasKelas).filter(Boolean))]
  const out = []
  for (let t = Number(tahunDari); t <= Number(tahunHingga); t++) n.forEach(x => out.push(`${t} ${x}`))
  return out
}

// Pecah teks "UNTEL, LILI / mawar" → ['UNTEL','LILI','MAWAR']
export function pecahNamaKelas(teks) {
  return String(teks || '').split(/[,;/\n]+/).map(kemasKelas).filter(Boolean)
}

export const senaraiStandard = cfg => (cfg?.senarai || [])

// Kelas sah? Tiada senarai standard = semua sah (taip bebas)
export function kelasSah(kelas, senarai) {
  if (!senarai?.length) return true
  return senarai.includes(kemasKelas(kelas))
}

// Cadangan terdekat untuk kelas salah taip: "4UNTL" → "4 UNTEL"
export function cadanganKelas(kelas, senarai) {
  const k = kemasKelas(kelas)
  if (!k || !senarai?.length) return ''
  const rapat = s => s.replace(/\s+/g, '')
  const kr = rapat(k)
  const exact = senarai.find(s => rapat(s) === kr)
  if (exact) return exact
  const digit = k.match(/\d+/)?.[0]
  const calon = digit ? senarai.filter(s => s.match(/\d+/)?.[0] === digit) : senarai
  let terbaik = '', skor = Infinity
  for (const s of calon) {
    const d = jarak(rapat(s), kr)
    if (d < skor) { skor = d; terbaik = s }
  }
  return skor <= Math.max(2, Math.floor(kr.length / 3)) ? terbaik : ''
}

function jarak(a, b) {   // Levenshtein
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) m[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return m[a.length][b.length]
}

export function mesejKelasTiada(kelas, senarai) {
  const c = cadanganKelas(kelas, senarai)
  return `Kelas "${kemasKelas(kelas)}" tiada dalam senarai kelas${c ? ` — maksud "${c}"?` : ''}`
}
