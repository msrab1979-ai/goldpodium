/**
 * PanelTerbuka — "Siapa boleh masuk" dalam baris Tambah/Edit acara (AcaraSetup).
 *
 * Langkah: Satu kategori / Terbuka → Jantina → Umur. Kod kategori dikira sendiri
 * (terbukaUtils), admin tak perlu kenal L12 / BLP15. kategoriTerbuka ialah satu-satunya
 * sumber kebenaran — cip umur "dipilih" dibaca dari senarai kod itu.
 * Data lama yang tak boleh dibaca sebagai jantina × umur dibuka dalam mod Lanjutan (cip kod).
 */

import React, { useMemo, useState } from 'react'
import {
  kumpulanKategori, isGabung, labelJantina, kodKumpulan, kumpulanDipilih, kodDariKumpulan, bolehMudah,
} from '../../utils/terbukaUtils'

const JANTINA = [
  { j: 'L', label: 'Lelaki' },
  { j: 'P', label: 'Perempuan' },
  { j: 'C', label: 'Gabung L + P' },
]

function Langkah({ no, tajuk, children }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="w-5 h-5 shrink-0 rounded-full bg-[#003399] text-white text-[10px] font-bold flex items-center justify-center mt-1">{no}</span>
      <div className="flex-1 min-w-0 space-y-1.5">
        <p className="text-xs font-bold text-gray-700 mt-1">{tajuk}</p>
        {children}
      </div>
    </div>
  )
}

export default function PanelTerbuka({
  kategoriList = [], kategoriKod, isTerbuka, setIsTerbuka, jantina, setJantina,
  katTerbuka, setKatTerbuka, kuota, setKuota, isKumpulan, kosongSemua = false,
}) {
  const kumpulan = useMemo(() => kumpulanKategori(kategoriList), [kategoriList])
  const [lanjutan, setLanjutan] = useState(() => !bolehMudah(kumpulan, katTerbuka, jantina))
  const gabung  = isGabung(jantina)
  const dipilih = kumpulanDipilih(kumpulan, katTerbuka)

  // Kumpulan yang ada kategori untuk jantina ini, dipecah ikut jenis institusi (SR / SM / …)
  const baris = useMemo(() => {
    const map = new Map()
    kumpulan.filter(g => kodKumpulan(g, jantina).length > 0).forEach(g => {
      const jenis = (g.L || g.P || g.U)?.jenisSekolah || ''
      if (!map.has(jenis)) map.set(jenis, [])
      map.get(jenis).push(g)
    })
    return [...map.entries()]
  }, [kumpulan, jantina])

  function pilihTerbuka() {
    setIsTerbuka(true)
    // Bawa kategori yang sudah dipilih di lajur Kategori sebagai umur pertama
    if (katTerbuka.length === 0 && kategoriKod && kategoriKod !== 'TERBUKA') {
      const g = kumpulan.find(x => kodKumpulan(x, 'C').includes(kategoriKod))
      if (g) setKatTerbuka(kodDariKumpulan(kumpulan, [g.kunci], jantina))
    }
  }

  function pilihJantina(j) {
    setJantina(j)
    if (!lanjutan) setKatTerbuka(kodDariKumpulan(kumpulan, dipilih, j))
  }

  function togolKumpulan(kunci) {
    const next = dipilih.includes(kunci) ? dipilih.filter(x => x !== kunci) : [...dipilih, kunci]
    setKatTerbuka(kodDariKumpulan(kumpulan, next, jantina))
  }

  function pilihSemua(gs) {
    const next = [...new Set([...dipilih, ...gs.map(g => g.kunci)])]
    setKatTerbuka(kodDariKumpulan(kumpulan, next, jantina))
  }

  function togolKod(kod) {
    setKatTerbuka(katTerbuka.includes(kod) ? katTerbuka.filter(x => x !== kod) : [...katTerbuka, kod])
  }

  function keMudah() {
    setKatTerbuka(kodDariKumpulan(kumpulan, dipilih, jantina))
    setLanjutan(false)
  }

  const labelDipilih = kumpulan.filter(g => dipilih.includes(g.kunci)).map(g => g.label)
  const pilBtn = on => `min-h-[36px] px-3.5 rounded-lg border-2 text-xs font-bold transition-colors ${
    on ? 'bg-[#003399] border-[#003399] text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-[#003399]/50'}`

  return (
    <div className="space-y-3 py-1">
      <Langkah no={1} tajuk="Siapa boleh masuk acara ini?">
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!isTerbuka} onClick={() => setIsTerbuka(false)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg border-2 text-left transition-colors ${!isTerbuka ? 'border-[#003399] bg-blue-50' : 'border-gray-300 bg-white hover:border-gray-400'}`}>
            <span className={`block text-xs font-bold ${!isTerbuka ? 'text-[#003399]' : 'text-gray-700'}`}>{!isTerbuka ? '● ' : '○ '}Satu kategori</span>
            <span className="block text-[10px] text-gray-500">Pilih di lajur Kategori, cth L12 sahaja</span>
          </button>
          <button type="button" aria-pressed={isTerbuka} onClick={pilihTerbuka}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg border-2 text-left transition-colors ${isTerbuka ? 'border-orange-500 bg-orange-50' : 'border-gray-300 bg-white hover:border-gray-400'}`}>
            <span className={`block text-xs font-bold ${isTerbuka ? 'text-orange-800' : 'text-gray-700'}`}>{isTerbuka ? '● ' : '○ '}Terbuka</span>
            <span className="block text-[10px] text-gray-500">Gabung beberapa umur / jantina</span>
          </button>
        </div>
      </Langkah>

      {isTerbuka && (
        <>
          <Langkah no={2} tajuk="Jantina">
            <div className="flex flex-wrap gap-2">
              {JANTINA.map(o => {
                const on = o.j === 'C' ? gabung : jantina === o.j
                return (
                  <button key={o.j} type="button" aria-pressed={on} onClick={() => pilihJantina(o.j)} className={pilBtn(on)}>
                    {o.label}
                  </button>
                )
              })}
            </div>
            {gabung && (
              <div className="inline-flex flex-wrap items-center gap-1.5 bg-purple-50 border border-purple-200 rounded-lg px-3 py-1.5 text-xs text-gray-700">
                <span className="font-bold text-purple-800">{isKumpulan ? 'Setiap pasukan sekurang-kurangnya:' : 'Maks setiap sekolah:'}</span>
                <input aria-label="Bilangan lelaki" type="number" min={0} value={kuota.L}
                  onChange={e => setKuota({ ...kuota, L: e.target.value })}
                  className="w-12 h-8 border border-purple-300 rounded text-center text-sm font-bold bg-white" />
                <span>lelaki +</span>
                <input aria-label="Bilangan perempuan" type="number" min={0} value={kuota.P}
                  onChange={e => setKuota({ ...kuota, P: e.target.value })}
                  className="w-12 h-8 border border-purple-300 rounded text-center text-sm font-bold bg-white" />
                <span>perempuan</span>
                <span className="text-[10px] text-gray-500">(kosong = bebas)</span>
              </div>
            )}
          </Langkah>

          <Langkah no={3} tajuk={lanjutan ? 'Kategori layak (mod lanjutan)' : 'Umur yang boleh masuk — tekan semua yang berkenaan'}>
            {lanjutan ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {kategoriList.map(k => {
                    const on = katTerbuka.includes(k.kod)
                    return (
                      <button key={k.kod} type="button" aria-pressed={on} onClick={() => togolKod(k.kod)}
                        className={`min-h-[30px] px-2.5 rounded-md border text-[11px] font-bold ${on ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-gray-600 border-gray-300'}`}>
                        {on ? '✓ ' : ''}{k.kod}
                      </button>
                    )
                  })}
                </div>
                <button type="button" onClick={keMudah} className="text-[11px] font-semibold text-[#003399] underline">
                  ← Kembali ke pilihan mudah (jantina + umur)
                </button>
              </>
            ) : (
              <>
                {baris.length === 0 && (
                  <p className="text-[11px] text-amber-700">Tiada kategori untuk jantina ini. Semak Setup Kategori.</p>
                )}
                {baris.map(([jenis, gs]) => (
                  <div key={jenis || '-'} className="space-y-1">
                    <div className="flex items-center gap-3">
                      {baris.length > 1 && <span className="text-[10px] font-bold text-gray-500 tracking-wide">{jenis || 'LAIN'}</span>}
                      <button type="button" onClick={() => pilihSemua(gs)} className="text-[11px] font-semibold text-[#003399] underline">
                        Pilih semua
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {gs.map(g => {
                        const on = dipilih.includes(g.kunci)
                        return (
                          <button key={g.kunci} type="button" aria-pressed={on} onClick={() => togolKumpulan(g.kunci)}
                            className={`min-w-[64px] h-12 px-2 rounded-lg border-2 flex flex-col items-center justify-center transition-colors ${
                              on ? 'border-orange-500 bg-orange-50' : 'border-gray-300 bg-white hover:border-orange-300'}`}>
                            <span className={`text-sm font-black ${on ? 'text-orange-800' : 'text-gray-700'}`}>{on ? '✓ ' : ''}{g.label}</span>
                            <span className="text-[9px] text-gray-500 font-mono">{kodKumpulan(g, jantina).join(' · ')}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setLanjutan(true)} className="text-[11px] text-gray-500 underline hover:text-[#003399]">
                  Lanjutan: pilih kod sendiri
                </button>
              </>
            )}
          </Langkah>

          {katTerbuka.length > 0 ? (
            <div className="ml-7 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 space-y-0.5">
              <p className="text-[10px] font-bold text-emerald-800 tracking-wide">RINGKASAN — SEMAK SEBELUM SIMPAN</p>
              <p className="text-sm font-bold text-emerald-900">
                {lanjutan
                  ? 'Hanya kategori di bawah boleh didaftar.'
                  : `${labelJantina(jantina)} ${labelDipilih.join(', ')} boleh didaftar. Umur lain tidak boleh.`}
              </p>
              {gabung && (kuota.L !== '' || kuota.P !== '') && (
                <p className="text-xs text-emerald-800">
                  {Number(kuota.L) || 0} lelaki + {Number(kuota.P) || 0} perempuan {isKumpulan ? 'setiap pasukan (sekurang-kurangnya)' : 'maks setiap sekolah'}
                </p>
              )}
              <p className="text-[10px] text-gray-500 font-mono">Kategori sistem: {katTerbuka.join(' · ')}</p>
            </div>
          ) : kosongSemua ? (
            <p className="ml-7 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs font-semibold text-amber-800">
              Tiada umur dipilih — tetapan lama: SEMUA kategori boleh masuk.
            </p>
          ) : (
            <p className="ml-7 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs font-semibold text-amber-800">
              Pilih sekurang-kurangnya satu umur.
            </p>
          )}
        </>
      )}
    </div>
  )
}
