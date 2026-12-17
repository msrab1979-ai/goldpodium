/**
 * UbahMatriks — "Ubah melalui Matriks" dalam Urus Acara (selepas acara dicipta).
 *
 * Matriks dibaca semula dari acara sedia ada (matriksUbahUtils.bacaMatriks). Admin tambah/buang
 * umur, padam baris, tambah acara baharu, ubah had/kuota. Sel berkunci (ada pendaftaran/heat)
 * tidak boleh dibuang. Cara/Jantina/Corak acara sedia ada kekal — ubah melalui jadual.
 * Simpan: matriksUbahUtils.rancangUbahMatriks → acaraSimpan.simpanUbahMatriks.
 * Nombor acara sedia ada tidak berubah; acara baharu dapat nombor seterusnya.
 */

import { useState, useEffect, useMemo } from 'react'
import { CORAK, kumpulanKategori, jenisDariNama } from '../../utils/pembinaAcaraUtils'
import { bacaMatriks, rancangUbahMatriks, noSeterusnya } from '../../utils/matriksUbahUtils'
import { bacaAcaraBerkunci, simpanUbahMatriks } from '../../utils/acaraSimpan'
import { useBelumSimpan } from '../../hooks/useBelumSimpan'
import ModalBelumSimpan from '../../components/ModalBelumSimpan'

let seqBaru = 0
const kotakKecil = 'w-11 h-10 border-2 rounded-lg text-center text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#003399]/30'
const JANTINA_PILIHAN = [
  { v: 'LP', t: 'L & P berasingan' },
  { v: 'L', t: 'Lelaki sahaja' },
  { v: 'P', t: 'Perempuan sahaja' },
  { v: 'C', t: 'Campuran L + P' },
]
const LABEL_J = Object.fromEntries(JANTINA_PILIHAN.map(o => [o.v, o.t]))

function IkonKunci() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  )
}

export default function UbahMatriks({ schoolId, kejId, kategoriList, acaraList, kejDefaultLorong = 8, modRumah = false, onSiap, onBatal }) {
  const kumpulan = useMemo(() => kumpulanKategori(kategoriList), [kategoriList])
  const acaraMap = useMemo(() => Object.fromEntries(acaraList.map(a => [a.id, a])), [acaraList])
  const unit = modRumah ? 'rumah' : 'sekolah'
  const k0 = kategoriList[0] || {}
  const hadGlobal = { atlet: 2, pasukan: 1, saiz: Number(k0.saizPasukan) || 4, simpanan: Number(k0.simpananPasukan) || 0 }

  const [rows, setRows] = useState(null)
  const [namaBaru, setNamaBaru] = useState('')
  const [lihat, setLihat] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [tanyaBatal, setTanyaBatal] = useState(false)

  useEffect(() => {
    let batal = false
    bacaAcaraBerkunci({ schoolId, kejId })
      .catch(() => null)
      .then(kunci => {
        if (batal) return
        if (!kunci) { setErr('Gagal semak pendaftaran / heat. Muat semula halaman.'); setRows([]); return }
        setRows(bacaMatriks(acaraList, kumpulan, kunci).map(r => ({
          ...r, padam: false, asal: { tanda: r.tanda.slice(), had: r.had, saiz: r.saiz, simpanan: r.simpanan, kuotaJantina: r.kuotaJantina },
        })))
      })
    return () => { batal = true }
  }, [schoolId, kejId, acaraList, kumpulan])

  const noMula = noSeterusnya(acaraList)
  const pelan = useMemo(() => (rows ? rancangUbahMatriks({ rows, kumpulan, had: hadGlobal, kejDefaultLorong, noMula }) : null),
    [rows, kumpulan, kejDefaultLorong, noMula]) // eslint-disable-line react-hooks/exhaustive-deps
  const bilCipta = pelan?.cipta.length || 0
  const bilPadam = pelan?.padam.length || 0
  const bilKemas = pelan?.kemas.length || 0
  const adaUbah = bilCipta + bilPadam + bilKemas > 0

  useBelumSimpan('ubahMatriks', adaUbah && !saving,
    'Perubahan matriks belum disimpan. Tekan "Simpan perubahan" dahulu — jika keluar sekarang, perubahan akan hilang.')

  if (!rows) return <div className="py-16 text-center text-sm text-gray-400">Membaca acara sedia ada…</div>

  const ubah = (id, patch) => setRows(rs => rs.map(r => r.id === id ? { ...r, ...patch } : r))
  function togolUmur(r, k) {
    if (r.padam || r.kompleks) return
    const ada = r.tanda.includes(k)
    if (ada && r.kunciUmur.includes(k)) return
    ubah(r.id, { tanda: ada ? r.tanda.filter(x => x !== k) : [...r.tanda, k] })
  }
  function tambahBaris() {
    const nama = namaBaru.trim()
    if (!nama) return
    const kump = jenisDariNama(nama) === 'relay'
    setRows(rs => [...rs, {
      id: `baru${++seqBaru}`, baru: true, nama, mod: 'ikut', jantina: 'LP', kumpulan: kump, corak: 'tf',
      tanda: kumpulan.map(g => g.kunci), had: kump ? 1 : 2, saiz: hadGlobal.saiz, simpanan: hadGlobal.simpanan,
      kuotaJantina: null, slots: {}, kunciUmur: [], kunciBaris: false, padam: false,
    }])
    setNamaBaru('')
  }

  // Kesan satu baris (untuk lajur PERUBAHAN)
  function kesanBaris(r) {
    if (r.kompleks) return null
    const p = rancangUbahMatriks({ rows: [r], kumpulan, had: hadGlobal, kejDefaultLorong, noMula })
    return { cipta: p.cipta.length, padam: p.padam.length, kemas: p.kemas.length, ralat: p.ralat }
  }

  async function simpan() {
    setErr('')
    if (pelan.ralat) return setErr(pelan.ralat)
    setSaving(true)
    try {
      await simpanUbahMatriks({ schoolId, kejId, cipta: pelan.cipta, padam: pelan.padam, kemas: pelan.kemas })
      onSiap({ cipta: bilCipta, padam: bilPadam, kemas: bilKemas })
    } catch (e) {
      setErr('Ralat: ' + e.message)
      setSaving(false)
    }
  }

  const namaId = id => `#${id} ${acaraMap[id]?.namaAcara || ''}`.trim()
  // Ringkasan medan yang dikemas (senarai "Akan diubah")
  const apaUbah = (id, d) => {
    const a = acaraMap[id] || {}
    const x = []
    if ('kategoriTerbuka' in d) x.push(`umur → ${d.kelas || d.kategoriTerbuka.join(', ')}`)
    if ('hadAtletPerSekolah' in d) x.push(`had ${a.hadAtletPerSekolah ?? '—'} → ${d.hadAtletPerSekolah}`)
    if ('saizPasukan' in d) x.push(`saiz ${a.saizPasukan ?? '—'} → ${d.saizPasukan}`)
    if ('simpananPasukan' in d) x.push(`simpanan ${a.simpananPasukan ?? 0} → ${d.simpananPasukan}`)
    if ('kuotaJantina' in d) x.push(d.kuotaJantina ? `komposisi ${d.kuotaJantina.L}L + ${d.kuotaJantina.P}P` : 'komposisi bebas')
    return x.join(' · ')
  }
  const lajur = kumpulan.length + 6

  return (
    <div className="space-y-4">
      <section className="bg-white border border-gray-200 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-extrabold text-[#003399] flex-1">Ubah acara melalui matriks</h2>
          <button type="button" onClick={() => (adaUbah ? setTanyaBatal(true) : onBatal())}
            className="min-h-[44px] px-4 rounded-xl border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50">
            ← Kembali ke senarai acara
          </button>
        </div>
        <p className="text-sm text-gray-700">
          Dibaca semula daripada {acaraList.length} acara sedia ada. Tiada apa disimpan sehingga tekan <b>Simpan perubahan</b>.
          Cara, jantina dan corak acara sedia ada diubah melalui butang edit dalam senarai.
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-gray-700">
          <b>Petunjuk:</b>
          <span className="flex items-center gap-1.5"><span className="w-7 h-7 rounded-lg bg-[#003399] text-white font-extrabold inline-flex items-center justify-center">✓</span> Sudah wujud</span>
          <span className="flex items-center gap-1.5"><span className="w-7 h-7 rounded-lg bg-green-700 text-white font-extrabold inline-flex items-center justify-center">+</span> Baharu</span>
          <span className="flex items-center gap-1.5"><span className="w-7 h-7 rounded-lg bg-red-50 border-2 border-dashed border-red-600 text-red-700 font-extrabold inline-flex items-center justify-center">✕</span> Akan dipadam</span>
          <span className="flex items-center gap-1.5"><span className="w-7 h-7 rounded-lg bg-[#003399] text-white inline-flex items-center justify-center"><IkonKunci /></span> Dikunci — ada pendaftaran / heat</span>
        </div>
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5">
        <div className="overflow-x-auto">
          <table className="border-separate min-w-full" style={{ borderSpacing: '4px 0' }}>
            <thead>
              <tr className="text-xs text-gray-500">
                <th className="text-left font-bold pr-2 pb-2">ACARA</th>
                <th className="text-left font-bold pb-2">CARA</th>
                {kumpulan.map(g => <th key={g.kunci} className="text-sm font-extrabold text-gray-700 w-10 pb-2">{g.label}</th>)}
                <th className="text-left font-bold pb-2">JANTINA</th>
                <th className="text-left font-bold pb-2">HAD / {unit.toUpperCase()}</th>
                <th className="text-left font-bold pb-2">PERUBAHAN</th>
                <th><span className="sr-only">Padam</span></th>
              </tr>
            </thead>
            {rows.map(r => {
              const terbuka = r.mod === 'terbuka'
              const kesan = kesanBaris(r)
              const hadUbah = !r.baru && String(r.had) !== String(r.asal?.had)
              const saizUbah = !r.baru && String(r.saiz) !== String(r.asal?.saiz)
              const simUbah = !r.baru && String(r.simpanan) !== String(r.asal?.simpanan)
              const bg = r.kompleks ? 'bg-gray-50' : r.padam ? 'bg-red-50' : r.baru ? 'bg-green-50' : terbuka ? 'bg-orange-50' : ''
              const sedia = !r.baru
              return (
                <tbody key={r.id}>
                  <tr className={bg}>
                    <td className="pr-2 pt-2 pl-2 min-w-[110px] rounded-tl-xl">
                      <p className={`font-bold text-gray-900 ${r.padam ? 'line-through' : ''}`}>{r.nama}</p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {r.baru ? (
                          <div className="flex rounded-md border border-gray-300 overflow-hidden" role="group" aria-label={`Jenis penyertaan ${r.nama}`}>
                            <button type="button" aria-pressed={!r.kumpulan} onClick={() => ubah(r.id, { kumpulan: false, had: 2 })}
                              className={`h-7 px-2 text-[11px] font-bold ${!r.kumpulan ? 'bg-gray-700 text-white' : 'bg-white text-gray-600'}`}>Individu</button>
                            <button type="button" aria-pressed={r.kumpulan} onClick={() => ubah(r.id, { kumpulan: true, had: 1 })}
                              className={`h-7 px-2 text-[11px] font-bold ${r.kumpulan ? 'bg-purple-700 text-white' : 'bg-white text-gray-600'}`}>Kumpulan</button>
                          </div>
                        ) : (
                          <span className={`text-[11px] font-bold ${r.kumpulan ? 'text-purple-700' : 'text-gray-500'}`}>{r.kumpulan ? 'Kumpulan' : 'Individu'}</span>
                        )}
                        {r.baru && <span className="text-[10px] font-extrabold text-white bg-green-700 rounded-full px-1.5 py-0.5">BAHARU</span>}
                      </div>
                    </td>
                    <td className="pt-2">
                      <div className="flex w-fit rounded-lg border-2 border-gray-300 overflow-hidden h-10" role="group" aria-label={`Cara bertanding ${r.nama}`}>
                        {[['ikut', 'Ikut umur', 'bg-[#003399]'], ['terbuka', 'Terbuka', 'bg-orange-600']].map(([v, t, c]) => (
                          <button key={v} type="button" aria-pressed={r.mod === v} disabled={sedia}
                            onClick={() => ubah(r.id, { mod: v })}
                            className={`px-2.5 text-xs font-extrabold whitespace-nowrap ${r.mod === v ? `${c} text-white` : 'bg-white text-gray-500'} disabled:cursor-default`}>
                            {t}
                          </button>
                        ))}
                      </div>
                    </td>
                    {kumpulan.map(g => {
                      const k = g.kunci
                      const ada = r.tanda.includes(k)
                      const asal = !!r.asal?.tanda.includes(k)
                      const kunci = ada && r.kunciUmur.includes(k)
                      let cls, isi, tip
                      if (r.kompleks) { cls = ada ? 'bg-gray-300 border-gray-300 text-white' : 'bg-white border-dashed border-gray-200'; isi = ada ? '✓' : ''; tip = 'Baca sahaja' }
                      else if (r.padam && asal) { cls = 'bg-red-50 border-dashed border-red-600 text-red-700'; isi = '✕'; tip = 'Akan dipadam' }
                      else if (kunci) { cls = 'bg-[#003399] border-[#003399] text-white'; isi = <IkonKunci />; tip = 'Dikunci — ada pendaftaran / heat' }
                      else if (ada && asal) { cls = `${terbuka ? 'bg-orange-600 border-orange-600' : 'bg-[#003399] border-[#003399]'} text-white`; isi = '✓'; tip = 'Sudah wujud — klik untuk padam' }
                      else if (ada) { cls = 'bg-green-700 border-green-700 text-white'; isi = '+'; tip = terbuka && !r.baru ? 'Ditambah ke acara Terbuka yang sama' : 'Baharu — akan dicipta' }
                      else if (asal) { cls = 'bg-red-50 border-dashed border-red-600 text-red-700'; isi = '✕'; tip = terbuka ? 'Dibuang dari acara Terbuka — klik untuk kekalkan' : 'Akan dipadam — klik untuk kekalkan' }
                      else { cls = 'bg-white border-dashed border-gray-300 text-gray-300'; isi = ''; tip = 'Klik untuk tambah' }
                      return (
                        <td key={k} className="text-center pt-2">
                          <button type="button" onClick={() => togolUmur(r, k)} aria-pressed={ada} aria-label={`${r.nama} ${g.label}: ${tip}`} title={tip}
                            disabled={r.kompleks || r.padam || kunci}
                            className={`w-10 h-11 rounded-xl border-2 inline-flex items-center justify-center text-lg font-extrabold disabled:cursor-not-allowed ${cls}`}>
                            {isi}
                          </button>
                        </td>
                      )
                    })}
                    <td className="pt-2">
                      {r.baru ? (
                        <select aria-label={`Jantina ${r.nama}`} value={r.jantina} onChange={e => ubah(r.id, { jantina: e.target.value })}
                          className="h-10 border border-gray-300 rounded-lg px-1.5 text-[13px] bg-white">
                          {JANTINA_PILIHAN.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
                        </select>
                      ) : (
                        <span className="inline-flex items-center h-10 px-2 rounded-lg border border-gray-200 text-[13px] text-gray-700 bg-white whitespace-nowrap">{LABEL_J[r.jantina]}</span>
                      )}
                    </td>
                    <td className="pt-2 whitespace-nowrap">
                      {r.kompleks ? <span className="text-xs text-gray-500">—</span> : r.kumpulan ? (
                        <div className="flex items-center gap-1 text-xs text-gray-700">
                          <input aria-label={`Bilangan pasukan ${r.nama}`} type="number" min={1} value={r.had} disabled={r.padam}
                            onChange={e => ubah(r.id, { had: e.target.value })} className={`${kotakKecil} ${hadUbah ? 'border-amber-500 bg-amber-50' : 'border-gray-300'}`} />
                          psk ×
                          <input aria-label={`Orang setiap pasukan ${r.nama}`} type="number" min={2} value={r.saiz} disabled={r.padam}
                            onChange={e => ubah(r.id, { saiz: e.target.value })} className={`${kotakKecil} ${saizUbah ? 'border-amber-500 bg-amber-50' : 'border-purple-300'}`} />
                          +
                          <input aria-label={`Simpanan ${r.nama}`} type="number" min={0} value={r.simpanan} disabled={r.padam}
                            onChange={e => ubah(r.id, { simpanan: e.target.value })} className={`${kotakKecil} ${simUbah ? 'border-amber-500 bg-amber-50' : 'border-gray-300'}`} />
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-gray-700">
                          <input aria-label={`Had ${r.nama}`} type="number" min={1} value={r.had} disabled={r.padam}
                            onChange={e => ubah(r.id, { had: e.target.value })} className={`${kotakKecil} ${hadUbah ? 'border-amber-500 bg-amber-50' : 'border-gray-300'}`} />
                          orang
                        </span>
                      )}
                    </td>
                    <td className="pt-2">
                      {r.kompleks ? <span className="text-[11px] font-bold text-gray-500">baca sahaja</span> : (
                        <div className="flex flex-col items-start gap-0.5">
                          {kesan.cipta > 0 && <span className="text-[11px] font-extrabold text-white bg-green-700 rounded px-1.5 py-0.5">+{kesan.cipta} baharu</span>}
                          {kesan.padam > 0 && <span className="text-[11px] font-extrabold text-white bg-red-600 rounded px-1.5 py-0.5">−{kesan.padam} dipadam</span>}
                          {kesan.kemas > 0 && <span className="text-[11px] font-extrabold text-white bg-amber-700 rounded px-1.5 py-0.5">{kesan.kemas} diubah</span>}
                          {kesan.cipta + kesan.padam + kesan.kemas === 0 && <span className="text-[11px] font-bold text-gray-500 bg-gray-100 rounded px-1.5 py-0.5">tiada perubahan</span>}
                        </div>
                      )}
                    </td>
                    <td className="pt-2 pr-2 rounded-tr-xl">
                      {r.kompleks ? null : r.kunciBaris ? (
                        <span title="Ada pendaftaran / heat — tidak boleh dipadam" className="w-11 h-11 rounded-lg border border-dashed border-gray-300 text-gray-400 inline-flex items-center justify-center"><IkonKunci /></span>
                      ) : (
                        <button type="button"
                          onClick={() => (r.baru ? setRows(rs => rs.filter(x => x.id !== r.id)) : ubah(r.id, { padam: !r.padam }))}
                          aria-label={r.padam ? `Batal padam ${r.nama}` : `Padam ${r.nama}`} title={r.padam ? 'Batal padam' : 'Padam baris'}
                          className={`w-11 h-11 rounded-lg border inline-flex items-center justify-center text-sm font-extrabold ${r.padam ? 'bg-white border-gray-300 text-gray-700' : 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'}`}>
                          {r.padam ? '↺' : '✕'}
                        </button>
                      )}
                    </td>
                  </tr>
                  <tr className={bg}>
                    <td colSpan={lajur} className="pb-3 pt-1 px-2 rounded-b-xl">
                      <p className={`text-[13px] ${r.padam ? 'text-red-700' : r.kompleks ? 'text-gray-500' : 'text-gray-700'}`}>
                        {r.kompleks ? `Acara ini disusun khas (${r.sebab}) — ubah melalui senarai acara.`
                          : r.padam ? `Seluruh baris akan dipadam (${kesan.padam} acara termasuk final). Klik ↺ untuk batal.`
                          : r.baru ? `Acara baharu — ${kesan.cipta} acara akan dicipta.`
                          : kesan.ralat ? kesan.ralat
                          : r.kunciUmur.length ? `${r.kunciUmur.map(k => kumpulan.find(g => g.kunci === k)?.label || k).join(', ')} dikunci: sudah ada pendaftaran / heat.${terbuka ? ' Umur boleh ditambah sahaja.' : ' Umur lain boleh ditambah atau dipadam.'}`
                          : terbuka ? 'Terbuka: ubah umur = kemas kini acara yang sama (nombor kekal).'
                          : 'Tiada pendaftaran — boleh diubah bebas.'}
                      </p>
                      {!r.kompleks && !r.padam && r.jantina === 'C' && (
                        <div className="mt-1 inline-flex flex-wrap items-center gap-2 bg-purple-50 border border-purple-200 rounded-lg px-3 py-1.5 text-sm text-gray-700">
                          <b className="text-purple-800">Komposisi {r.kumpulan ? 'setiap pasukan' : `setiap ${unit}`}:</b>
                          <input aria-label="Bilangan lelaki" type="number" min={0} value={r.kuotaJantina?.L ?? ''}
                            onChange={e => ubah(r.id, { kuotaJantina: e.target.value === '' && (r.kuotaJantina?.P ?? '') === '' ? null : { L: e.target.value === '' ? 0 : Number(e.target.value), P: r.kuotaJantina?.P ?? 0 } })}
                            className={`${kotakKecil} border-purple-300`} />
                          lelaki +
                          <input aria-label="Bilangan perempuan" type="number" min={0} value={r.kuotaJantina?.P ?? ''}
                            onChange={e => ubah(r.id, { kuotaJantina: e.target.value === '' && (r.kuotaJantina?.L ?? '') === '' ? null : { L: r.kuotaJantina?.L ?? 0, P: e.target.value === '' ? 0 : Number(e.target.value) } })}
                            className={`${kotakKecil} border-purple-300`} />
                          perempuan <span className="text-xs text-gray-500">(kosong = bebas)</span>
                        </div>
                      )}
                      {r.baru && (
                        <label className="ml-3 inline-flex items-center gap-1.5 text-xs text-gray-700">Corak
                          <select value={r.corak} onChange={e => ubah(r.id, { corak: e.target.value })} className="h-9 border border-gray-300 rounded-lg px-1.5 text-[13px] bg-white">
                            {CORAK.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                          </select>
                        </label>
                      )}
                    </td>
                  </tr>
                </tbody>
              )
            })}
          </table>
        </div>

        <div className="flex flex-wrap gap-2 mt-3">
          <input value={namaBaru} onChange={e => setNamaBaru(e.target.value)} onKeyDown={e => e.key === 'Enter' && tambahBaris()}
            aria-label="Nama acara baharu" placeholder="Tambah acara baharu, cth: Sukaneka Bawa Bola"
            className="flex-1 min-w-[200px] h-11 border border-gray-300 rounded-lg px-3 text-sm" />
          <button type="button" onClick={tambahBaris} className="h-11 px-4 rounded-lg border-2 border-green-700 text-green-800 text-sm font-bold">+ Tambah acara</button>
        </div>
      </section>

      {/* Bar simpan melekat */}
      <div className={`sticky bottom-0 z-20 rounded-2xl border-2 shadow-lg px-4 py-3 space-y-3 ${adaUbah ? 'bg-amber-50 border-amber-400' : 'bg-white border-[#003399]'}`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[260px] space-y-1">
            {adaUbah ? (
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-amber-800">Belum disimpan:</b>
                <span className="text-xs font-extrabold text-white bg-green-700 rounded-full px-2.5 py-0.5">+{bilCipta} baharu</span>
                <span className="text-xs font-extrabold text-white bg-red-600 rounded-full px-2.5 py-0.5">−{bilPadam} dipadam</span>
                <span className="text-xs font-extrabold text-white bg-amber-700 rounded-full px-2.5 py-0.5">{bilKemas} diubah</span>
              </div>
            ) : <b className="text-[#003399]">Tiada perubahan.</b>}
            <p className="text-xs text-gray-600">Nombor acara sedia ada tidak berubah. Acara baharu bermula #{noMula} — susun semula di tab Jadual.</p>
            {(err || pelan.ralat) && <p className="text-sm text-red-700">{err || pelan.ralat}</p>}
          </div>
          <button type="button" onClick={() => setLihat(v => !v)} disabled={!adaUbah}
            className="min-h-[48px] px-4 rounded-xl border-2 border-[#003399] text-[#003399] text-sm font-bold disabled:opacity-40">
            {lihat && adaUbah ? 'Sorok senarai ▴' : 'Lihat perubahan ▾'}
          </button>
          <button type="button" onClick={() => setRows(rs => rs.filter(r => !r.baru).map(r => ({ ...r, ...r.asal, padam: false })))} disabled={!adaUbah}
            className="min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-sm font-semibold text-gray-700 disabled:opacity-40">
            Batal semua
          </button>
          <button type="button" onClick={simpan} disabled={!adaUbah || saving || !!pelan.ralat}
            className="min-h-[48px] px-6 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-base font-bold rounded-xl">
            {saving ? 'Menyimpan…' : 'Simpan perubahan'}
          </button>
        </div>
        {lihat && adaUbah && (
          <div className="border-t border-amber-200 pt-3 grid sm:grid-cols-3 gap-4 text-[13px] max-h-72 overflow-y-auto">
            <div className="space-y-0.5">
              <p className="font-extrabold text-green-800">Akan dicipta ({bilCipta})</p>
              {pelan.cipta.map(d => <p key={d.id}>#{d.id} {d.data.namaAcara}{d.data.parentAcaraId ? ' (final)' : ''}</p>)}
              {!bilCipta && <p className="text-gray-500">—</p>}
            </div>
            <div className="space-y-0.5">
              <p className="font-extrabold text-red-700">Akan dipadam ({bilPadam})</p>
              {pelan.padam.map(id => <p key={id}>{namaId(id)}</p>)}
              {!bilPadam && <p className="text-gray-500">—</p>}
            </div>
            <div className="space-y-0.5">
              <p className="font-extrabold text-amber-800">Akan diubah ({bilKemas})</p>
              {pelan.kemas.map(k => <p key={k.id}>{namaId(k.id)} <span className="text-amber-800">({apaUbah(k.id, k.data)})</span></p>)}
              {!bilKemas && <p className="text-gray-500">—</p>}
            </div>
          </div>
        )}
      </div>

      {tanyaBatal && (
        <ModalBelumSimpan mesej="Perubahan matriks belum disimpan. Jika kembali ke senarai sekarang, perubahan akan hilang."
          onBatal={() => setTanyaBatal(false)} onTerus={() => { setTanyaBatal(false); onBatal() }} />
      )}
    </div>
  )
}
