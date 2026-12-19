// Acara SARINGAN yang peserta ≤ lorong → patut Terus Final.
//
// Jana Heat sudah tulis 1 heat `fasa:'final'` bila peserta ≤ lorong, tetapi
// `acara.peringkat` kekal saringan → grantMedal=false → pingat TIDAK masuk, dan
// acara Final anak kekal kosong dalam jadual. Util ini menyelaraskan acara:
// `peringkat:'akhir'` + tanda `terusFinalAuto` (notis jadual awam) + padam rantaian
// anak (SF/Final) HANYA jika semuanya kosong. Logik sama panel HealthCheck.

import { collection, doc, query, where, deleteField, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase/config'
import { getDocsPelayan } from './bacaPelayan'

const PERINGKAT_SARINGAN = ['saringan_qf', 'saringan_sf']

// Unit = peserta (individu) atau pasukan (relay). Padang/mass tidak terlibat —
// Jana Heat sentiasa satu heat untuk acara tu, bukan keputusan ikut bilangan.
export function perluTerusFinal(acara, bilUnit, bilLorong) {
  if (!acara || !PERINGKAT_SARINGAN.includes(acara.peringkat || '')) return false
  if (['padang_lompat', 'padang_balin', 'mass_start'].includes(acara.jenisAcara)) return false
  const n = Number(bilUnit) || 0
  return n > 0 && n <= Number(bilLorong)
}

// Rantaian anak (SF → Final) melalui parentAcaraId (anak→induk) atau finalDijanaKe
// (induk→anak). `acaraList` = semua acara kejohanan (doc id dalam `id`).
export function cariAnakRantaian(acara, acaraList) {
  const rootId = acara.aceraId || acara.id
  const hasil = []
  const dilawat = new Set([rootId, acara.id])
  const giliran = [acara]
  while (giliran.length) {
    const induk = giliran.shift()
    const indukId = induk.aceraId || induk.id
    const anak = acaraList.filter(a => !dilawat.has(a.id) && (
      String(a.parentAcaraId ?? '') === String(indukId) ||
      (induk.finalDijanaKe && String(a.id) === String(induk.finalDijanaKe))
    ))
    anak.forEach(a => { dilawat.add(a.id); hasil.push(a); giliran.push(a) })
  }
  return hasil
}

// Baca dari pelayan: rantaian anak + sama ada setiap anak kosong (tiada heat,
// tiada pendaftaran). Padam hanya dibenarkan bila SEMUA kosong.
// `acaraListSedia` (pilihan) — elak baca semula koleksi acara bila jana banyak acara.
export async function semakRantaianTerusFinal(schoolId, kejId, acara, acaraListSedia = null) {
  const base = ['tenants', schoolId, 'kejohanan', kejId]
  const acaraList = acaraListSedia
    || (await getDocsPelayan(collection(db, ...base, 'acara'))).docs.map(d => ({ ...d.data(), id: d.id }))
  const anak = cariAnakRantaian(acara, acaraList)
  const semak = await Promise.all(anak.map(async a => {
    const ids = [...new Set([a.id, a.aceraId].filter(Boolean).map(String))]
    const snaps = await Promise.all([
      getDocsPelayan(query(collection(db, ...base, 'heat'), where('aceraId', 'in', ids))),
      getDocsPelayan(query(collection(db, ...base, 'heat'), where('acaraId', 'in', ids))),
      ...ids.map(id => getDocsPelayan(query(collection(db, ...base, 'pendaftaran'), where('acaraIds', 'array-contains', id)))),
    ])
    return { ...a, kosong: snaps.every(s => s.empty) }
  }))
  return { anak: semak, semuaKosong: semak.every(a => a.kosong) }
}

// Tambah tulisan ke `batch` (biasanya batch heat yang sama → atomik).
// Heat sudah ditulis `fasa:'final'` oleh pemanggil.
export function tambahTerusFinalKeBatch(batch, schoolId, kejId, acara, rantaian) {
  const base = ['tenants', schoolId, 'kejohanan', kejId, 'acara']
  const padam = rantaian.anak.length > 0 && rantaian.semuaKosong
  // `tempatan` = medan yang sama tanpa sentinel — untuk kemas kini state skrin
  const tempatan = {
    peringkat: 'akhir',
    terusFinalAuto: true,
    peringkatAsal: acara.peringkat || null,
    ...(padam ? {
      finalDijanaKe: null,
      finalDibatalkan: rantaian.anak.map(a => ({
        noAcara: noAnak(a),
        tarikhAcara: a.tarikhAcara || null,
        masa: a.masa || null,
      })),
    } : {}),
  }
  batch.update(doc(db, ...base, acara.aceraId || acara.id), {
    ...tempatan,
    ...(padam ? { finalDijanaKe: deleteField() } : {}),
    updatedAt: serverTimestamp(),
  })
  if (padam) rantaian.anak.forEach(a => batch.delete(doc(db, ...base, a.id)))
  return { padam, tempatan, anakIds: padam ? rantaian.anak.map(a => a.id) : [] }
}

export function noAnak(a) {
  return String(a.noAcaraPapar || a.noAcara || a.id)
}
