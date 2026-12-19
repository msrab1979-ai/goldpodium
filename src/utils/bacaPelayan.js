// Bacaan Firestore yang WAJIB dari pelayan.
//
// Luar talian (internet padang lemah), `getDocs` TIDAK gagal — ia pulangkan cache
// tempatan, selalunya KOSONG atau separuh. Untuk paparan itu jadi "Tiada data" palsu;
// untuk gate/rollback lebih teruk: had dikira 0, BIB tindih tak dikesan, contrib pingat
// tak dijumpai. Guna `getDocsPelayan` untuk bacaan yang menentukan tulis, dan
// `pastiPelayan(snap)` untuk paparan yang mahu kekal guna `getDocs`.

import { getDocsFromServer } from 'firebase/firestore'

export const MESEJ_LUAR_TALIAN = 'Tiada sambungan internet — data tidak dapat dimuat dari pelayan. Semak sambungan dan cuba lagi.'

function ralatLuarTalian() {
  const e = new Error(MESEJ_LUAR_TALIAN)
  e.code = 'unavailable'
  return e
}

export function luarTalian(e) {
  return e?.code === 'unavailable'
}

// Gate / rollback / semakan sebelum tulis — gagal terus bila tiada sambungan
export async function getDocsPelayan(q) {
  try {
    return await getDocsFromServer(q)
  } catch (e) {
    throw luarTalian(e) ? ralatLuarTalian() : e
  }
}

// Paparan: tolak snapshot dari cache (luar talian) supaya halaman papar ralat + Cuba Lagi
export function pastiPelayan(snap) {
  if (snap.metadata?.fromCache) throw ralatLuarTalian()
  return snap
}
