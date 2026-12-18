/**
 * kelasUtils — kelas murid (cth "4 Intel") untuk mod Rumah Sukan.
 *
 * Disimpan pada `atlet.kelas` + disalin ke `pendaftaran.kelas`. PAPARAN sahaja —
 * doc heat TIDAK diubah; start list PDF + skrin pencatat cari kelas melalui
 * peta noBib (pendaftaran) → idAtlet → kelas (atlet). Tidak dipapar di halaman awam.
 */

import { collection, getDocs } from 'firebase/firestore'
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
