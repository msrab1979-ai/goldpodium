// PIN Pengurus Pasukan — doc PERIBADI `tenants/{id}/pinPP/{kodSekolah}` = { pinHash }.
//
// Dulu pinHash disimpan dalam `sekolah/{kod}` yang dibaca awam (nama/prefix BIB di halaman
// awam) → PIN boleh diteka luar talian, dan rules sesi PP tidak boleh membanding hash yang
// sesiapa boleh salin. Doc ini baca/tulis admin sahaja; rules sesi PP membandingnya (fasa B).
//
// Fasa A: tulis KEDUA-DUA (sekolah.pinHash kekal untuk login lama) — `medanPinSekolah`.
// Fasa B (deployed 2026-12-19): migrasi-pin-pp.mjs salin + buang sekolah.pinHash; rules dikunci.

import { doc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/config'

export function refPinPP(schoolId, kodSekolah) {
  return doc(db, 'tenants', schoolId, 'pinPP', String(kodSekolah).trim().toUpperCase())
}

export function dataPinPP(pinHash) {
  return { pinHash, updatedAt: serverTimestamp() }
}

// Fasa B (2026-12-19): pinHash TIDAK lagi ditulis ke doc sekolah awam — pinPP sahaja.
// (Fasa A dulu pulang { pinHash } untuk login lama.)
export function medanPinSekolah() {
  return {}
}
