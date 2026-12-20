/**
 * kunciMurid — Kunci Murid Selepas Jana (2026-12-20).
 *
 * Bila heat acara dijana, murid yang berdaftar dikunci untuk acara itu:
 *   pendaftaran.acaraKunci[] — acara yang heatnya sudah dijana (PP TIDAK boleh buang)
 *   atlet.dikunci            — PP tidak boleh padam murid / ubah nama, jantina, tarikh lahir, BIB
 * Dikuatkuasa di firestore.rules (bukan skrin sahaja). Admin/superadmin tidak terikat.
 * Reset heat → kunci acara itu dibuka semula.
 *
 * Tujuan: elak tipu had acara — dulu PP boleh buang acara yang heatnya sudah dijana
 * (murid kekal dalam heat) untuk "kosongkan" kuota, lalu daftar acara lain.
 */

import { collection, doc, query, where, writeBatch, documentId } from 'firebase/firestore'
import { db } from '../firebase/config'
import { getDocsPelayan } from './bacaPelayan'
import { idAtlet } from './atletIdUtils'

// Medan murid yang dikunci untuk PP selepas jana (sama dengan firestore.rules)
export const MEDAN_KUNCI_ATLET = ['nama', 'jantina', 'tarikhLahir', 'tahunLahir', 'noKP', 'atletId', 'noBib', 'kodSekolah']

export const acaraDikunci = (pend, acaraId) => (pend?.acaraKunci || []).includes(acaraId)
export const atletDikunci = atlet => atlet?.dikunci === true

function pecah(arr, n) {
  const out = []
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n))
  return out
}

/**
 * kunci=true  → tambah acaraIds ke acaraKunci setiap pendaftaran yang mendaftar acara itu.
 * kunci=false → buang acaraIds dari acaraKunci (reset heat).
 * acaraIds: SEMUA alias acara (aceraId + doc id) — pendaftaran.acaraIds guna salah satu.
 */
export async function selarasKunciAcara(schoolId, kejId, acaraIds, kunci) {
  const ids = [...new Set((acaraIds || []).filter(Boolean).map(String))]
  if (!schoolId || !kejId || ids.length === 0) return { pendaftaran: 0, atlet: 0 }
  const set = new Set(ids)
  const pendCol = collection(db, 'tenants', schoolId, 'kejohanan', kejId, 'pendaftaran')

  // 1. Pendaftaran yang mendaftar mana-mana acara ini (array-contains-any ≤ 30 nilai)
  const pendMap = new Map()
  for (const c of pecah(ids, 30)) {
    const snap = await getDocsPelayan(query(pendCol, where('acaraIds', 'array-contains-any', c)))
    snap.docs.forEach(d => pendMap.set(d.id, d))
  }

  // 2. Kira acaraKunci baharu
  const tulisPend = []
  const statusAtlet = new Map()   // idAtlet → dikunci (true jika mana-mana pendaftaran masih berkunci)
  for (const d of pendMap.values()) {
    const p = d.data()
    const lama = p.acaraKunci || []
    const baru = kunci
      ? [...new Set([...lama, ...(p.acaraIds || []).filter(id => set.has(id))])]
      : lama.filter(id => !set.has(id))
    if (baru.length !== lama.length) tulisPend.push({ ref: d.ref, acaraKunci: baru })
    const aid = idAtlet(p)
    if (aid) statusAtlet.set(aid, (statusAtlet.get(aid) || false) || baru.length > 0)
  }

  // 3. Atlet yang flag dikunci-nya berubah (baca dulu — elak cipta doc atlet hantu)
  const atletCol = collection(db, 'tenants', schoolId, 'atlet')
  const tulisAtlet = []
  for (const c of pecah([...statusAtlet.keys()], 30)) {
    const snap = await getDocsPelayan(query(atletCol, where(documentId(), 'in', c)))
    snap.docs.forEach(d => {
      const mahu = statusAtlet.get(d.id)
      if ((d.data().dikunci === true) !== mahu) tulisAtlet.push({ ref: doc(atletCol, d.id), dikunci: mahu })
    })
  }

  // 4. Tulis berpecah (had batch 500)
  const semua = [
    ...tulisPend.map(t => b => b.update(t.ref, { acaraKunci: t.acaraKunci })),
    ...tulisAtlet.map(t => b => b.update(t.ref, { dikunci: t.dikunci })),
  ]
  for (const c of pecah(semua, 450)) {
    const b = writeBatch(db)
    c.forEach(f => f(b))
    await b.commit()
  }
  return { pendaftaran: tulisPend.length, atlet: tulisAtlet.length }
}

// Alias acara untuk padanan pendaftaran.acaraIds
export const aliasAcara = acara => [acara?.aceraId, acara?.id, acara?.noAcara].filter(Boolean).map(String)

// Buka SEMUA kunci kejohanan (Reset Sistem keputusan/heat, Padam Semua Acara)
export async function bukaSemuaKunci(schoolId, kejId) {
  if (!schoolId || !kejId) return { pendaftaran: 0, atlet: 0 }
  const snap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', kejId, 'pendaftaran'))
  const ids = new Set()
  snap.docs.forEach(d => (d.data().acaraKunci || []).forEach(id => ids.add(id)))
  return selarasKunciAcara(schoolId, kejId, [...ids], false)
}
