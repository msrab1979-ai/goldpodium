/**
 * modTenant — jenis kejohanan tenant: 'rumah' (Sukan Tahunan, pasukan = rumah sukan)
 * atau 'sekolah' (antara sekolah). Disimpan dalam `tetapan/jenisSekolah.mod`.
 *
 * Medan TIADA (tenant lama / belum pilih) = 'sekolah' — tingkah laku asal kekal.
 * Mod hanya tukar LABEL paparan. Data kekal dalam koleksi `sekolah` + `kodSekolah`.
 */

import { doc, getDoc } from 'firebase/firestore'
import { db } from '../firebase/config'

export const MOD_RUMAH   = 'rumah'
export const MOD_SEKOLAH = 'sekolah'

// Jenis institusi tunggal untuk mod rumah — dicipta automatik, tidak dipapar
export const JENIS_RUMAH = 'RUMAH SUKAN'

export const WARNA_RUMAH = [
  { nama: 'MERAH',  hex: '#dc2626' },
  { nama: 'BIRU',   hex: '#2563eb' },
  { nama: 'HIJAU',  hex: '#16a34a' },
  { nama: 'KUNING', hex: '#eab308' },
  { nama: 'UNGU',   hex: '#7c3aed' },
  { nama: 'JINGGA', hex: '#f97316' },
  { nama: 'HITAM',  hex: '#1f2937' },
  { nama: 'PUTIH',  hex: '#e5e7eb' },
]

// Label paparan ikut mod
export function istilah(mod) {
  return mod === MOD_RUMAH
    ? { unit: 'Rumah', units: 'Rumah Sukan', menu: 'Rumah Sukan', kod: 'Kod Rumah', nama: 'Nama Rumah' }
    : { unit: 'Sekolah', units: 'Sekolah', menu: 'Daftar Sekolah', kod: 'Kod Sekolah', nama: 'Nama Sekolah' }
}

// Cache per schoolId — elak getDoc berulang setiap kali sidebar render
const cache = {}

export async function bacaModTenant(schoolId) {
  if (!schoolId) return MOD_SEKOLAH
  if (cache[schoolId]) return cache[schoolId]
  try {
    const snap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah'))
    cache[schoolId] = snap.exists() && snap.data().mod === MOD_RUMAH ? MOD_RUMAH : MOD_SEKOLAH
  } catch {
    return MOD_SEKOLAH
  }
  return cache[schoolId]
}

export function setCacheMod(schoolId, mod) {
  if (schoolId) cache[schoolId] = mod === MOD_RUMAH ? MOD_RUMAH : MOD_SEKOLAH
  window.dispatchEvent(new Event('gp-mod-tenant'))
}

// Kod rumah dari nama: "Rumah Merah" → "MERAH"
export function kodDariNama(nama) {
  return (nama || '').toUpperCase().replace(/^RUMAH\s+/, '').replace(/[^A-Z0-9]/g, '').slice(0, 20)
}

// Prefix BIB cadangan: 3 huruf pertama tanpa vokal tengah ("MERAH" → "MRH")
export function prefixDariNama(nama) {
  const k = kodDariNama(nama)
  if (!k) return ''
  // Konsonan selepas huruf pertama, buang ulangan berturut ("KUNING" → "KNG")
  const konsonan = (k[0] + k.slice(1).replace(/[AEIOU]/g, '')).replace(/(.)\1+/g, '$1')
  return (konsonan + k.slice(1)).slice(0, 3)
}
