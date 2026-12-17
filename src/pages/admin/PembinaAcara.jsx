/**
 * PembinaAcara — bina semua acara dalam satu skrin (muncul bila acara kejohanan kosong).
 *
 * Matriks: baris = acara (dari templat, boleh ubah/padam/tambah), lajur = kumpulan umur.
 * Setiap baris jawab: CARA (Ikut umur / Terbuka), JANTINA (L & P berasingan / L / P / Campuran),
 * HAD setiap sekolah/rumah (relay: pasukan × orang + simpanan). Lajur HASIL + ayat bawah baris
 * tunjuk acara sebenar yang dicipta; "Lihat senarai" papar semua dengan nombor.
 * Corak setiap acara dipilih admin (lalai Terus Final); Separuh Akhir / Final dicipta automatik.
 * Logik doc: utils/pembinaAcaraUtils.binaDocAcara.
 *
 * Templat diingat per tenant: tenants/{schoolId}/tetapan/templatAcara { SR: [], SM: [] }.
 * Had murid (individu/kumpulan) ditulis ke semua kategori; had acara ditulis ke setiap acara.
 */

import { useState, useEffect, useMemo } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { ciptaAcaraPembina } from '../../utils/acaraSimpan'
import { useBelumSimpan } from '../../hooks/useBelumSimpan'
import ModalBelumSimpan from '../../components/ModalBelumSimpan'
import {
  TEMPLAT_LALAI, CORAK, kumpulanKategori, templatUntuk, binaDocAcara, jenisDariNama,
} from '../../utils/pembinaAcaraUtils'

let idSeq = 0

const kotakNo = 'w-14 h-11 border border-gray-300 rounded-lg text-center text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#003399]/30'
const kotakKecil = 'w-11 h-10 border border-gray-300 rounded-lg text-center text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#003399]/30'

const JANTINA_PILIHAN = [
  { v: 'LP', t: 'L & P berasingan' },
  { v: 'L', t: 'Lelaki sahaja' },
  { v: 'P', t: 'Perempuan sahaja' },
  { v: 'C', t: 'Campuran L + P' },
]
const SIAPA = { LP: 'lelaki dan perempuan berasingan', L: 'lelaki', P: 'perempuan', C: 'lelaki & perempuan bercampur' }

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

function Tanda({ on, terbuka, onClick, label }) {
  const warna = terbuka ? 'bg-orange-600 border-orange-600' : 'bg-[#003399] border-[#003399]'
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={label}
      className={`w-10 h-11 rounded-xl border-2 inline-flex items-center justify-center transition-colors ${
        on ? warna : `bg-white border-dashed ${terbuka ? 'border-orange-300' : 'border-gray-300'} hover:border-gray-400`
      }`}>
      {on && (
        <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      )}
    </button>
  )
}

// Satu baris matriks → bentuk input binaDocAcara
function barisKeDoc(b) {
  const relay = b.kumpulan
  const tetap = b.jantina === 'C' && b.komp === 'tetap'
  const kL = Math.max(0, Number(b.kL) || 0), kP = Math.max(0, Number(b.kP) || 0)
  return {
    nama: b.nama, corak: b.corak, tanda: [...b.tanda], mod: b.mod, jantina: b.jantina, kumpulan: b.kumpulan,
    had: relay
      ? { pasukan: Number(b.had) || 1, saiz: Number(b.saiz) || 4, simpanan: Math.max(0, Number(b.simpanan) || 0) }
      : { atlet: tetap ? Math.max(1, kL + kP) : (Number(b.had) || 1) },
    kuotaJantina: tetap ? { L: kL, P: kP } : null,
  }
}

const LABEL_ANAK = { separuh_akhir: 'Separuh Akhir', akhir: 'Final' }
const senaraiDan = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} dan ${xs[xs.length - 1]}`)

export default function PembinaAcara({ schoolId, kejId, kategoriList, kejDefaultLorong = 8, modRumah = false, onSiap, onManual }) {
  const kumpulan = useMemo(() => kumpulanKategori(kategoriList), [kategoriList])
  const semuaKunci = kumpulan.map(g => g.kunci)
  const unit = modRumah ? 'rumah' : 'sekolah'
  const k0 = kategoriList[0] || {}
  const lalai = { had: 2, pasukan: 1, saiz: k0.saizPasukan ?? 4, simpanan: k0.simpananPasukan ?? 0 }

  const barisBaru = (nama, tanda) => {
    const relay = jenisDariNama(nama) === 'relay'
    return {
      id: `b${++idSeq}`, nama, corak: 'tf', mod: 'ikut', jantina: 'LP', tanda: new Set(tanda),
      kumpulan: relay, kumpulanManual: false,
      had: relay ? lalai.pasukan : lalai.had, saiz: lalai.saiz, simpanan: lalai.simpanan,
      komp: 'bebas', kL: relay ? 2 : 1, kP: relay ? 2 : 1,
    }
  }

  const [templatSimpan, setTemplatSimpan] = useState(null)
  const [templatKey, setTemplatKey] = useState(() => templatUntuk(kumpulan))
  const [baris, setBaris] = useState([])
  const [ubahId, setUbahId] = useState(null)
  const [namaBaru, setNamaBaru] = useState('')
  const [hadMurid, setHadMurid] = useState({ individu: k0.hadAcaraIndividu ?? 3, kumpulan: k0.hadAcaraBeregu ?? 2 })
  const [lihat, setLihat] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [diubah, setDiubah] = useState(false)  // admin sudah ubah matriks — amaran jika keluar sebelum cipta
  const [tanyaManual, setTanyaManual] = useState(false)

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

  const setHadMuridF = (k, v) => { setDiubah(true); setHadMurid(h => ({ ...h, [k]: v === '' ? '' : Math.max(0, Number(v) || 0) })) }
  const ubahBaris = (id, patch) => { setDiubah(true); setBaris(bs => bs.map(b => b.id === id ? { ...b, ...patch } : b)) }
  // Nama baharu → teka semula Individu/Kumpulan, kecuali admin sudah pilih sendiri
  // Tukar jenis → had & komposisi lalai ikut jenis baharu (orang ↔ pasukan)
  const patchJenis = kumpulan => ({ kumpulan, had: kumpulan ? lalai.pasukan : lalai.had, kL: kumpulan ? 2 : 1, kP: kumpulan ? 2 : 1 })
  const ubahNama = (b, nama) => {
    const k = jenisDariNama(nama) === 'relay'
    ubahBaris(b.id, b.kumpulanManual || k === b.kumpulan ? { nama } : { nama, ...patchJenis(k) })
  }
  const tukarJenis = (b, kumpulan) => {
    if (kumpulan !== b.kumpulan) ubahBaris(b.id, { ...patchJenis(kumpulan), kumpulanManual: true })
  }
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
    setDiubah(true)
  }

  const hadGlobal = { atlet: lalai.had, pasukan: lalai.pasukan, saiz: Number(lalai.saiz) || 4, simpanan: Number(lalai.simpanan) || 0 }
  const docs = binaDocAcara({ baris: baris.map(barisKeDoc), kumpulan, had: hadGlobal, kejDefaultLorong })
  const bilUtama = docs.filter(d => !d.data.parentAcaraId).length
  const bilAuto = docs.length - bilUtama
  const bilTerbuka = docs.filter(d => !d.data.parentAcaraId && d.data.isTerbuka).length

  useBelumSimpan('pembinaAcara', diubah && !saving,
    `Senarai ${docs.length} acara belum dicipta. Tekan "Simpan & cipta" dahulu — jika keluar sekarang, semua tetapan dalam matriks akan hilang.`)

  async function handleCipta() {
    if (docs.length === 0) return setErr('Tanda sekurang-kurangnya satu umur.')
    setSaving(true); setErr('')
    try {
      await ciptaAcaraPembina({
        schoolId, kejId, docs, kategoriList, templatKey,
        namaTemplat: baris.map(b => b.nama.trim()).filter(Boolean),
        hadKategori: {
          hadAcaraIndividu: Number(hadMurid.individu) || 0,
          hadAcaraBeregu: Number(hadMurid.kumpulan) || 0,
        },
      })
      setDiubah(false)
      onSiap(docs.length)
    } catch (e) {
      setErr('Ralat: ' + e.message)
      setSaving(false)
    }
  }

  if (templatSimpan === null) return <div className="py-16 text-center text-sm text-gray-400">Memuatkan…</div>

  // Hasil + ayat setiap baris (dikira dari binaDocAcara sebenar — paparan = apa yang dicipta)
  function infoBaris(b) {
    const n = binaDocAcara({ baris: [barisKeDoc(b)], kumpulan, had: hadGlobal, kejDefaultLorong }).filter(d => !d.data.parentAcaraId).length
    const label = kumpulan.filter(g => b.tanda.has(g.kunci)).map(g => g.label)
    const terbuka = b.mod === 'terbuka'
    let ayat
    if (n === 0) ayat = 'Tanda sekurang-kurangnya satu umur.'
    else if (terbuka && label.length === 1) ayat = 'Hanya satu umur ditanda — sama seperti Ikut umur.'
    else if (terbuka) ayat = `Murid ${senaraiDan(label)} bertanding BERSAMA dalam satu acara ${b.jantina === 'LP' ? '(satu acara lelaki, satu acara perempuan)' : `(${SIAPA[b.jantina]})`}. Pingat dikira bersama.`
    else ayat = `Setiap umur bertanding SENDIRI (${SIAPA[b.jantina]}). Setiap acara ada pingat sendiri.`
    return { n, ayat, terbuka: terbuka && label.length > 1 }
  }

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Had murid — terpakai semua kategori */}
      <section className="bg-white border border-gray-200 rounded-2xl px-5 py-4 space-y-2">
        <p className="text-xs font-bold text-gray-500 tracking-wide">HAD SETIAP MURID</p>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-[15px] text-gray-700">
          Seorang murid maks
          <input aria-label="Had acara individu" type="number" min={0} value={hadMurid.individu} onChange={e => setHadMuridF('individu', e.target.value)} className={kotakNo} />
          acara individu +
          <input aria-label="Had acara kumpulan" type="number" min={0} value={hadMurid.kumpulan} onChange={e => setHadMuridF('kumpulan', e.target.value)} className={kotakNo} />
          acara kumpulan
        </div>
        <p className="text-xs text-gray-500">Had setiap {unit} untuk setiap acara diisi dalam jadual di bawah (lajur Had).</p>
      </section>

      {/* Matriks */}
      <section className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold text-gray-900">Acara apa untuk setiap {modRumah ? 'tahun' : 'kategori'}?</h2>
          <div className="flex gap-1.5">
            <Pil on={templatKey === 'SR'} onClick={() => { setDiubah(true); isiTemplat('SR', templatSimpan) }}>Sekolah Rendah</Pil>
            <Pil on={templatKey === 'SM'} onClick={() => { setDiubah(true); isiTemplat('SM', templatSimpan) }}>Sekolah Menengah</Pil>
          </div>
        </div>
        <p className="text-sm text-gray-600 -mt-2">
          <b className="text-[#003399]">Ikut umur</b> = setiap umur acara sendiri. <b className="text-orange-700">Terbuka</b> = umur ditanda digabung jadi satu acara. Klik nama untuk tukar.
        </p>

        <div className="overflow-x-auto">
          <table className="border-separate min-w-full" style={{ borderSpacing: '4px 0' }}>
            <thead>
              <tr className="text-xs text-gray-500">
                <th className="text-left font-bold pr-2 pb-2">ACARA</th>
                <th className="text-left font-bold pb-2">CARA</th>
                {kumpulan.map(g => <th key={g.kunci} className="text-sm font-extrabold text-gray-700 w-10 pb-2">{g.label}</th>)}
                <th className="text-left font-bold pb-2">JANTINA</th>
                <th className="text-left font-bold pb-2">HAD / {unit.toUpperCase()}</th>
                <th className="text-left font-bold pb-2">HASIL</th>
                <th className="text-left font-bold pb-2">CORAK</th>
                <th><span className="sr-only">Padam</span></th>
              </tr>
            </thead>
            {baris.map(b => {
              const relay = b.kumpulan
              const terbuka = b.mod === 'terbuka'
              const isC = b.jantina === 'C'
              const tetap = isC && b.komp === 'tetap'
              const info = infoBaris(b)
              const lajur = kumpulan.length + 7
              const bg = terbuka ? 'bg-orange-50' : ''
              const setiap = relay ? 'setiap pasukan' : `setiap ${unit}`
              return (
                <tbody key={b.id}>
                  <tr className={bg}>
                    <td className={`pr-2 pt-2 min-w-[96px] rounded-tl-xl ${terbuka ? 'pl-2' : ''}`}>
                      {ubahId === b.id ? (
                        <input autoFocus value={b.nama} onChange={e => ubahNama(b, e.target.value)}
                          onBlur={() => setUbahId(null)} onKeyDown={e => e.key === 'Enter' && setUbahId(null)}
                          aria-label="Nama acara" className="h-10 w-40 border border-[#003399] rounded-lg px-2 text-sm font-bold" />
                      ) : (
                        <button type="button" onClick={() => setUbahId(b.id)} className="text-left min-h-[32px] font-bold text-gray-900 hover:text-[#003399]">
                          {b.nama || <span className="text-gray-400 italic">tanpa nama</span>}
                        </button>
                      )}
                      <div className="flex mt-0.5 rounded-md border border-gray-300 overflow-hidden w-fit" role="group" aria-label={`Jenis penyertaan ${b.nama}`}>
                        <button type="button" aria-pressed={!relay} onClick={() => tukarJenis(b, false)}
                          className={`h-7 px-2 text-[11px] font-bold ${!relay ? 'bg-gray-700 text-white' : 'bg-white text-gray-600'}`}>Individu</button>
                        <button type="button" aria-pressed={relay} onClick={() => tukarJenis(b, true)}
                          className={`h-7 px-2 text-[11px] font-bold ${relay ? 'bg-purple-700 text-white' : 'bg-white text-gray-600'}`}>Kumpulan</button>
                      </div>
                    </td>
                    <td className="pt-2">
                      <div className="flex rounded-lg border-2 border-gray-300 overflow-hidden h-10" role="group" aria-label={`Cara bertanding ${b.nama}`}>
                        <button type="button" aria-pressed={!terbuka} onClick={() => ubahBaris(b.id, { mod: 'ikut' })}
                          className={`px-2.5 text-xs font-extrabold whitespace-nowrap ${!terbuka ? 'bg-[#003399] text-white' : 'bg-white text-gray-600'}`}>Ikut umur</button>
                        <button type="button" aria-pressed={terbuka} onClick={() => ubahBaris(b.id, { mod: 'terbuka' })}
                          className={`px-2.5 text-xs font-extrabold ${terbuka ? 'bg-orange-600 text-white' : 'bg-white text-gray-600'}`}>Terbuka</button>
                      </div>
                    </td>
                    {kumpulan.map(g => (
                      <td key={g.kunci} className="text-center pt-2">
                        <Tanda on={b.tanda.has(g.kunci)} terbuka={terbuka} onClick={() => togolTanda(b, g.kunci)} label={`${b.nama} ${g.label}`} />
                      </td>
                    ))}
                    <td className="pt-2">
                      <select aria-label={`Jantina ${b.nama}`} value={b.jantina} onChange={e => ubahBaris(b.id, { jantina: e.target.value })}
                        className="h-10 border border-gray-300 rounded-lg px-1.5 text-[13px] bg-white">
                        {JANTINA_PILIHAN.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
                      </select>
                    </td>
                    <td className="pt-2 whitespace-nowrap">
                      {relay ? (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1 text-xs text-gray-700">
                            <input aria-label={`Bilangan pasukan ${b.nama}`} type="number" min={1} value={b.had}
                              onChange={e => ubahBaris(b.id, { had: e.target.value })} className={kotakKecil} />
                            psk ×
                            <input aria-label={`Orang setiap pasukan ${b.nama}`} type="number" min={2} value={b.saiz}
                              onChange={e => ubahBaris(b.id, { saiz: e.target.value })} className={kotakKecil + ' border-purple-300'} />
                            +
                            <input aria-label={`Simpanan ${b.nama}`} type="number" min={0} value={b.simpanan}
                              onChange={e => ubahBaris(b.id, { simpanan: e.target.value })} className={kotakKecil} />
                          </div>
                          <p className="text-[11px] font-bold text-purple-800">
                            {Number(b.saiz) || 4} orang sepasukan · maks {(Number(b.had) || 1) * ((Number(b.saiz) || 4) + Math.max(0, Number(b.simpanan) || 0))} atlet
                          </p>
                        </div>
                      ) : tetap ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-gray-700">
                          <span className="w-11 h-10 rounded-lg bg-purple-100 text-purple-900 font-extrabold inline-flex items-center justify-center">
                            {(Number(b.kL) || 0) + (Number(b.kP) || 0)}
                          </span>
                          orang (auto)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-gray-700">
                          <input aria-label={`Had ${b.nama}`} type="number" min={1} value={b.had}
                            onChange={e => ubahBaris(b.id, { had: e.target.value })} className={kotakKecil} />
                          orang
                        </span>
                      )}
                    </td>
                    <td className="pt-2 whitespace-nowrap">
                      <b className={`text-base ${info.n === 0 ? 'text-gray-400' : info.terbuka ? 'text-orange-700' : 'text-[#003399]'}`}>
                        {info.n === 0 ? '—' : `${info.n} acara`}
                      </b>
                      {info.terbuka && <span className="ml-1.5 text-[10px] font-extrabold text-white bg-orange-600 rounded-full px-2 py-0.5">TERBUKA</span>}
                    </td>
                    <td className="pt-2">
                      <select aria-label={`Corak ${b.nama}`} value={b.corak} onChange={e => ubahBaris(b.id, { corak: e.target.value })}
                        className="h-10 w-32 border border-gray-300 rounded-lg px-1.5 text-[13px] bg-white">
                        {CORAK.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </td>
                    <td className={`pt-2 rounded-tr-xl ${terbuka ? 'pr-2' : ''}`}>
                      <button type="button" onClick={() => { setDiubah(true); setBaris(bs => bs.filter(x => x.id !== b.id)) }} aria-label={`Padam ${b.nama}`}
                        className="w-11 h-11 rounded-lg border border-gray-200 bg-white text-red-700 hover:bg-red-50 inline-flex items-center justify-center">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                      </button>
                    </td>
                  </tr>
                  <tr className={bg}>
                    <td colSpan={lajur} className={`pb-3 pt-1 rounded-b-xl ${terbuka ? 'px-2' : ''}`}>
                      <p className="text-sm text-gray-800">
                        <b className={info.n === 0 ? 'text-amber-700' : info.terbuka ? 'text-orange-700' : 'text-[#003399]'}>
                          → {info.n === 0 ? 'Belum ada umur.' : `${info.n} acara.`}
                        </b>{' '}{info.ayat}
                      </p>
                      {isC && (
                        <div className="mt-1.5 inline-flex flex-wrap items-center gap-2 bg-purple-50 border border-purple-200 rounded-lg px-3 py-1.5 text-sm text-gray-700">
                          <b className="text-purple-800">Komposisi {setiap}:</b>
                          <button type="button" aria-pressed={!tetap} onClick={() => ubahBaris(b.id, { komp: 'bebas' })}
                            className={`min-h-[36px] px-3 rounded-lg border-2 text-xs font-bold ${!tetap ? 'bg-purple-700 border-purple-700 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>Bebas</button>
                          <button type="button" aria-pressed={tetap} onClick={() => ubahBaris(b.id, { komp: 'tetap' })}
                            className={`min-h-[36px] px-3 rounded-lg border-2 text-xs font-bold ${tetap ? 'bg-purple-700 border-purple-700 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>Tetapkan bilangan</button>
                          {tetap && (
                            <>
                              <input aria-label="Bilangan lelaki" type="number" min={0} value={b.kL} onChange={e => ubahBaris(b.id, { kL: e.target.value })} className={kotakKecil + ' border-purple-300'} />
                              lelaki +
                              <input aria-label="Bilangan perempuan" type="number" min={0} value={b.kP} onChange={e => ubahBaris(b.id, { kP: e.target.value })} className={kotakKecil + ' border-purple-300'} />
                              perempuan
                            </>
                          )}
                          <span className="text-xs text-gray-600">
                            — {tetap
                              ? (relay ? `setiap pasukan WAJIB sekurang-kurangnya ${Number(b.kL) || 0}L + ${Number(b.kP) || 0}P` : `maks ${Number(b.kL) || 0} lelaki + ${Number(b.kP) || 0} perempuan ${setiap}`)
                              : `${unit} hantar mana-mana lelaki/perempuan sehingga had`} · bilangan acara tetap sama
                          </span>
                        </div>
                      )}
                    </td>
                  </tr>
                </tbody>
              )
            })}
          </table>
        </div>

        <div className="flex flex-wrap gap-2">
          <input value={namaBaru} onChange={e => setNamaBaru(e.target.value)} onKeyDown={e => e.key === 'Enter' && tambahBaris()}
            aria-label="Nama acara baharu" placeholder="Tambah acara ke senarai, cth: 60M, Lari Dalam Guni"
            className="flex-1 min-w-[200px] h-11 border border-gray-300 rounded-lg px-3 text-sm" />
          <button type="button" onClick={tambahBaris} className="h-11 px-4 rounded-lg border-2 border-[#003399] text-[#003399] text-sm font-bold">+ Tambah acara</button>
        </div>

        {err && <p className="text-sm text-red-700">{err}</p>}

        {/* Langkah akhir */}
        <div className="border-2 border-[#003399] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[280px] space-y-1">
              <p className="text-xs font-extrabold text-gray-500 tracking-wide">LANGKAH AKHIR</p>
              <p className="text-lg font-extrabold text-[#003399]">
                Bila tekan butang, {docs.length} acara akan dimasukkan ke menu Acara &amp; Jadual
              </p>
              <p className="text-sm text-gray-700">
                Setiap acara = satu pertandingan dengan nombor acara, start list, keputusan dan pingat sendiri.
                {' '}{bilUtama - bilTerbuka} ikut umur · {bilTerbuka} terbuka{bilAuto > 0 && <> · {bilAuto} separuh akhir/final automatik</>}.
                {' '}Semua boleh diubah atau dipadam kemudian.
              </p>
            </div>
            <button type="button" onClick={() => setLihat(v => !v)} disabled={docs.length === 0}
              className="min-h-[52px] px-5 rounded-xl border-2 border-[#003399] text-[#003399] text-sm font-bold disabled:opacity-40">
              {lihat ? 'Sorok senarai ▴' : `Lihat senarai ${docs.length} acara ▾`}
            </button>
            <button onClick={handleCipta} disabled={saving || docs.length === 0}
              className="min-h-[52px] px-7 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-base font-bold rounded-xl">
              {saving ? 'Menyimpan…' : `Simpan & cipta ${docs.length} acara`}
            </button>
          </div>
          {lihat && docs.length > 0 && (
            <ul className="border-t border-gray-200 pt-3 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1">
              {docs.map(d => (
                <li key={d.id} className="flex items-center gap-2 text-[13px] py-0.5">
                  <b className="w-9 text-gray-600">#{d.id}</b>
                  <span className="text-gray-900 font-medium">{d.data.namaAcara}</span>
                  {d.data.parentAcaraId
                    ? <span className="text-[10px] font-bold text-green-800 bg-green-100 rounded-full px-1.5 py-0.5">{LABEL_ANAK[d.data.peringkat] || 'Final'}</span>
                    : d.data.isTerbuka && <span className="text-[10px] font-extrabold text-white bg-orange-600 rounded-full px-1.5 py-0.5">TERBUKA</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-xs text-gray-500">Senarai nama acara ini diingat untuk kejohanan akan datang. Nombor acara disusun semula ikut hari di tab Jadual.</p>
      </section>

      {/* Bar simpan melekat — sentiasa nampak semasa skrol matriks */}
      <div className={`sticky bottom-0 z-20 rounded-2xl border-2 shadow-lg px-4 py-3 flex flex-wrap items-center gap-3 ${
        diubah ? 'bg-amber-50 border-amber-400' : 'bg-white border-[#003399]'}`}>
        <p className="flex-1 min-w-[220px] text-sm text-gray-800">
          {diubah
            ? <><b className="text-amber-800">Belum disimpan.</b> Tekan butang ini bila selesai — {docs.length} acara akan dimasukkan ke Acara &amp; Jadual.</>
            : <><b className="text-[#003399]">{docs.length} acara</b> sedia dicipta. Ubah matriks jika perlu, kemudian tekan simpan.</>}
        </p>
        {err && <p className="w-full text-sm text-red-700 order-last">{err}</p>}
        <button onClick={handleCipta} disabled={saving || docs.length === 0}
          className="min-h-[48px] px-6 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-base font-bold rounded-xl">
          {saving ? 'Menyimpan…' : `Simpan & cipta ${docs.length} acara`}
        </button>
      </div>

      <div className="text-center">
        <button type="button" onClick={() => (diubah ? setTanyaManual(true) : onManual())} className="min-h-[44px] text-sm text-gray-500 underline hover:text-[#003399]">
          Bina sendiri satu-satu (mahir)
        </button>
      </div>
      {tanyaManual && (
        <ModalBelumSimpan mesej="Matriks acara belum dicipta. Jika beralih ke bina satu-satu, semua tetapan dalam matriks akan hilang."
          onBatal={() => setTanyaManual(false)} onTerus={() => { setDiubah(false); setTanyaManual(false); onManual() }} />
      )}
    </div>
  )
}
