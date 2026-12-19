/**
 * acaraSimpan — tulis Firestore untuk Pembina Acara + Susun Jadual.
 * Dipisah dari komponen supaya boleh diuji di emulator (test-acara-simpan-e2e.mjs).
 */

import {
  collection, doc, getDoc, setDoc, writeBatch, updateDoc, serverTimestamp, limit, query,
} from 'firebase/firestore'
import { getDocsPelayan } from './bacaPelayan'
import { db } from '../firebase/config'
import { remapKunci } from './jadualUtils'

const SAIZ_BATCH = 400

async function tulisBerperingkat(ops) {
  for (let i = 0; i < ops.length; i += SAIZ_BATCH) {
    const b = writeBatch(db)
    ops.slice(i, i + SAIZ_BATCH).forEach(op => op(b))
    await b.commit()
  }
}

/**
 * Cipta semua acara Pembina. Gagal (tanpa tulis apa-apa) jika acara sudah wujud.
 * hadKategori: { hadAcaraIndividu, hadAcaraBeregu, saizPasukan, simpananPasukan } → semua kategori (merge)
 */
export async function ciptaAcaraPembina({ schoolId, kejId, docs, kategoriList, hadKategori, templatKey, namaTemplat }) {
  const base = `tenants/${schoolId}/kejohanan/${kejId}`
  const ada = await getDocsPelayan(query(collection(db, `${base}/acara`), limit(1)))
  if (!ada.empty) throw new Error('Acara sudah wujud (mungkin dicipta dari tab lain). Muat semula halaman.')

  await tulisBerperingkat([
    ...docs.map(d => b => b.set(doc(db, `${base}/acara`, d.id), { ...d.data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })),
    ...kategoriList.map(k => b => b.set(doc(db, `${base}/kategori`, k.kod || k.id), { ...hadKategori, updatedAt: serverTimestamp() }, { merge: true })),
    // Kejohanan dibina dengan Pembina → finalis ikut standard automatik (boleh dimatikan di Tetapan Final)
    b => b.set(doc(db, `${base}/tetapan`, 'finalSetup'), { autoStandard: true, updatedAt: serverTimestamp() }, { merge: true }),
  ])

  // Ingat senarai acara untuk kejohanan akan datang (gagal di sini tidak menjejaskan acara)
  if (templatKey) {
    await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'templatAcara'),
      { [templatKey]: namaTemplat, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {})
  }
}

/**
 * Simpan jadual. peta = { idLama: idBaru } (kosong/null = nombor kekal).
 * Tukar nombor: semak semula tiada pendaftaran/heat, tulis doc baharu DAHULU, kemudian
 * padam doc lama — gangguan separuh jalan tidak menghilangkan acara. parentAcaraId,
 * finalDijanaKe dan kunci finalSetup diselaraskan. noAcaraPapar dibuang (nombor baharu).
 *
 * items: [{ jenis:'acara'|'slot', id, perkara, slotJenis, minit }], masaMap: { id: { tarikh, masa, minit } }
 */
export async function simpanJadual({ schoolId, kejId, items, masaMap, peta, slotPadam = [] }) {
  const base = `tenants/${schoolId}/kejohanan/${kejId}`
  const acaraItems = items.filter(i => i.jenis === 'acara')
  const ubahNombor = !!peta && acaraItems.some(i => peta[i.id] && peta[i.id] !== i.id)

  if (ubahNombor) {
    const [pend, heat, fresh] = await Promise.all([
      getDocsPelayan(query(collection(db, `${base}/pendaftaran`), limit(1))),
      getDocsPelayan(query(collection(db, `${base}/heat`), limit(1))),
      getDocsPelayan(collection(db, `${base}/acara`)),
    ])
    if (!pend.empty || !heat.empty) throw new Error('Pendaftaran atau heat baru sahaja wujud — nombor tidak boleh ditukar. Muat semula halaman.')
    const freshMap = Object.fromEntries(fresh.docs.map(d => [d.id, d.data()]))
    if (fresh.size !== acaraItems.length || acaraItems.some(i => !freshMap[i.id])) {
      throw new Error('Senarai acara berubah di tab lain. Muat semula halaman.')
    }
    const baruId = new Set(acaraItems.map(i => peta[i.id] || i.id))
    if (baruId.size !== acaraItems.length) throw new Error('Nombor acara bertindih. Muat semula halaman.')

    await tulisBerperingkat(acaraItems.map(it => b => {
      const lama = freshMap[it.id]
      const id = peta[it.id] || it.id
      const m = masaMap[it.id]
      const data = {
        ...lama, noAcara: id, aceraId: id,
        parentAcaraId: lama.parentAcaraId ? (peta[lama.parentAcaraId] || lama.parentAcaraId) : null,
        tarikhAcara: m.tarikh, masa: m.masa, masaJangka: m.minit, updatedAt: serverTimestamp(),
      }
      delete data.noAcaraPapar
      if (lama.finalDijanaKe) data.finalDijanaKe = peta[lama.finalDijanaKe] || lama.finalDijanaKe
      b.set(doc(db, `${base}/acara`, id), data)
    }))
    await tulisBerperingkat(acaraItems.map(i => i.id).filter(id => !baruId.has(id))
      .map(id => b => b.delete(doc(db, `${base}/acara`, id))))

    const fsRef = doc(db, `${base}/tetapan`, 'finalSetup')
    const fs = await getDoc(fsRef)
    if (fs.exists()) {
      const d = fs.data()
      await updateDoc(fsRef, {
        overrideByAcara: remapKunci(d.overrideByAcara, peta),
        sukuKeSeparuhByAcara: remapKunci(d.sukuKeSeparuhByAcara, peta),
        separuhKeAkhirByAcara: remapKunci(d.separuhKeAkhirByAcara, peta),
      })
    }
  } else {
    await tulisBerperingkat(acaraItems.map(it => b => {
      const m = masaMap[it.id]
      b.update(doc(db, `${base}/acara`, it.id), { tarikhAcara: m.tarikh, masa: m.masa, masaJangka: m.minit, updatedAt: serverTimestamp() })
    }))
  }

  await tulisBerperingkat([
    ...items.filter(i => i.jenis === 'slot').map(s => b => {
      const m = masaMap[s.id]
      const ref = String(s.id).startsWith('baru') ? doc(collection(db, `${base}/jadualKhas`)) : doc(db, `${base}/jadualKhas`, s.id)
      b.set(ref, { tarikhAcara: m.tarikh, masa: m.masa, perkara: (s.perkara || '').trim() || 'Slot', jenis: s.slotJenis || 'lain', minit: Number(s.minit) || 20, updatedAt: serverTimestamp() }, { merge: true })
    }),
    ...slotPadam.map(id => b => b.delete(doc(db, `${base}/jadualKhas`, id))),
  ])
}

// Id acara yang ada pendaftaran atau heat — dikunci dalam "Ubah melalui Matriks"
export async function bacaAcaraBerkunci({ schoolId, kejId }) {
  const base = `tenants/${schoolId}/kejohanan/${kejId}`
  const [pend, heat] = await Promise.all([
    getDocsPelayan(collection(db, `${base}/pendaftaran`)),
    getDocsPelayan(collection(db, `${base}/heat`)),
  ])
  const ids = new Set()
  pend.docs.forEach(d => (d.data().acaraIds || []).forEach(x => ids.add(String(x))))
  heat.docs.forEach(d => { const h = d.data(); [h.aceraId, h.acaraId].filter(Boolean).forEach(x => ids.add(String(x))) })
  return ids
}

/**
 * Simpan "Ubah melalui Matriks": cipta acara baharu, padam rantaian dibuang, kemas had/umur Terbuka.
 * Semak semula SEBELUM tulis: tiada pendaftaran/heat pada acara dipadam, id baharu belum wujud.
 */
export async function simpanUbahMatriks({ schoolId, kejId, cipta = [], padam = [], kemas = [] }) {
  const base = `tenants/${schoolId}/kejohanan/${kejId}`
  const [berkunci, acaraSnap] = await Promise.all([
    bacaAcaraBerkunci({ schoolId, kejId }),
    getDocsPelayan(collection(db, `${base}/acara`)),
  ])
  const kekunci = padam.filter(id => berkunci.has(String(id)))
  if (kekunci.length) throw new Error(`Acara ${kekunci.join(', ')} baru sahaja ada pendaftaran / heat — tidak dipadam. Muat semula halaman.`)
  const wujud = new Set(acaraSnap.docs.map(d => d.id))
  const bertindih = cipta.filter(d => wujud.has(d.id)).map(d => d.id)
  if (bertindih.length) throw new Error(`Nombor ${bertindih.join(', ')} sudah digunakan (mungkin tab lain). Muat semula halaman.`)

  await tulisBerperingkat([
    ...cipta.map(d => b => b.set(doc(db, `${base}/acara`, d.id), { ...d.data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })),
    ...kemas.filter(k => wujud.has(k.id)).map(k => b => b.update(doc(db, `${base}/acara`, k.id), { ...k.data, updatedAt: serverTimestamp() })),
    ...padam.filter(id => wujud.has(id)).map(id => b => b.delete(doc(db, `${base}/acara`, id))),
  ])
}
