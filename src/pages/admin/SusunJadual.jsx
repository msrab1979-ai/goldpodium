/**
 * SusunJadual — tab "Jadual" dalam Acara & Jadual.
 *
 * Admin isi tarikh setiap hari + masa mula + minit setiap acara; sistem kira masa
 * berturutan. Rehat / Solat / Perasmian / Majlis Hadiah disusun sebaris (jadualKhas).
 * Semua skrin lain (StartList Tab Hari, SchoolLanding, CetakKeputusan, pencatat)
 * baca tarikh/masa dari doc acara — jadi satu simpanan di sini terus sync.
 *
 * Nombor acara ikut susunan (hari 1 → 101.., hari 2 → 201..) HANYA sebelum ada
 * pendaftaran atau heat: noAcara ialah ID dokumen yang dirujuk heat/pendaftaran/pingat.
 * Selepas itu nombor dikunci — masa/tarikh masih boleh diubah.
 */

import { useState, useEffect, useMemo } from 'react'
import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore'
import { db } from '../../firebase/config'
import {
  SELANG_PILIHAN, susunAwal, kiraMasa, rancangNombor, semakUrutanAnak, masaKeMinit, minitKeMasa,
} from '../../utils/jadualUtils'
import { simpanJadual } from '../../utils/acaraSimpan'

const SLOT_PANTAS = [
  { jenis: 'rehat', perkara: 'Rehat', minit: 20 },
  { jenis: 'solat', perkara: 'Solat', minit: 30 },
  { jenis: 'perasmian', perkara: 'Perasmian', minit: 30 },
  { jenis: 'hadiah', perkara: 'Majlis Hadiah', minit: 30 },
]

function labelPeringkat(a) {
  if (['saringan_qf', 'saringan_sf', 'saringan'].includes(a.peringkat)) return { t: 'Saringan', c: 'bg-indigo-100 text-indigo-800' }
  if (a.peringkat === 'separuh_akhir') return { t: 'Separuh Akhir', c: 'bg-sky-100 text-sky-800' }
  if (a.parentAcaraId) return { t: 'Final', c: 'bg-green-100 text-green-800' }
  return { t: 'Terus Final', c: 'bg-green-100 text-green-800' }
}

let slotSeq = 0

export default function SusunJadual({ schoolId, kejId, acaraList, onSaved }) {
  const base = `tenants/${schoolId}/kejohanan/${kejId}`
  const acaraMap = useMemo(() => Object.fromEntries(acaraList.map(a => [a.id, a])), [acaraList])

  const [dimuat, setDimuat]   = useState(false)
  const [hariList, setHariList] = useState([''])
  const [mula, setMula]       = useState('08:00')
  const [selang, setSelang]   = useState(10)
  const [items, setItems]     = useState([])
  const [slotPadam, setSlotPadam] = useState([])
  const [kunci, setKunci]     = useState({ nombor: false, sebab: '', jadualLama: false })
  const [ikutSusunan, setIkutSusunan] = useState(true)
  const [saving, setSaving]   = useState(false)
  const [err, setErr]         = useState('')
  const [siap, setSiap]       = useState(false)

  useEffect(() => {
    let batal = false
    async function muat() {
      const [slotSnap, kejSnap, pendSnap, heatSnap, jadSnap] = await Promise.all([
        getDocs(collection(db, `${base}/jadualKhas`)).catch(() => ({ docs: [] })),
        getDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejId)).catch(() => null),
        getDocs(query(collection(db, `${base}/pendaftaran`), limit(1))).catch(() => ({ empty: true })),
        getDocs(query(collection(db, `${base}/heat`), limit(1))).catch(() => ({ empty: true })),
        getDocs(query(collection(db, `${base}/jadual`), limit(1))).catch(() => ({ empty: true })),
      ])
      if (batal) return
      const slots = slotSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      const tarikhUnik = [...new Set([...acaraList.map(a => a.tarikhAcara), ...slots.map(s => s.tarikhAcara)].filter(Boolean))].sort()
      const kej = kejSnap?.exists() ? kejSnap.data() : {}
      const hari = tarikhUnik.length ? tarikhUnik : [kej.tarikhMula || '']
      const masaAda = acaraList.map(a => masaKeMinit(a.masa)).filter(m => m !== null)
      setHariList(hari)
      if (masaAda.length) setMula(minitKeMasa(Math.min(...masaAda)))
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

  const masaMap  = useMemo(() => kiraMasa(items, hariList, mula, selang), [items, hariList, mula, selang])
  const nomborBaru = useMemo(() => (ikutSusunan && !kunci.nombor ? rancangNombor(items, hariList.length) : null), [items, hariList, ikutSusunan, kunci.nombor])
  const salahUrutan = useMemo(() => semakUrutanAnak(items, acaraMap), [items, acaraMap])

  function gerak(idx, arah) {
    const j = idx + arah
    if (j < 0 || j >= items.length || items[j].hari !== items[idx].hari) return
    setItems(x => { const n = [...x]; [n[idx], n[j]] = [n[j], n[idx]]; return n })
    setSiap(false)
  }
  function tukarHari(idx, h) {
    setItems(x => {
      const n = [...x]
      const [asal] = n.splice(idx, 1)
      const it = { ...asal, hari: h }
      const akhir = n.map(i => i.hari).lastIndexOf(h)
      n.splice(akhir + 1, 0, it)
      return n
    })
    setSiap(false)
  }
  function tambahSlot(h, s) {
    setItems(x => {
      const n = [...x]
      const akhir = n.map(i => i.hari).lastIndexOf(h)
      n.splice(akhir + 1, 0, { jenis: 'slot', id: `baru${++slotSeq}`, hari: h, perkara: s.perkara, slotJenis: s.jenis, minit: s.minit })
      return n
    })
    setSiap(false)
  }
  function ubahSlot(id, patch) { setItems(x => x.map(i => i.id === id ? { ...i, ...patch } : i)); setSiap(false) }
  function padamSlot(id) {
    if (!id.startsWith('baru')) setSlotPadam(p => [...p, id])
    setItems(x => x.filter(i => i.id !== id))
    setSiap(false)
  }
  function tambahHari() {
    const akhir = hariList[hariList.length - 1]
    let next = ''
    if (akhir) { const d = new Date(akhir); d.setDate(d.getDate() + 1); next = d.toISOString().slice(0, 10) }
    setHariList(h => [...h, next]); setSiap(false)
  }
  function buangHari(h) {
    if (items.some(i => i.hari === h)) return setErr(`Pindahkan semua acara Hari ${h + 1} dahulu.`)
    setHariList(l => l.filter((_, i) => i !== h))
    setItems(x => x.map(i => i.hari > h ? { ...i, hari: i.hari - 1 } : i))
  }

  async function simpan() {
    setErr('')
    const kosong = hariList.findIndex(t => !t)
    if (kosong >= 0) return setErr(`Pilih tarikh untuk Hari ${kosong + 1}.`)
    if (new Set(hariList).size !== hariList.length) return setErr('Dua hari mempunyai tarikh yang sama.')
    setSaving(true)
    try {
      await simpanJadual({ schoolId, kejId, items, masaMap, peta: nomborBaru, slotPadam })
      setSlotPadam([])
      setSiap(true)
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

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <section className="bg-white border border-gray-200 rounded-2xl px-5 py-4 flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1.5 text-xs font-bold text-gray-500">MULA
          <input type="time" value={mula} onChange={e => { setMula(e.target.value); setSiap(false) }} className={kotak} />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-bold text-gray-500">SETIAP ACARA
          <select value={selang} onChange={e => { setSelang(Number(e.target.value)); setSiap(false) }} className={kotak}>
            {SELANG_PILIHAN.map(m => <option key={m} value={m}>{m} minit</option>)}
          </select>
        </label>
        <button type="button" onClick={tambahHari} className="h-11 px-4 rounded-lg border border-dashed border-gray-400 text-sm font-semibold text-gray-700">
          + Hari {hariList.length + 1}
        </button>
        <label className="flex items-center gap-2 text-sm text-gray-700 min-h-[44px] ml-auto">
          <input type="checkbox" checked={ikutSusunan} disabled={kunci.nombor} onChange={e => { setIkutSusunan(e.target.checked); setSiap(false) }}
            className="w-5 h-5 accent-[#003399]" />
          Nombor acara ikut susunan
        </label>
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
        return (
          <section key={h} className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 bg-blue-50 flex flex-wrap items-center gap-3">
              <b className="text-[15px] text-blue-900">Hari {h + 1}</b>
              <input type="date" aria-label={`Tarikh hari ${h + 1}`} value={tarikh}
                onChange={e => { const v = e.target.value; setHariList(l => l.map((x, i) => i === h ? v : x)); setSiap(false) }}
                className="h-10 border border-gray-300 rounded-lg px-2 text-sm bg-white" />
              <span className="text-sm text-gray-600 flex-1">{baris.filter(x => x.it.jenis === 'acara').length} acara{akhirMasa ? ` · tamat ${akhirMasa}` : ''}</span>
              {hariList.length > 1 && (
                <button type="button" onClick={() => buangHari(h)} className="text-sm text-red-700 min-h-[44px]">Buang hari</button>
              )}
            </div>
            <div className="divide-y divide-gray-100">
              {baris.map(({ it, idx }) => {
                const m = masaMap[it.id]
                if (it.jenis === 'slot') {
                  return (
                    <div key={it.id} className="flex flex-wrap items-center gap-2 px-4 py-2 bg-amber-50">
                      <Gerak onAtas={() => gerak(idx, -1)} onBawah={() => gerak(idx, 1)} />
                      <span className="w-14 text-sm text-amber-900 font-semibold">{m?.masa}</span>
                      <input value={it.perkara} onChange={e => ubahSlot(it.id, { perkara: e.target.value })} aria-label="Nama slot"
                        className="flex-1 min-w-[140px] h-10 border border-amber-200 rounded-lg px-2 text-sm font-bold bg-white" />
                      <input type="number" min={5} value={it.minit} onChange={e => ubahSlot(it.id, { minit: Number(e.target.value) || 5 })} aria-label="Minit"
                        className="w-16 h-10 border border-amber-200 rounded-lg px-2 text-sm text-center bg-white" />
                      <span className="text-xs text-amber-800">minit</span>
                      <button type="button" onClick={() => padamSlot(it.id)} className="min-h-[44px] px-2 text-sm text-red-700">Buang</button>
                    </div>
                  )
                }
                const a = acaraMap[it.id] || {}
                const p = labelPeringkat(a)
                return (
                  <div key={it.id} className={`flex flex-wrap items-center gap-2 px-4 py-2 ${salahUrutan.includes(it.id) ? 'bg-amber-50' : ''}`}>
                    <Gerak onAtas={() => gerak(idx, -1)} onBawah={() => gerak(idx, 1)} />
                    <b className="w-12 text-[#003399] text-sm">{nomborBaru ? nomborBaru[it.id] : it.id}</b>
                    <span className="w-14 text-sm text-gray-600">{m?.masa}</span>
                    <span className="flex-1 min-w-[160px] text-sm text-gray-900">{a.namaAcara || it.id}</span>
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${p.c}`}>{p.t}</span>
                    {hariList.length > 1 && (
                      <select value={it.hari} onChange={e => tukarHari(idx, Number(e.target.value))} aria-label="Pindah hari"
                        className="h-10 border border-gray-300 rounded-lg px-1 text-sm bg-white">
                        {hariList.map((_, i) => <option key={i} value={i}>Hari {i + 1}</option>)}
                      </select>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-gray-100">
              {SLOT_PANTAS.map(s => (
                <button key={s.jenis} type="button" onClick={() => tambahSlot(h, s)}
                  className="min-h-[44px] px-4 rounded-full border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  + {s.perkara}
                </button>
              ))}
            </div>
          </section>
        )
      })}

      <section className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm text-green-900">
        <b>Satu jadual, terus muncul di:</b> Start List · Halaman Awam · Pencatat · Cetak Keputusan · Buku Kejohanan
      </section>

      {err && <p className="text-sm text-red-700">{err}</p>}
      {siap && <p className="text-sm font-bold text-green-700">Jadual disimpan.</p>}

      <button onClick={simpan} disabled={saving}
        className="w-full min-h-[56px] bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-base font-bold rounded-xl">
        {saving ? 'Menyimpan…' : 'Simpan Jadual'}
      </button>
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
