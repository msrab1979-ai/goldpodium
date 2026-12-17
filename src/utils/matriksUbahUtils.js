/**
 * matriksUbahUtils — "Ubah melalui Matriks" (CRUD acara selepas Pembina).
 *
 * bacaMatriks: acara sedia ada → baris matriks (satu nama acara = satu baris). Setiap acara utama
 *   jadi "slot": ikut umur `${kunci}|${j}` (j = L/P/U/C), terbuka `T|${j}`. Slot simpan id acara +
 *   rantaian anak (SF/Final). Kumpulan nama yang tak boleh dibaca semula → `kompleks` (baca sahaja).
 * rancangUbahMatriks: beza baris kini vs asal → { cipta, padam, kemas }. Hanya sel yang DIUBAH
 *   admin bertindak (umur baru → cipta, umur dibuang → padam rantaian, Terbuka umur berubah →
 *   kemas kategoriTerbuka). Nombor acara sedia ada TIDAK berubah; baharu bermula `noMula`.
 * Acara berkunci (ada pendaftaran / heat) dijaga di UI DAN di sini (padam ditolak).
 */

import { binaDocAcara, jenisDariNama } from './pembinaAcaraUtils'

const kodKat = k => k.kod || k.id
const JAN = j => (j === 'Campuran' || j === 'campuran' ? 'C' : j)
const CORAK_DARI = { saringan_sf: 'sf', saringan_qf: 'qf' }

// id acara + semua anak (parentAcaraId) secara rekursif
function rantaian(id, anakMap) {
  const ids = [id]
  for (let i = 0; i < ids.length; i++) (anakMap[ids[i]] || []).forEach(c => { if (!ids.includes(c)) ids.push(c) })
  return ids
}

// Kod kategori Terbuka untuk jantina slot (sama seperti binaDocAcara)
function kodTerbuka(kumpulan, tanda, j) {
  const js = j === 'C' ? ['L', 'P', 'U'] : [j, 'U']
  return kumpulan.filter(g => tanda.includes(g.kunci)).flatMap(g => js.map(x => g[x]).filter(Boolean).map(kodKat))
}

export function noSeterusnya(acaraList = []) {
  const n = acaraList.map(a => Number(a.noAcara || a.id)).filter(x => Number.isFinite(x) && x > 0)
  return n.length ? Math.max(...n) + 1 : 101
}

/**
 * acaraList: semua doc acara ({ id, ... }); kunciIds: Set id acara yang ada pendaftaran/heat.
 * Pulang baris: { id, nama, mod, jantina, kumpulan, corak, tanda[], had, saiz, simpanan,
 *   kuotaJantina, slots: { key: { id, ids[], kunci } }, kunciUmur[], kunciBaris, kompleks, sebab, bilAcara }
 */
export function bacaMatriks(acaraList = [], kumpulan = [], kunciIds = new Set()) {
  const kodKe = {}
  kumpulan.forEach(g => ['L', 'P', 'U'].forEach(j => { if (g[j]) kodKe[kodKat(g[j])] = { kunci: g.kunci, j } }))
  const anakMap = {}
  acaraList.forEach(a => { if (a.parentAcaraId) (anakMap[a.parentAcaraId] ||= []).push(a.id) })
  const utama = acaraList.filter(a => !a.parentAcaraId)

  const kumpulanNama = new Map()
  utama.forEach(a => {
    const nama = String(a.namaAcaraPendek || a.namaAcara || a.id).trim()
    if (!kumpulanNama.has(nama)) kumpulanNama.set(nama, [])
    kumpulanNama.get(nama).push(a)
  })

  let seq = 0
  return [...kumpulanNama.entries()].map(([nama, list]) => {
    const slots = {}
    const tanda = new Set()
    let mod = null, sebab = ''
    let tandaTerbuka = null
    for (const a of list) {
      const j = JAN(a.jantina)
      const terbuka = a.isTerbuka || a.kategoriKod === 'TERBUKA'
      let key, am
      if (terbuka) {
        const kods = a.kategoriTerbuka || []
        const kc = [...new Set(kods.map(k => kodKe[k]?.kunci))]
        if (!kods.length || kc.includes(undefined)) { sebab = 'Terbuka tanpa senarai kategori dikenali'; break }
        if (kc.length > 1) {
          am = 'terbuka'; key = `T|${j}`
          const s = kc.slice().sort().join()
          if (tandaTerbuka !== null && tandaTerbuka !== s) { sebab = 'Terbuka dengan umur berbeza'; break }
          tandaTerbuka = s
        } else { am = 'ikut'; key = `${kc[0]}|${j}` }
        kc.forEach(k => tanda.add(k))
      } else {
        const m = kodKe[a.kategoriKod]
        if (!m) { sebab = `Kategori ${a.kategoriKod || '—'} tiada dalam kumpulan umur`; break }
        am = 'ikut'; key = `${m.kunci}|${m.j}`
        tanda.add(m.kunci)
      }
      if (mod && mod !== am) { sebab = 'Campur Ikut umur & Terbuka'; break }
      if (slots[key]) { sebab = 'Acara berganda untuk umur & jantina sama'; break }
      mod = am
      const ids = rantaian(a.id, anakMap)
      slots[key] = { id: a.id, ids, kunci: ids.some(x => kunciIds.has(x)) }
    }

    const jSet = new Set(Object.keys(slots).map(k => k.split('|')[1]))
    let jantina = 'LP'
    if (!sebab) {
      if (jSet.has('C')) {
        if (jSet.size === 1) jantina = 'C'
        else sebab = 'Campur Campuran & L/P'
      } else if (jSet.has('L') && !jSet.has('P')) jantina = 'L'
      else if (jSet.has('P') && !jSet.has('L')) jantina = 'P'
    }
    const a0 = list[0]
    const kunciUmur = mod === 'terbuka'
      ? (Object.values(slots).some(s => s.kunci) ? [...tanda] : [])
      : [...new Set(Object.entries(slots).filter(([, s]) => s.kunci).map(([k]) => k.split('|')[0]))]
    const kq = a0.kuotaJantina
    return {
      id: `m${++seq}`, nama,
      mod: mod || 'ikut', jantina,
      kumpulan: a0.isIndividu === false || (a0.isIndividu == null && a0.jenisAcara === 'relay'),
      corak: CORAK_DARI[a0.peringkat] || 'tf',
      tanda: [...tanda],
      had: a0.hadAtletPerSekolah ?? 1, saiz: a0.saizPasukan ?? 4, simpanan: a0.simpananPasukan ?? 0,
      kuotaJantina: kq ? { L: kq.L, P: kq.P } : null,
      slots, kunciUmur, kunciBaris: Object.values(slots).some(s => s.kunci),
      kompleks: !!sebab, sebab,
      bilAcara: Object.values(slots).reduce((n, s) => n + s.ids.length, 0),
    }
  })
}

/**
 * rows: baris kini — baris dari bacaMatriks diberi { asal: {tanda, had, saiz, simpanan, kuotaJantina}, padam }
 *   atau baris baharu { baru: true, nama, mod, jantina, kumpulan, corak, tanda, had, saiz, simpanan, kuotaJantina }.
 * Pulang { cipta: [{id,data}], padam: [id], kemas: [{id, data}], ralat: string|null }
 */
export function rancangUbahMatriks({ rows = [], kumpulan = [], had, kejDefaultLorong = 8, noMula = 101 }) {
  const ciptaBaris = []
  const padam = []
  const kemasMap = {}
  let ralat = null
  const kemas = (ids, data) => ids.forEach(id => { kemasMap[id] = { ...(kemasMap[id] || {}), ...data } })
  const hadBaris = r => (r.kumpulan
    ? { pasukan: Number(r.had) || 1, saiz: Number(r.saiz) || 4, simpanan: Math.max(0, Number(r.simpanan) || 0) }
    : { atlet: Number(r.had) || 1 })
  const asBaris = (r, patch) => ({
    nama: r.nama, corak: r.corak, mod: r.mod, jantina: r.jantina, kumpulan: r.kumpulan,
    tanda: r.tanda, had: hadBaris(r), kuotaJantina: r.kuotaJantina, ...patch,
  })

  rows.forEach(r => {
    if (r.kompleks) return
    if (r.baru) {
      if (!r.padam && r.tanda.length) ciptaBaris.push(asBaris(r))
      return
    }
    const slotList = Object.entries(r.slots || {})
    if (r.padam) {
      if (slotList.some(([, s]) => s.kunci)) { ralat = `${r.nama}: ada pendaftaran / heat — tidak boleh dipadam`; return }
      slotList.forEach(([, s]) => padam.push(...s.ids))
      return
    }
    const asal = r.asal || {}
    const dipadamKey = new Set()

    if (r.mod === 'terbuka') {
      const sama = r.tanda.length === asal.tanda.length && r.tanda.every(k => asal.tanda.includes(k))
      if (!sama) {
        const hilang = asal.tanda.filter(k => !r.tanda.includes(k))
        if (hilang.length && r.kunciUmur?.length) { ralat = `${r.nama}: umur berkunci tidak boleh dibuang`; return }
        if (r.tanda.length < 2) { ralat = `${r.nama}: Terbuka perlu sekurang-kurangnya 2 umur`; return }
        const label = kumpulan.filter(g => r.tanda.includes(g.kunci)).map(g => g.label).join('/')
        slotList.forEach(([key, s]) => {
          const j = key.split('|')[1]
          const jl = j === 'C' ? 'Campuran' : j === 'L' ? 'Lelaki' : 'Perempuan'
          kemas(s.ids, { kategoriTerbuka: kodTerbuka(kumpulan, r.tanda, j), kelas: `${jl} ${label}`, namaAcara: `${r.nama} ${jl} ${label}` })
        })
      }
    } else {
      const tambah = r.tanda.filter(k => !asal.tanda.includes(k))
      const buang = asal.tanda.filter(k => !r.tanda.includes(k))
      buang.forEach(k => slotList.filter(([key]) => key.startsWith(`${k}|`)).forEach(([key, s]) => {
        if (s.kunci) { ralat = `${r.nama} ${k}: ada pendaftaran / heat — tidak boleh dipadam`; return }
        padam.push(...s.ids); dipadamKey.add(key)
      }))
      if (tambah.length) {
        // Jantina slot sedia ada (cth hanya L) — ikut jantina baris; U dicipta hanya jika kategori ada
        ciptaBaris.push(asBaris(r, { tanda: tambah, mod: 'ikut' }))
      }
    }

    // Had / saiz / kuota berubah → kemas semua acara yang kekal (termasuk anak)
    const tukar = {}
    if (String(r.had) !== String(asal.had)) tukar.hadAtletPerSekolah = Number(r.had) || 1
    if (r.kumpulan) {
      if (String(r.saiz) !== String(asal.saiz)) tukar.saizPasukan = Number(r.saiz) || 4
      if (String(r.simpanan) !== String(asal.simpanan)) tukar.simpananPasukan = Math.max(0, Number(r.simpanan) || 0)
    }
    const kq = r.kuotaJantina, kqa = asal.kuotaJantina
    if (JSON.stringify(kq || null) !== JSON.stringify(kqa || null)) tukar.kuotaJantina = kq || null
    if (Object.keys(tukar).length) {
      slotList.filter(([key]) => !dipadamKey.has(key)).forEach(([, s]) => kemas(s.ids, tukar))
    }
  })

  const cipta = ciptaBaris.length ? binaDocAcara({ baris: ciptaBaris, kumpulan, had, kejDefaultLorong, mula: noMula }) : []
  const padamSet = new Set(padam)
  return {
    cipta,
    padam: [...padamSet],
    kemas: Object.entries(kemasMap).filter(([id]) => !padamSet.has(id)).map(([id, data]) => ({ id, data })),
    ralat,
  }
}

// Jenis kumpulan baris baharu — teka dari nama (sama seperti Pembina)
export const kumpulanDariNama = nama => jenisDariNama(nama) === 'relay'
