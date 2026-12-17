/**
 * PembinaAcara — bina semua acara dalam satu skrin (muncul bila acara kejohanan kosong).
 *
 * Matriks: baris = acara (dari templat, boleh ubah/padam/tambah), lajur = kumpulan umur.
 * Satu tanda = Lelaki + Perempuan. Corak setiap acara dipilih admin (lalai Terus Final);
 * Separuh Akhir / Final dicipta automatik. Logik doc: utils/pembinaAcaraUtils.binaDocAcara.
 *
 * Templat diingat per tenant: tenants/{schoolId}/tetapan/templatAcara { SR: [], SM: [] }.
 * Had penyertaan ditulis ke semua kategori (individu/kumpulan, saiz relay) dan ke acara.
 */

import { useState, useEffect, useMemo } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { ciptaAcaraPembina } from '../../utils/acaraSimpan'
import {
  TEMPLAT_LALAI, CORAK, kumpulanKategori, templatUntuk, binaDocAcara, jenisDariNama,
} from '../../utils/pembinaAcaraUtils'

let idSeq = 0
const barisBaru = (nama, tanda) => ({ id: `b${++idSeq}`, nama, corak: 'tf', tanda: new Set(tanda) })

const kotakNo = 'w-14 h-11 border border-gray-300 rounded-lg text-center text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#003399]/30'

function Pil({ on, onClick, children, className = '' }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`min-h-[44px] px-4 rounded-xl border-2 text-sm font-bold transition-colors ${
        on ? 'bg-[#003399] border-[#003399] text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
      } ${className}`}>
      {children}
    </button>
  )
}

function Tanda({ on, onClick, label }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={label}
      className={`w-11 h-11 rounded-xl border-2 inline-flex items-center justify-center transition-colors ${
        on ? 'bg-[#003399] border-[#003399]' : 'bg-white border-gray-200 hover:border-gray-300'
      }`}>
      <svg className={`w-5 h-5 ${on ? 'text-white' : 'text-gray-200'}`} fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
      </svg>
    </button>
  )
}

const BORANG_KOSONG = { nama: '', jantina: 'C', kuota: 'bebas', L: 2, P: 2, kumpulan: [], corak: 'tf' }

export default function PembinaAcara({ schoolId, kejId, kategoriList, kejDefaultLorong = 8, modRumah = false, onSiap, onManual }) {
  const kumpulan = useMemo(() => kumpulanKategori(kategoriList), [kategoriList])
  const semuaKunci = kumpulan.map(g => g.kunci)
  const unit = modRumah ? 'rumah' : 'sekolah'

  const [templatSimpan, setTemplatSimpan] = useState(null)
  const [templatKey, setTemplatKey] = useState(() => templatUntuk(kumpulan))
  const [baris, setBaris] = useState([])
  const [ubahId, setUbahId] = useState(null)
  const [namaBaru, setNamaBaru] = useState('')
  const [sendiri, setSendiri] = useState([])
  const [borang, setBorang] = useState(null)
  const k0 = kategoriList[0] || {}
  const [had, setHad] = useState({
    individu: k0.hadAcaraIndividu ?? 3, kumpulan: k0.hadAcaraBeregu ?? 2,
    atlet: 2, pasukan: 1, saiz: k0.saizPasukan ?? 4, simpanan: k0.simpananPasukan ?? 0,
  })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  // Isi baris dari templat (simpanan tenant → lalai)
  function isiTemplat(key, simpan) {
    const nama = simpan?.[key]?.length ? simpan[key] : TEMPLAT_LALAI[key]
    setTemplatKey(key)
    setBaris(nama.map(n => barisBaru(n, semuaKunci)))
  }

  useEffect(() => {
    getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'templatAcara'))
      .then(s => s.exists() ? s.data() : {})
      .catch(() => ({}))
      .then(data => { setTemplatSimpan(data); isiTemplat(templatKey, data) })
  }, [schoolId]) // eslint-disable-line react-hooks/exhaustive-deps

  const setHadF = (k, v) => setHad(h => ({ ...h, [k]: v === '' ? '' : Math.max(0, Number(v) || 0) }))
  const ubahBaris = (id, patch) => setBaris(bs => bs.map(b => b.id === id ? { ...b, ...patch } : b))
  function togolTanda(b, kunci) {
    const t = new Set(b.tanda)
    t.has(kunci) ? t.delete(kunci) : t.add(kunci)
    ubahBaris(b.id, { tanda: t })
  }
  function tambahBaris() {
    const n = namaBaru.trim()
    if (!n) return
    setBaris(bs => [...bs, barisBaru(n, semuaKunci)])
    setNamaBaru('')
  }

  const hadDoc = {
    atlet: Number(had.atlet) || 1, pasukan: Number(had.pasukan) || 1,
    saiz: Number(had.saiz) || 4, simpanan: Number(had.simpanan) || 0,
  }
  const docs = binaDocAcara({
    baris: baris.map(b => ({ nama: b.nama, corak: b.corak, tanda: [...b.tanda] })),
    sendiri, kumpulan, had: hadDoc, kejDefaultLorong,
  })
  const bilUtama = docs.filter(d => !d.data.parentAcaraId).length
  const bilAuto = docs.length - bilUtama

  async function handleCipta() {
    if (docs.length === 0) return setErr('Tanda sekurang-kurangnya satu acara.')
    setSaving(true); setErr('')
    try {
      await ciptaAcaraPembina({
        schoolId, kejId, docs, kategoriList, templatKey,
        namaTemplat: baris.map(b => b.nama.trim()).filter(Boolean),
        hadKategori: {
          hadAcaraIndividu: Number(had.individu) || 0,
          hadAcaraBeregu: Number(had.kumpulan) || 0,
          saizPasukan: hadDoc.saiz,
          simpananPasukan: hadDoc.simpanan,
        },
      })
      onSiap(docs.length)
    } catch (e) {
      setErr('Ralat: ' + e.message)
      setSaving(false)
    }
  }

  function simpanBorang() {
    const f = borang
    if (!f.nama.trim()) return setErr('Isi nama acara.')
    if (f.kumpulan.length === 0) return setErr('Pilih sekurang-kurangnya satu kumpulan umur.')
    setErr('')
    setSendiri(s => [...s, {
      nama: f.nama.trim(), jantina: f.jantina, kumpulan: f.kumpulan, corak: f.corak,
      kuotaJantina: f.jantina === 'C' && f.kuota === 'tetap' ? { L: Number(f.L) || 0, P: Number(f.P) || 0 } : null,
    }])
    setBorang(null)
  }

  if (templatSimpan === null) return <div className="py-16 text-center text-sm text-gray-400">Memuatkan…</div>

  const labelOf = kc => kumpulan.find(g => g.kunci === kc)?.label || kc
  const ringkasSendiri = s => [
    s.jantina === 'C' ? 'Campuran' : s.jantina === 'L' ? 'Lelaki' : 'Perempuan',
    s.kumpulan.map(labelOf).join(', '),
    s.kuotaJantina ? `${s.kuotaJantina.L} L + ${s.kuotaJantina.P} P` : (s.jantina === 'C' ? 'L/P bebas' : ''),
    CORAK.find(c => c.value === s.corak)?.label,
  ].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* Had penyertaan */}
      <section className="bg-white border border-gray-200 rounded-2xl px-5 py-4 space-y-3">
        <p className="text-xs font-bold text-gray-500 tracking-wide">HAD PENYERTAAN</p>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[15px] text-gray-700">
          Seorang murid maks
          <input aria-label="Had acara individu" type="number" min={0} value={had.individu} onChange={e => setHadF('individu', e.target.value)} className={kotakNo} />
          individu +
          <input aria-label="Had acara kumpulan" type="number" min={0} value={had.kumpulan} onChange={e => setHadF('kumpulan', e.target.value)} className={kotakNo} />
          kumpulan
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[15px] text-gray-700">
          Setiap {unit} maks
          <input aria-label={`Had atlet setiap ${unit}`} type="number" min={1} value={had.atlet} onChange={e => setHadF('atlet', e.target.value)} className={kotakNo} />
          murid satu acara · Relay
          <input aria-label="Pasukan relay" type="number" min={1} value={had.pasukan} onChange={e => setHadF('pasukan', e.target.value)} className={kotakNo} />
          pasukan ×
          <input aria-label="Saiz pasukan" type="number" min={2} value={had.saiz} onChange={e => setHadF('saiz', e.target.value)} className={kotakNo} />
          +
          <input aria-label="Simpanan" type="number" min={0} value={had.simpanan} onChange={e => setHadF('simpanan', e.target.value)} className={kotakNo} />
          simpanan
        </div>
      </section>

      {/* Matriks */}
      <section className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold text-gray-900">Acara apa untuk setiap {modRumah ? 'tahun' : 'kategori'}?</h2>
          <div className="flex gap-1.5">
            <Pil on={templatKey === 'SR'} onClick={() => isiTemplat('SR', templatSimpan)}>Sekolah Rendah</Pil>
            <Pil on={templatKey === 'SM'} onClick={() => isiTemplat('SM', templatSimpan)}>Sekolah Menengah</Pil>
          </div>
        </div>
        <p className="text-sm text-gray-600 -mt-2">Satu tanda = lelaki + perempuan. Klik nama untuk tukar.</p>

        <div className="overflow-x-auto">
          <table className="border-separate" style={{ borderSpacing: 6 }}>
            <thead>
              <tr>
                <th className="text-left text-xs text-gray-500 pr-2">ACARA</th>
                {kumpulan.map(g => <th key={g.kunci} className="text-sm font-extrabold text-gray-700 w-12">{g.label}</th>)}
                <th className="text-left text-xs text-gray-500 pl-2">CORAK</th>
                <th><span className="sr-only">Padam</span></th>
              </tr>
            </thead>
            <tbody>
              {baris.map(b => {
                const kumpulanJenis = jenisDariNama(b.nama) === 'relay'
                return (
                  <tr key={b.id}>
                    <td className="pr-2 whitespace-nowrap">
                      {ubahId === b.id ? (
                        <input autoFocus value={b.nama} onChange={e => ubahBaris(b.id, { nama: e.target.value })}
                          onBlur={() => setUbahId(null)} onKeyDown={e => e.key === 'Enter' && setUbahId(null)}
                          className="h-10 w-40 border border-[#003399] rounded-lg px-2 text-sm font-bold" />
                      ) : (
                        <button type="button" onClick={() => setUbahId(b.id)} className="text-left min-h-[44px] font-bold text-gray-900 hover:text-[#003399]">
                          {b.nama || <span className="text-gray-400 italic">tanpa nama</span>}
                          {' '}<span className={`text-[11px] font-bold ${kumpulanJenis ? 'text-purple-700' : 'text-gray-500'}`}>{kumpulanJenis ? 'Kumpulan' : 'Individu'}</span>
                        </button>
                      )}
                    </td>
                    {kumpulan.map(g => (
                      <td key={g.kunci} className="text-center">
                        <Tanda on={b.tanda.has(g.kunci)} onClick={() => togolTanda(b, g.kunci)} label={`${b.nama} ${g.label}`} />
                      </td>
                    ))}
                    <td className="pl-2">
                      <select aria-label={`Corak ${b.nama}`} value={b.corak} onChange={e => ubahBaris(b.id, { corak: e.target.value })}
                        className="h-10 border border-gray-300 rounded-lg px-2 text-sm bg-white">
                        {CORAK.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </td>
                    <td>
                      <button type="button" onClick={() => setBaris(bs => bs.filter(x => x.id !== b.id))} aria-label={`Padam ${b.nama}`}
                        className="w-11 h-11 rounded-lg border border-gray-200 text-red-700 hover:bg-red-50 inline-flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-2">
          <input value={namaBaru} onChange={e => setNamaBaru(e.target.value)} onKeyDown={e => e.key === 'Enter' && tambahBaris()}
            placeholder="Tambah acara ke senarai, cth: 60M" className="flex-1 min-w-[200px] h-11 border border-gray-300 rounded-lg px-3 text-sm" />
          <button type="button" onClick={tambahBaris} className="h-11 px-4 rounded-lg border-2 border-[#003399] text-[#003399] text-sm font-bold">Tambah</button>
        </div>

        {/* Acara sendiri: campuran / gabungan kumpulan */}
        {sendiri.map((s, i) => (
          <div key={i} className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-2.5">
            <b className="text-sm">{s.nama}</b>
            <span className="flex-1 text-[13px] text-gray-600">{ringkasSendiri(s)}</span>
            <button type="button" onClick={() => setSendiri(x => x.filter((_, j) => j !== i))} className="min-h-[44px] text-sm font-semibold text-red-700">Buang</button>
          </div>
        ))}

        {borang ? (
          <BorangSendiri borang={borang} setBorang={setBorang} kumpulan={kumpulan} unit={unit}
            onSimpan={simpanBorang} onBatal={() => { setBorang(null); setErr('') }} />
        ) : (
          <button type="button" onClick={() => setBorang({ ...BORANG_KOSONG })}
            className="min-h-[44px] px-4 rounded-xl border border-dashed border-gray-400 text-sm font-bold text-[#003399]">
            + Tambah acara sendiri (campuran / gabung tahun)
          </button>
        )}

        {err && <p className="text-sm text-red-700">{err}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
          <p className="text-[15px] text-gray-700">
            <b className="text-2xl text-[#003399]">{bilUtama}</b> acara
            {bilAuto > 0 && <> · <b className="text-green-700">{bilAuto}</b> separuh akhir/final dicipta automatik</>}
          </p>
          <button onClick={handleCipta} disabled={saving || docs.length === 0}
            className="min-h-[52px] px-7 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-base font-bold rounded-xl">
            {saving ? 'Mencipta…' : `Cipta ${docs.length} Acara`}
          </button>
        </div>
        <p className="text-xs text-gray-500">Senarai acara ini diingat untuk kejohanan akan datang. Semua boleh diubah atau dipadam selepas dicipta.</p>
      </section>

      <div className="text-center">
        <button type="button" onClick={onManual} className="min-h-[44px] text-sm text-gray-500 underline hover:text-[#003399]">
          Bina sendiri satu-satu (mahir)
        </button>
      </div>
    </div>
  )
}

function BorangSendiri({ borang: f, setBorang, kumpulan, unit, onSimpan, onBatal }) {
  const set = (k, v) => setBorang(b => ({ ...b, [k]: v }))
  const togolKumpulan = kc => set('kumpulan', f.kumpulan.includes(kc) ? f.kumpulan.filter(x => x !== kc) : [...f.kumpulan, kc])
  const isKumpulan = jenisDariNama(f.nama) === 'relay'
  return (
    <div className="border-2 border-[#003399] rounded-2xl p-5 space-y-4">
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-gray-500">NAMA ACARA</span>
        <input autoFocus value={f.nama} onChange={e => set('nama', e.target.value)} placeholder="cth: 4 x 100M Campuran"
          className="w-full h-12 border border-gray-300 rounded-xl px-3 text-base font-semibold" />
      </label>
      <div className="space-y-1.5">
        <span className="text-xs font-bold text-gray-500">SIAPA BERTANDING</span>
        <div className="flex flex-wrap gap-2">
          <Pil on={f.jantina === 'L'} onClick={() => set('jantina', 'L')}>Lelaki</Pil>
          <Pil on={f.jantina === 'P'} onClick={() => set('jantina', 'P')}>Perempuan</Pil>
          <Pil on={f.jantina === 'C'} onClick={() => set('jantina', 'C')}>Campuran L + P</Pil>
        </div>
      </div>
      {f.jantina === 'C' && (
        <div className="bg-purple-50 border border-purple-200 rounded-xl p-4 space-y-3">
          <span className="text-xs font-bold text-purple-800">BILANGAN LELAKI &amp; PEREMPUAN</span>
          <div className="flex flex-wrap gap-2">
            <Pil on={f.kuota === 'bebas'} onClick={() => set('kuota', 'bebas')}>Bebas</Pil>
            <Pil on={f.kuota === 'tetap'} onClick={() => set('kuota', 'tetap')}>Tetapkan bilangan</Pil>
          </div>
          {f.kuota === 'tetap' && (
            <div className="flex flex-wrap items-center gap-2.5 text-[15px] text-gray-700">
              {isKumpulan ? 'Setiap pasukan:' : `Setiap ${unit}:`}
              <input aria-label="Bilangan lelaki" type="number" min={0} value={f.L} onChange={e => set('L', e.target.value)} className={kotakNo} /> lelaki +
              <input aria-label="Bilangan perempuan" type="number" min={0} value={f.P} onChange={e => set('P', e.target.value)} className={kotakNo} /> perempuan
            </div>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        <span className="text-xs font-bold text-gray-500">SIAPA BOLEH MASUK</span>
        <div className="flex flex-wrap gap-2">
          {kumpulan.map(g => <Pil key={g.kunci} on={f.kumpulan.includes(g.kunci)} onClick={() => togolKumpulan(g.kunci)}>{g.label}</Pil>)}
        </div>
        <p className="text-xs text-gray-500">Pilih lebih dari satu = satu acara gabungan (Terbuka).</p>
      </div>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-gray-500">CORAK</span>
        <select value={f.corak} onChange={e => set('corak', e.target.value)} className="h-11 border border-gray-300 rounded-lg px-2 text-sm bg-white">
          {CORAK.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={onSimpan} className="flex-1 min-h-[48px] bg-[#003399] text-white font-bold rounded-xl">Tambah</button>
        <button type="button" onClick={onBatal} className="min-h-[48px] px-5 border border-gray-300 rounded-xl text-sm font-semibold">Batal</button>
      </div>
    </div>
  )
}
