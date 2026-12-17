/**
 * jadualUtils — Susun Jadual automatik (tab Jadual, AcaraSetup).
 *
 * SATU sumber: doc acara (tarikhAcara, masa, masaJangka). Slot rehat/solat dll:
 * koleksi jadualKhas { tarikhAcara, masa, perkara, jenis, minit }.
 * JANGAN tulis ke koleksi `jadual` — kosong untuk tenant GP.
 *
 * Item senarai: { jenis: 'acara', id, hari } | { jenis: 'slot', id, hari, perkara, slotJenis, minit }
 * `hari` = indeks 0.. dalam senarai tarikh.
 */

export const SELANG_PILIHAN = [5, 10, 15, 20, 30]

export function masaKeMinit(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export function minitKeMasa(n) {
  const h = Math.floor(n / 60) % 24
  return `${String(h).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
}

const noNum = a => Number(a.noAcara || a.id) || 0

// Susunan awal: ikut tarikh → masa → nombor. Acara tanpa tarikh masuk hari pertama.
// Anak (SF/Final) tanpa tarikh diletak selepas semua acara induk hari itu (ikut nombor).
export function susunAwal(acaraList = [], slotList = [], hariList = []) {
  const hariIdx = t => {
    const i = hariList.indexOf(t)
    return i >= 0 ? i : 0
  }
  const items = [
    ...acaraList.map(a => ({ jenis: 'acara', id: a.id, hari: a.tarikhAcara ? hariIdx(a.tarikhAcara) : 0,
      _m: masaKeMinit(a.masa), _n: noNum(a) })),
    ...slotList.map(s => ({ jenis: 'slot', id: s.id, hari: hariIdx(s.tarikhAcara), perkara: s.perkara || '',
      slotJenis: s.jenis || 'lain', minit: Number(s.minit) || 20, _m: masaKeMinit(s.masa), _n: 0 })),
  ]
  items.sort((a, b) =>
    a.hari - b.hari ||
    (a._m ?? 1e9) - (b._m ?? 1e9) ||
    a._n - b._n)
  return items.map(x => {
    const o = { ...x }
    delete o._m
    delete o._n
    return o
  })
}

// Kira masa setiap item: berturutan dalam setiap hari dari `mula`, acara = selang minit, slot = minitnya.
// Pulang { [id]: { tarikh, masa, minit } }
export function kiraMasa(items, hariList, mula = '08:00', selang = 10) {
  const kini = hariList.map(() => masaKeMinit(mula) ?? 480)
  const hasil = {}
  items.forEach(it => {
    const h = Math.min(it.hari, hariList.length - 1)
    const minit = it.jenis === 'slot' ? (Number(it.minit) || 20) : selang
    hasil[it.id] = { tarikh: hariList[h] || '', masa: minitKeMasa(kini[h]), minit }
    kini[h] += minit
  })
  return hasil
}

// Nombor baharu ikut susunan: hari 1 → 101.., hari 2 → 201.. Jika mana-mana hari
// melebihi 99 acara, nombor berterusan dari 101 merentas hari.
export function rancangNombor(items, bilHari) {
  const acara = items.filter(i => i.jenis === 'acara')
  const perHari = Array.from({ length: bilHari }, (_, h) => acara.filter(i => Math.min(i.hari, bilHari - 1) === h))
  const peta = {}
  if (perHari.some(x => x.length > 99)) {
    acara.forEach((it, i) => { peta[it.id] = String(101 + i) })
  } else {
    perHari.forEach((list, h) => list.forEach((it, i) => { peta[it.id] = String((h + 1) * 100 + i + 1) }))
  }
  return peta
}

// Anak mesti selepas induk (hari lebih lewat, atau hari sama dan kedudukan selepas).
// Pulang senarai id anak yang tersalah susun.
export function semakUrutanAnak(items, acaraMap) {
  const pos = {}
  items.forEach((it, i) => { pos[it.id] = { i, hari: it.hari } })
  return items.filter(it => {
    if (it.jenis !== 'acara') return false
    const p = acaraMap[it.id]?.parentAcaraId
    if (!p || !pos[p]) return false
    const a = pos[it.id], b = pos[p]
    return a.hari < b.hari || (a.hari === b.hari && a.i < b.i)
  }).map(it => it.id)
}

// Remap kunci objek (cth finalSetup.overrideByAcara) ikut peta nombor lama → baharu
export function remapKunci(obj = {}, peta = {}) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [peta[k] || k, v]))
}
