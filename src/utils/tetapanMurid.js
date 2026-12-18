/**
 * tetapanMurid — pendaftaran murid dengan/tanpa No KP (KAJIAN-ID-MURID.md F3).
 *
 * `tetapan/pendaftaran.pakaiNoKP`:
 *   doc TIADA        → tenant lama → true  (wajib No KP, tingkah laku asal)
 *   pakaiNoKP:false  → borang Nama · Jantina · Tahun Lahir, ID murid automatik
 * Tenant baharu dicipta dengan `pakaiNoKP:false` (auth.createAdminAccount).
 * Dua arah selamat bila-bila masa: murid lama ber-KP / ber-ID kekal sah (lihat atletIdUtils).
 */

import { doc, getDoc, setDoc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/config'
import { formatIdMurid } from './atletIdUtils'

const cache = {}

export async function bacaPakaiNoKP(schoolId) {
  if (!schoolId) return true
  if (schoolId in cache) return cache[schoolId]
  try {
    const snap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'pendaftaran'))
    cache[schoolId] = !snap.exists() || snap.data().pakaiNoKP !== false
  } catch {
    return true
  }
  return cache[schoolId]
}

export async function simpanPakaiNoKP(schoolId, pakaiNoKP) {
  await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'pendaftaran'),
    { pakaiNoKP: !!pakaiNoKP, updatedAt: serverTimestamp() }, { merge: true })
  cache[schoolId] = !!pakaiNoKP
}

// Tempah `bilangan` ID murid untuk satu sekolah/rumah — atomik (2 peranti serentak dapat
// nombor berbeza). Kaunter: pendaftaran_counter/atlet_{kod} (rules sedia ada). ID yang
// sudah wujud (kaunter dipadam/reset) dilangkau. Nombor TIDAK diguna semula.
export async function tempahIdMurid(schoolId, kodSekolah, bilangan = 1) {
  const kod = String(kodSekolah || '').trim().toUpperCase()
  if (!schoolId || !kod) throw new Error('Kod sekolah tidak sah — tidak dapat jana ID murid.')
  const counterRef = doc(db, 'tenants', schoolId, 'pendaftaran_counter', `atlet_${kod}`)
  return runTransaction(db, async tx => {
    const c = await tx.get(counterRef)
    let n = c.exists() ? (Number(c.data().lastNum) || 0) : 0
    const ids = []
    let langkau = 0
    while (ids.length < bilangan) {
      n++
      const id = formatIdMurid(kod, n)
      const s = await tx.get(doc(db, 'tenants', schoolId, 'atlet', id))
      if (!s.exists()) ids.push(id)
      else if (++langkau > 500) throw new Error('Gagal jana ID murid — terlalu banyak ID bertindih.')
    }
    tx.set(counterRef, { lastNum: n, kodSekolah: kod, jenis: 'idMurid', updatedAt: serverTimestamp() }, { merge: true })
    return ids
  })
}
