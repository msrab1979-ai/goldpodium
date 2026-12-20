/**
 * SenaraiKelasPanel — Senarai Kelas Standard (mod Rumah Sukan), admin Rumah Sukan.
 * Nama kelas + julat tahun → "1 UNTEL" … "6 MAWAR". PP pilih dari dropdown (tiada taip bebas);
 * import Excel tolak kelas luar senarai. Kosong = taip bebas (perangai asal).
 */
import { useState, useEffect } from 'react'
import {
  bacaKelasStandard, simpanKelasStandard, janaSenaraiKelas, pecahNamaKelas, susunKelas, kemasKelas,
} from '../utils/kelasUtils'

const TAHUN = [1, 2, 3, 4, 5, 6]

export default function SenaraiKelasPanel({ schoolId }) {
  const [buka,     setBuka]     = useState(false)
  const [namaTeks, setNamaTeks] = useState('')
  const [dari,     setDari]     = useState(1)
  const [hingga,   setHingga]   = useState(6)
  const [senarai,  setSenarai]  = useState([])
  const [tersimpan, setTersimpan] = useState([])
  const [tambah,   setTambah]   = useState('')
  const [simpan,   setSimpan]   = useState(false)
  const [mesej,    setMesej]    = useState('')

  useEffect(() => {
    if (!schoolId) return
    bacaKelasStandard(schoolId, true).then(cfg => {
      if (!cfg) return
      setNamaTeks((cfg.nama || []).join(', '))
      setDari(cfg.tahunDari || 1)
      setHingga(cfg.tahunHingga || 6)
      setSenarai(cfg.senarai || [])
      setTersimpan(cfg.senarai || [])
    })
  }, [schoolId])

  const berubah = JSON.stringify(senarai) !== JSON.stringify(tersimpan)

  function jana() {
    const nama = pecahNamaKelas(namaTeks)
    if (!nama.length) return setMesej('Taip nama kelas dahulu (cth: UNTEL, LILI, MAWAR).')
    if (Number(dari) > Number(hingga)) return setMesej('Tahun "dari" mesti ≤ tahun "hingga".')
    setMesej('')
    setSenarai(janaSenaraiKelas(nama, dari, hingga))
  }

  function tambahSatu() {
    const k = kemasKelas(tambah)
    if (!k) return
    if (!/\d/.test(k)) return setMesej('Kelas mesti bermula dengan tahun (cth: 4 MELUR).')
    setSenarai(s => susunKelas([...new Set([...s, k])]))
    setTambah(''); setMesej('')
  }

  async function handleSimpan(list = senarai) {
    setSimpan(true); setMesej('')
    try {
      const r = await simpanKelasStandard(schoolId, { nama: pecahNamaKelas(namaTeks), tahunDari: dari, tahunHingga: hingga, senarai: list })
      setSenarai(r.senarai); setTersimpan(r.senarai)
      setMesej(r.senarai.length ? `✅ ${r.senarai.length} kelas disimpan. PP kini pilih kelas dari senarai.` : '✅ Senarai dikosongkan — PP taip kelas bebas.')
    } catch (e) { setMesej('Gagal simpan: ' + e.message) }
    setSimpan(false)
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl">
      <button type="button" onClick={() => setBuka(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-left">
        <span>
          <span className="text-sm font-bold text-gray-800">📚 Senarai Kelas</span>
          <span className="ml-2 text-xs text-gray-500">
            {tersimpan.length ? `${tersimpan.length} kelas · PP pilih dari senarai` : 'Belum ditetapkan — PP taip kelas bebas'}
          </span>
        </span>
        <span className="text-gray-400 text-xs">{buka ? '▲' : '▼'}</span>
      </button>

      {buka && (
        <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3">
          <div className="grid sm:grid-cols-[1fr_auto_auto_auto] gap-2 items-end">
            <label className="block">
              <span className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Nama kelas</span>
              <input value={namaTeks} onChange={e => setNamaTeks(e.target.value)} placeholder="UNTEL, LILI, MAWAR"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-[#003399]" />
            </label>
            <label className="block">
              <span className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Tahun dari</span>
              <select value={dari} onChange={e => setDari(Number(e.target.value))}
                className="border border-gray-200 rounded-lg px-2 py-2 text-sm bg-gray-50">
                {TAHUN.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">hingga</span>
              <select value={hingga} onChange={e => setHingga(Number(e.target.value))}
                className="border border-gray-200 rounded-lg px-2 py-2 text-sm bg-gray-50">
                {TAHUN.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <button type="button" onClick={jana}
              className="px-4 py-2 text-xs font-bold bg-gray-800 text-white rounded-lg hover:bg-gray-900">
              Jana senarai
            </button>
          </div>

          {senarai.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {senarai.map(k => (
                <span key={k} className="inline-flex items-center gap-1 text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-full pl-2.5 pr-1 py-0.5">
                  {k}
                  <button type="button" onClick={() => setSenarai(s => s.filter(x => x !== k))}
                    aria-label={`Buang ${k}`} className="w-4 h-4 rounded-full text-blue-500 hover:bg-blue-200 leading-none">×</button>
                </span>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <input value={tambah} onChange={e => setTambah(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); tambahSatu() } }}
              placeholder="Tambah satu kelas (cth: 6 MELUR)"
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-[#003399]" />
            <button type="button" onClick={tambahSatu}
              className="px-3 py-2 text-xs font-bold border border-gray-300 rounded-lg hover:bg-gray-50">+ Tambah</button>
          </div>

          {mesej && <p className="text-xs text-gray-700">{mesej}</p>}

          <div className="flex items-center justify-between gap-2 pt-1">
            {tersimpan.length > 0 ? (
              <button type="button" disabled={simpan}
                onClick={() => { if (window.confirm('Kosongkan senarai kelas? PP akan kembali taip kelas bebas.')) { setSenarai([]); handleSimpan([]) } }}
                className="text-[11px] font-semibold text-gray-500 hover:text-red-600">Kosongkan (taip bebas)</button>
            ) : <span />}
            <button type="button" onClick={() => handleSimpan()} disabled={simpan || !berubah}
              className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002277] disabled:opacity-40">
              {simpan ? 'Menyimpan…' : `Simpan ${senarai.length} kelas`}
            </button>
          </div>
          <p className="text-[11px] text-gray-400">
            Kelas murid sedia ada yang tiada dalam senarai TIDAK diubah — PP nampak ⚠ dan pilih semula.
          </p>
        </div>
      )}
    </div>
  )
}
