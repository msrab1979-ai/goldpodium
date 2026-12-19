/**
 * SusunJadual — tab "Jadual" dalam Acara & Jadual.
 *
 * Admin isi tarikh + masa mula setiap hari + minit setiap acara; sistem kira masa
 * berturutan. Slot bukan acara (Rehearsal / Latihan / Perasmian / Rehat / Solat /
 * Majlis Hadiah / Lain-lain) disusun sebaris (jadualKhas) — tiada nombor acara.
 * Hari tanpa acara (persediaan, rehearsal) dibenarkan; hari disusun ikut tarikh.
 * Semua skrin lain (StartList Tab Hari, SchoolLanding, CetakKeputusan, pencatat)
 * baca tarikh/masa dari doc acara — jadi satu simpanan di sini terus sync.
 *
 * Nombor acara ikut susunan (hari 1 → 101.., hari 2 → 201..) HANYA sebelum ada
 * pendaftaran atau heat: noAcara ialah ID dokumen yang dirujuk heat/pendaftaran/pingat.
 * Selepas itu nombor dikunci — masa/tarikh masih boleh diubah.
 */

import { useState, useEffect, useMemo } from 'react'
import { collection, doc, getDoc, limit, query } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { getDocsPelayan } from '../../utils/bacaPelayan'
import {
  SELANG_PILIHAN, susunAwal, kiraMasa, rancangNombor, semakUrutanAnak, masaKeMinit, minitKeMasa,
  labelHari, susunHariIkutTarikh,
} from '../../utils/jadualUtils'
import { simpanJadual } from '../../utils/acaraSimpan'
import { useBelumSimpan } from '../../hooks/useBelumSimpan'

// Slot bukan acara — warna + label sama di senarai jadual dan butang tambah.
// `atas` = slot biasanya sebelum acara bermula → ditambah di atas hari, bukan di bawah.
const SLOT_PANTAS = [
  { jenis: 'rehearsal', atas: true, perkara: 'Rehearsal', minit: 60, label: 'REHEARSAL', cls: 'bg-purple-50 border-purple-200 text-purple-800' },
  { jenis: 'latihan', atas: true, perkara: 'Latihan', minit: 60, label: 'LATIHAN', cls: 'bg-purple-50 border-purple-200 text-purple-800' },
  { jenis: 'perasmian', atas: true, perkara: 'Perasmian', minit: 30, label: 'PERASMIAN', cls: 'bg-yellow-50 border-yellow-300 text-yellow-900' },
  { jenis: 'rehat', perkara: 'Rehat', minit: 20, label: 'REHAT', cls: 'bg-orange-50 border-orange-200 text-orange-900' },
  { jenis: 'solat', perkara: 'Solat', minit: 30, label: 'SOLAT', cls: 'bg-green-50 border-green-200 text-green-900' },
  { jenis: 'hadiah', perkara: 'Majlis Hadiah', minit: 30, label: 'HADIAH', cls: 'bg-amber-50 border-amber-200 text-amber-900' },
  { jenis: 'lain', perkara: '', minit: 30, label: 'LAIN-LAIN', cls: 'bg-gray-50 border-gray-300 text-gray-800', butang: 'Lain-lain (taip sendiri)' },
]
const GAYA_SLOT = Object.fromEntries(SLOT_PANTAS.map(s => [s.jenis, s]))
GAYA_SLOT.perasmian_penutup = { ...GAYA_SLOT.perasmian, label: 'PENUTUP' }
const gayaSlot = j => GAYA_SLOT[j] || GAYA_SLOT.lain

function labelPeringkat(a) {
  if (['saringan_qf', 'saringan_sf', 'saringan'].includes(a.peringkat)) return { t: 'Saringan', c: 'bg-indigo-100 text-indigo-800' }
  if (a.peringkat === 'separuh_akhir') return { t: 'Separuh Akhir', c: 'bg-sky-100 text-sky-800' }
  if (a.parentAcaraId) return { t: 'Final', c: 'bg-green-100 text-green-800' }
  return { t: 'Terus Final', c: 'bg-green-100 text-green-800' }
}

let slotSeq = 0

function tambahTarikh(t, n) {
  if (!t) return ''
  const d = new Date(t)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

export default function SusunJadual({ schoolId, kejId, acaraList, onSaved }) {
  const base = `tenants/${schoolId}/kejohanan/${kejId}`
  const acaraMap = useMemo(() => Object.fromEntries(acaraList.map(a => [a.id, a])), [acaraList])

  const [dimuat, setDimuat]   = useState(false)
  const [hariList, setHariList] = useState([''])
  const [mulaHari, setMulaHari] = useState(['08:00'])
  const [selang, setSelang]   = useState(10)
  const [items, setItems]     = useState([])
  const [slotPadam, setSlotPadam] = useState([])
  const [kunci, setKunci]     = useState({ nombor: false, sebab: '', jadualLama: false })
  const [ikutSusunan, setIkutSusunan] = useState(true)
  const [saving, setSaving]   = useState(false)
  const [err, setErr]         = useState('')
  const [siap, setSiap]       = useState(false)
  const [diubah, setDiubah]   = useState(false)  // ada perubahan sejak simpan terakhir
  const tandaUbah = () => { setSiap(false); setDiubah(true) }

  useBelumSimpan('susunJadual', diubah && !saving,
    'Jadual ada perubahan yang belum disimpan. Tekan "Simpan Jadual" dahulu — jika keluar sekarang, perubahan masa, slot dan hari akan hilang.')

  useEffect(() => {
    let batal = false
    async function muat() {
      const [slotSnap, kejSnap, pendSnap, heatSnap, jadSnap] = await Promise.all([
        getDocsPelayan(collection(db, `${base}/jadualKhas`)).catch(() => ({ docs: [] })),
        getDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejId)).catch(() => null),
        getDocsPelayan(query(collection(db, `${base}/pendaftaran`), limit(1))).catch(() => ({ empty: true })),
        getDocsPelayan(query(collection(db, `${base}/heat`), limit(1))).catch(() => ({ empty: true })),
        getDocsPelayan(query(collection(db, `${base}/jadual`), limit(1))).catch(() => ({ empty: true })),
      ])
      if (batal) return
      const slots = slotSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      const tarikhUnik = [...new Set([...acaraList.map(a => a.tarikhAcara), ...slots.map(s => s.tarikhAcara)].filter(Boolean))].sort()
      const kej = kejSnap?.exists() ? kejSnap.data() : {}
      const hari = tarikhUnik.length ? tarikhUnik : [kej.tarikhMula || '']
      // Masa mula setiap hari = masa terawal acara/slot hari itu (lalai: terawal keseluruhan, atau 08:00)
      const masaHari = t => [...acaraList.filter(a => a.tarikhAcara === t), ...slots.filter(x => x.tarikhAcara === t)]
        .map(x => masaKeMinit(x.masa)).filter(m => m !== null)
      const semua = hari.flatMap(masaHari)
      const lalai = semua.length ? minitKeMasa(Math.min(...semua)) : '08:00'
      setHariList(hari)
      setMulaHari(hari.map(t => { const m = masaHari(t); return m.length ? minitKeMasa(Math.min(...m)) : lalai }))
      setItems(susunAwal(acaraList, slots, hari))
      const adaPend = !pendSnap.empty, adaHeat = !heatSnap.empty
      const nomborKunci = adaPend || adaHeat || !jadSnap.empty
      setKunci({
        nombor: nomborKunci,
        jadualLama: !jadSnap.empty,
        sebab: adaHeat ? 'heat sudah dijana' : adaPend ? 'pendaftaran sudah bermula' : !jadSnap.empty ? 'kejohanan guna jadual lama' : '',
      })
      setIkutSusunan(!nomborKunci)
      setDimuat(true)
    }
    muat()
    return () => { batal = true }
  }, [base, acaraList]) // eslint-disable-line react-hooks/exhaustive-deps

  const masaMap  = useMemo(() => kiraMasa(items, hariList, mulaHari, selang), [items, hariList, mulaHari, selang])
  const nomborBaru = useMemo(() => (ikutSusunan && !kunci.nombor ? rancangNombor(items, hariList.length) : null), [items, hariList, ikutSusunan, kunci.nombor])
  const salahUrutan = useMemo(() => semakUrutanAnak(items, acaraMap), [items, acaraMap])
  const noHari = useMemo(() => labelHari(items, hariList.length), [items, hariList])
  const namaHari = h => (noHari[h] ? `Hari ${noHari[h]}` : 'Hari tanpa acara')

  function gerak(idx, arah) {
    const j = idx + arah
    if (j < 0 || j >= items.length || items[j].hari !== items[idx].hari) return
    setItems(x => { const n = [...x]; [n[idx], n[j]] = [n[j], n[idx]]; return n })
    tandaUbah()
  }
  function tukarHari(idx, h) {
    setItems(x => {
      const n = [...x]
      const [asal] = n.splice(idx, 1)
      const it = { ...asal, hari: h }
      const akhir = n.map(i => i.hari).lastIndexOf(h)
      n.splice(akhir >= 0 ? akhir + 1 : n.filter(i => i.hari < h).length, 0, it)
      return n
    })
    tandaUbah()
  }
  function tambahSlot(h, s) {
    setItems(x => {
      const n = [...x]
      const awal = n.findIndex(i => i.hari === h)
      const akhir = n.map(i => i.hari).lastIndexOf(h)
      const pos = s.atas && awal >= 0 ? awal : akhir >= 0 ? akhir + 1 : n.filter(i => i.hari < h).length
      n.splice(pos, 0, { jenis: 'slot', id: `baru${++slotSeq}`, hari: h, perkara: s.perkara, slotJenis: s.jenis, minit: s.minit })
      return n
    })
    tandaUbah()
  }
  function ubahItem(id, patch) { setItems(x => x.map(i => i.id === id ? { ...i, ...patch } : i)); tandaUbah() }
  function padamSlot(id) {
    if (!id.startsWith('baru')) setSlotPadam(p => [...p, id])
    setItems(x => x.filter(i => i.id !== id))
    tandaUbah()
  }
  // Tukar tarikh → hari disusun semula ikut tarikh (hari rehearsal naik ke atas sendiri)
  function tukarTarikh(h, v) {
    const r = susunHariIkutTarikh(hariList.map((x, i) => i === h ? v : x), mulaHari, items)
    setHariList(r.hariList); setMulaHari(r.mulaHari); setItems(r.items); tandaUbah()
  }
  function tambahHari(tanpaAcara) {
    const ada = hariList.filter(Boolean).sort()
    const t = tanpaAcara ? tambahTarikh(ada[0], -1) : tambahTarikh(ada[ada.length - 1], 1)
    const r = susunHariIkutTarikh([...hariList, t], [...mulaHari, mulaHari[mulaHari.length - 1] || '08:00'], items)
    setHariList(r.hariList); setMulaHari(r.mulaHari); setItems(r.items); tandaUbah()
  }
  function buangHari(h) {
    if (items.some(i => i.hari === h && i.jenis === 'acara')) return setErr(`Pindahkan semua acara ${namaHari(h)} dahulu.`)
    setErr('')
    setSlotPadam(p => [...p, ...items.filter(i => i.hari === h && !String(i.id).startsWith('baru')).map(i => i.id)])
    setHariList(l => l.filter((_, i) => i !== h))
    setMulaHari(l => l.filter((_, i) => i !== h))
    setItems(x => x.filter(i => i.hari !== h).map(i => i.hari > h ? { ...i, hari: i.hari - 1 } : i))
    tandaUbah()
  }
  // Minit lalai — terpakai kepada SEMUA acara (boleh ubah satu-satu selepas itu)
  function tetapSemuaMinit(m) {
    setSelang(m)
    setItems(x => x.map(i => i.jenis === 'acara' ? { ...i, minit: m } : i))
    tandaUbah()
  }

  async function simpan() {
    setErr('')
    const kosong = hariList.findIndex(t => !t)
    if (kosong >= 0) return setErr(`Pilih tarikh untuk ${namaHari(kosong)}.`)
    if (new Set(hariList).size !== hariList.length) return setErr('Dua hari mempunyai tarikh yang sama.')
    setSaving(true)
    try {
      await simpanJadual({ schoolId, kejId, items, masaMap, peta: nomborBaru, slotPadam })
      setSlotPadam([])
      setSiap(true)
      setDiubah(false)
      onSaved()
    } catch (e) {
      setErr('Ralat: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  if (!dimuat) return <div className="py-16 text-center text-sm text-gray-400">Memuatkan…</div>
  if (acaraList.length === 0) {
    return <div className="bg-white border border-gray-200 rounded-2xl p-8 max-w-xl mx-auto text-center text-sm text-gray-600">Belum ada acara. Bina acara di tab Urus Acara dahulu.</div>
  }

  const kotak = 'h-11 border border-gray-300 rounded-lg px-3 text-[15px] font-semibold bg-white'
  const bilAcara = items.filter(i => i.jenis === 'acara').length
  const bilSlot = items.length - bilAcara
  const bilHariAcara = noHari.filter(Boolean).length

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <section className="bg-white border border-gray-200 rounded-2xl px-5 py-4 flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1.5 text-xs font-bold text-gray-500">MINIT SETIAP ACARA (SEMUA)
          <select value={selang} onChange={e => tetapSemuaMinit(Number(e.target.value))} className={kotak}>
            {SELANG_PILIHAN.map(m => <option key={m} value={m}>{m} minit</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700 min-h-[44px] ml-auto">
          <input type="checkbox" checked={ikutSusunan} disabled={kunci.nombor} onChange={e => { setIkutSusunan(e.target.checked); tandaUbah() }}
            className="w-5 h-5 accent-[#003399]" />
          Nombor acara ikut susunan
        </label>
      </section>

      <section className="bg-white border border-gray-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-700">
        <b>Petunjuk:</b>
        <span className="flex items-center gap-2">
          <span className="text-xs font-extrabold text-[#003399] bg-blue-50 border border-blue-200 rounded-md px-2 py-0.5">#101</span>
          Acara — ada nombor, start list, keputusan, pingat
        </span>
        <span className="flex items-center gap-2">
          <span className="text-xs font-extrabold text-purple-800 bg-purple-50 border border-purple-200 rounded-md px-2 py-0.5">SLOT</span>
          Bukan acara — tiada nombor, papar dalam jadual awam &amp; PDF
        </span>
      </section>

      {kunci.nombor && (
        <p className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-900">
          Nombor acara dikunci kerana {kunci.sebab}. Tarikh dan masa masih boleh diubah.
        </p>
      )}
      {salahUrutan.length > 0 && (
        <p className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-900">
          {salahUrutan.length} final / separuh akhir diletak sebelum saringannya: {salahUrutan.map(id => acaraMap[id]?.namaAcara || id).slice(0, 3).join(', ')}{salahUrutan.length > 3 ? '…' : ''}
        </p>
      )}

      {hariList.map((tarikh, h) => {
        const baris = items.map((it, idx) => ({ it, idx })).filter(x => x.it.hari === h)
        const akhirMasa = baris.length ? (() => { const m = masaMap[baris[baris.length - 1].it.id]; return minitKeMasa(masaKeMinit(m.masa) + m.minit) })() : null
        const tanpaAcara = !noHari[h]
        return (
          <section key={h} className={`bg-white rounded-2xl overflow-hidden border ${tanpaAcara ? 'border-2 border-purple-300' : 'border-gray-200'}`}>
            <div className={`px-5 py-3 flex flex-wrap items-center gap-3 ${tanpaAcara ? 'bg-purple-50' : 'bg-blue-50'}`}>
              <b className={`text-[15px] ${tanpaAcara ? 'text-purple-900' : 'text-blue-900'}`}>{namaHari(h)}</b>
              {tanpaAcara && <span className="text-[11px] font-extrabold text-white bg-purple-700 rounded-full px-2.5 py-0.5">PERSEDIAAN</span>}
              <input type="date" aria-label={`Tarikh ${namaHari(h)}`} value={tarikh} onChange={e => tukarTarikh(h, e.target.value)}
                className="h-10 border border-gray-300 rounded-lg px-2 text-sm bg-white" />
              <label className="flex items-center gap-1.5 text-sm font-semibold text-gray-700">Mula
                <input type="time" value={mulaHari[h] || '08:00'} aria-label={`Masa mula ${namaHari(h)}`}
                  onChange={e => { const v = e.target.value; setMulaHari(l => l.map((x, i) => i === h ? v : x)); tandaUbah() }}
                  className="h-10 border border-gray-300 rounded-lg px-2 text-sm bg-white" />
              </label>
              <span className="text-sm text-gray-600 flex-1">
                {baris.filter(x => x.it.jenis === 'acara').length} acara · {baris.filter(x => x.it.jenis === 'slot').length} slot{akhirMasa ? ` · tamat ${akhirMasa}` : ''}
              </span>
              {hariList.length > 1 && (
                <button type="button" onClick={() => buangHari(h)} className="text-sm text-red-700 min-h-[44px]">Buang hari</button>
              )}
            </div>
            <div className="divide-y divide-gray-100">
              {baris.length === 0 && (
                <p className="m-4 py-4 text-center text-sm text-gray-500 border-2 border-dashed border-gray-200 rounded-xl">Belum ada slot. Tambah di bawah.</p>
              )}
              {baris.map(({ it, idx }) => {
                const m = masaMap[it.id]
                if (it.jenis === 'slot') {
                  const g = gayaSlot(it.slotJenis)
                  return (
                    <div key={it.id} className={`flex flex-wrap items-center gap-2 px-4 py-2 ${g.cls}`}>
                      <Gerak onAtas={() => gerak(idx, -1)} onBawah={() => gerak(idx, 1)} />
                      <span className="w-14 text-sm font-bold">{m?.masa}</span>
                      <span className={`text-[11px] font-extrabold rounded-md border bg-white px-2 py-0.5 ${g.cls}`}>{g.label}</span>
                      <input value={it.perkara} onChange={e => ubahItem(it.id, { perkara: e.target.value })} aria-label="Nama slot"
                        placeholder="Taip nama, cth: Taklimat pengurus pasukan"
                        className="flex-1 min-w-[160px] h-10 border border-gray-200 rounded-lg px-2 text-sm font-bold bg-white text-gray-900" />
                      <input type="number" min={5} value={it.minit} onChange={e => ubahItem(it.id, { minit: Number(e.target.value) || 5 })} aria-label="Minit"
                        className="w-16 h-10 border border-gray-200 rounded-lg px-2 text-sm text-center bg-white text-gray-900" />
                      <span className="text-xs">minit</span>
                      {hariList.length > 1 && (
                        <select value={it.hari} onChange={e => tukarHari(idx, Number(e.target.value))} aria-label="Pindah hari"
                          className="h-10 border border-gray-300 rounded-lg px-1 text-sm bg-white text-gray-900">
                          {hariList.map((_, i) => <option key={i} value={i}>{namaHari(i)}</option>)}
                        </select>
                      )}
                      <button type="button" onClick={() => padamSlot(it.id)} className="min-h-[44px] px-2 text-sm text-red-700">Buang</button>
                    </div>
                  )
                }
                const a = acaraMap[it.id] || {}
                const p = labelPeringkat(a)
                return (
                  <div key={it.id} className={`flex flex-wrap items-center gap-2 px-4 py-2 ${salahUrutan.includes(it.id) ? 'bg-amber-50' : ''}`}>
                    <Gerak onAtas={() => gerak(idx, -1)} onBawah={() => gerak(idx, 1)} />
                    <span className="w-14 text-sm font-bold text-gray-900">{m?.masa}</span>
                    <span className="text-xs font-extrabold text-[#003399] bg-blue-50 border border-blue-200 rounded-md px-2 py-0.5">#{nomborBaru ? nomborBaru[it.id] : it.id}</span>
                    <span className="flex-1 min-w-[160px] text-sm text-gray-900">{a.namaAcara || it.id}</span>
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${p.c}`}>{p.t}</span>
                    <input type="number" min={1} value={it.minit ?? selang} onChange={e => ubahItem(it.id, { minit: Number(e.target.value) || selang })}
                      aria-label={`Minit ${a.namaAcara || it.id}`}
                      className="w-16 h-10 border border-gray-300 rounded-lg px-2 text-sm text-center bg-white" />
                    <span className="text-xs text-gray-600">minit</span>
                    {hariList.length > 1 && (
                      <select value={it.hari} onChange={e => tukarHari(idx, Number(e.target.value))} aria-label="Pindah hari"
                        className="h-10 border border-gray-300 rounded-lg px-1 text-sm bg-white">
                        {hariList.map((_, i) => <option key={i} value={i}>{namaHari(i)}</option>)}
                      </select>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-gray-100">
              <span className="text-sm font-semibold text-gray-700">Tambah slot:</span>
              {SLOT_PANTAS.map(s => (
                <button key={s.jenis} type="button" onClick={() => tambahSlot(h, s)}
                  className={`min-h-[44px] px-3.5 rounded-lg border border-dashed text-sm font-semibold hover:brightness-95 ${s.cls}`}>
                  + {s.butang || s.perkara}
                </button>
              ))}
            </div>
          </section>
        )
      })}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => tambahHari(false)}
          className="min-h-[48px] px-4 rounded-xl border-2 border-dashed border-gray-400 bg-white text-sm font-bold text-gray-800">
          + Tambah hari pertandingan
        </button>
        <button type="button" onClick={() => tambahHari(true)}
          className="min-h-[48px] px-4 rounded-xl border-2 border-dashed border-purple-300 bg-purple-50 text-sm font-bold text-purple-800">
          + Tambah hari tanpa acara (rehearsal / latihan)
        </button>
        <span className="text-sm text-gray-600">Hari disusun sendiri ikut tarikh.</span>
      </div>

      <section className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm text-green-900">
        <b>Satu jadual, terus muncul di:</b> Start List · Halaman Awam · Pencatat · Cetak Keputusan · Buku Kejohanan
      </section>

      {/* Bar simpan melekat — sentiasa nampak; amber bila ada perubahan belum disimpan */}
      <div className={`sticky bottom-0 z-20 rounded-2xl border-2 shadow-lg px-4 py-3 flex flex-wrap items-center gap-3 ${
        diubah ? 'bg-amber-50 border-amber-400' : 'bg-white border-[#003399]'}`}>
        <div className="flex-1 min-w-[220px] text-sm text-gray-800">
          {diubah
            ? <p><b className="text-amber-800">Ada perubahan belum disimpan.</b> Tekan Simpan Jadual bila selesai.</p>
            : siap
              ? <p className="font-bold text-green-700">✓ Jadual disimpan.</p>
              : <p><b className="text-[#003399]">{bilHariAcara} hari pertandingan</b> · {bilAcara} acara · {bilSlot} slot bukan acara</p>}
          {err && <p className="text-red-700 mt-0.5">{err}</p>}
        </div>
        <button onClick={simpan} disabled={saving}
          className="min-h-[52px] px-8 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-base font-bold rounded-xl">
          {saving ? 'Menyimpan…' : 'Simpan Jadual'}
        </button>
      </div>
    </div>
  )
}

function Gerak({ onAtas, onBawah }) {
  const cls = 'w-11 h-11 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 inline-flex items-center justify-center'
  return (
    <span className="flex gap-1">
      <button type="button" onClick={onAtas} aria-label="Naik" className={cls}>
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" /></svg>
      </button>
      <button type="button" onClick={onBawah} aria-label="Turun" className={cls}>
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
    </span>
  )
}
