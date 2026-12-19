// PIN Pengurus Pasukan — doc PERIBADI `tenants/{id}/pinPP/{kodSekolah}` = { pinHash }.
//
// Dulu pinHash disimpan dalam `sekolah/{kod}` yang dibaca awam (nama/prefix BIB di halaman
// awam) → PIN boleh diteka luar talian, dan rules sesi PP tidak boleh membanding hash yang
// sesiapa boleh salin. Doc ini baca/tulis admin sahaja; rules sesi PP membandingnya (fasa B).
//
// Fasa A: tulis KEDUA-DUA (sekolah.pinHash kekal untuk login lama) — `medanPinSekolah`.
// Fasa B: migrasi-pin-pp.mjs salin + buang sekolah.pinHash; rules dikunci.

import { doc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/config'

export function refPinPP(schoolId, kodSekolah) {
  return doc(db, 'tenants', schoolId, 'pinPP', String(kodSekolah).trim().toUpperCase())
}

export function dataPinPP(pinHash) {
  return { pinHash, updatedAt: serverTimestamp() }
}

// Medan pinHash dalam doc sekolah semasa fasa A (login PP lama masih membacanya)
export function medanPinSekolah(pinHash) {
  return { pinHash }
}
