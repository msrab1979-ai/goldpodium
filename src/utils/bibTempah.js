/**
 * bibTempah — BIB atomik + semakan bertindih seluruh tenant (KAJIAN-ID-MURID.md B5).
 *
 * Dulu BIB automatik = "max + 1" dari senarai di skrin → 2 peranti serentak (sekolah sama)
 * boleh dapat BIB sama. Kini nombor ditempah melalui kaunter transaction
 * `pendaftaran_counter/bib_{kod}` (rules sedia ada). Kaunter mengikut prefix — bila prefix
 * sekolah ditukar, kiraan bermula semula dari BIB sedia ada. Nombor TIDAK diguna semula.
 */

import { collection, doc, query, runTransaction, serverTimestamp, where } from 'firebase/firestore'
import { getDocsPelayan } from './bacaPelayan'
import { db } from '../firebase/config'
import { janaBibBerturut, nomborBibTertinggi, prefixBib } from './bibUtils'

export async function tempahBib(schoolId, kodSekolah, sekolahData, bilangan = 1, bibSediaAda = []) {
  const kod = String(kodSekolah || '').trim().toUpperCase()
  if (!schoolId || !kod) throw new Error('Kod sekolah tidak sah — tidak dapat jana Nombor Badan.')
  if (bilangan <= 0) return []
  const prefix = prefixBib(sekolahData, kod)
  const format = Number(sekolahData?.bibFormat) || 3
  const mula   = Number(sekolahData?.bibMula) || 1
  const counterRef = doc(db, 'tenants', schoolId, 'pendaftaran_counter', `bib_${kod}`)
  return runTransaction(db, async tx => {
    const c = await tx.get(counterRef)
    const dariKaunter = c.exists() && c.data().prefix === prefix ? (Number(c.data().lastNum) || 0) : 0
    const n = Math.max(dariKaunter, nomborBibTertinggi(bibSediaAda, prefix), mula - 1)
    tx.set(counterRef, { lastNum: n + bilangan, prefix, kodSekolah: kod, jenis: 'bib', updatedAt: serverTimestamp() }, { merge: true })
    return janaBibBerturut(prefix, format, n, bilangan)
  })
}

// BIB yang sudah dipegang murid LAIN dalam tenant (semua sekolah) — baca terus dari pelayan
// sebelum simpan. `idDikecualikan` = doc ID atlet yang sedang dikemas kini (BIB sendiri).
export async function semakBibBertindih(schoolId, senaraiBib = [], idDikecualikan = []) {
  const unik   = [...new Set(senaraiBib.map(b => String(b || '').trim().toUpperCase()).filter(Boolean))]
  const kecuali = new Set(idDikecualikan)
  const hasil = []
  for (let i = 0; i < unik.length; i += 30) {
    const snap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'atlet'), where('noBib', 'in', unik.slice(i, i + 30))))
    snap.docs.forEach(d => {
      if (kecuali.has(d.id)) return
      hasil.push({ noBib: d.data().noBib, id: d.id, kodSekolah: d.data().kodSekolah || '' })
    })
  }
  return hasil
}

export function mesejBibBertindih(bertindih = []) {
  // Nama murid sekolah lain TIDAK dipapar (PDPA) — BIB + kod sekolah sahaja
  const s = bertindih.slice(0, 5).map(b => `${b.noBib}${b.kodSekolah ? ` (${b.kodSekolah})` : ''}`).join(', ')
  return `Nombor Badan sudah digunakan murid lain: ${s}${bertindih.length > 5 ? ` dan ${bertindih.length - 5} lagi` : ''}.`
}
