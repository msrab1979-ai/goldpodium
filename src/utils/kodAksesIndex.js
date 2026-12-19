/**
 * kodAksesIndex — indeks log masuk pencatat `tenants/{id}/kodAkses/{KOD}` → { userDocId, nama, role, isAktif }.
 *
 * Dulu login pencatat membaca koleksi `users` (ada pinHash) secara awam. Indeks ini membolehkan
 * login mencari userDocId TANPA membaca pinHash; rules boleh kemudian menutup bacaan `users`
 * dan menyemak pinHash dalam rules sesi. Indeks diselaraskan oleh admin (Pengurusan Pengguna).
 */

import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore'
import { getDocsPelayan } from './bacaPelayan'
import { db } from '../firebase/config'

// Kod akses sah sebagai ID dokumen (tiada '/', bukan '.'/'..')
export function kodAksesSah(kod) {
  const k = String(kod || '').trim()
  return !!k && !k.includes('/') && k !== '.' && k !== '..'
}

// Bina indeks yang sepatutnya dari senarai users — kod pertama menang bila bertindih
export function binaIndeksKodAkses(users = []) {
  const out = {}
  users.forEach(u => {
    const kod = String(u.kodAkses || '').trim().toUpperCase()
    if (!kodAksesSah(kod) || out[kod]) return
    out[kod] = { userDocId: u.uid || u.id, nama: u.nama || '', role: u.role || 'pencatat', isAktif: u.isAktif !== false }
  })
  return out
}

// Selaraskan indeks dengan users (admin sahaja). Tulis hanya yang berbeza; padam kod usang.
export async function selarasIndeksKodAkses(schoolId, users = []) {
  if (!schoolId) return 0
  const mahu = binaIndeksKodAkses(users)
  const snap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kodAkses'))
  const ada  = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]))
  const batch = writeBatch(db)
  let n = 0
  Object.entries(mahu).forEach(([kod, v]) => {
    const a = ada[kod]
    if (a && a.userDocId === v.userDocId && a.nama === v.nama && a.role === v.role && a.isAktif === v.isAktif) return
    batch.set(doc(db, 'tenants', schoolId, 'kodAkses', kod), { ...v, updatedAt: serverTimestamp() })
    n++
  })
  Object.keys(ada).forEach(kod => {
    if (mahu[kod]) return
    batch.delete(doc(db, 'tenants', schoolId, 'kodAkses', kod))
    n++
  })
  if (n > 0) await batch.commit()
  return n
}
