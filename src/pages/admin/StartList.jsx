/**
 * StartList — /dashboard/startlist
 *
 * Jana start list dari pendaftaran, assign lorong/giliran, buat heat.
 *
 * Fungsi utama:
 *  1. Pilih kejohanan → pilih acara
 *  2. Papar semua peserta berdaftar
 *  3. Susun heat berdasarkan bilangan peserta + bilanganLorong
 *     - terus_final   : peserta ≤ lorong
 *     - heat_final    : peserta ≤ lorong × 3
 *     - saringan_heat_final : peserta > lorong × 3
 *  4. Assign lorong (random draw / manual drag)
 *  5. Padang & mass_start: assign giliran (no urutan)
 *  6. Simpan heat ke Firestore: kejohanan/{id}/acara/{id}/heat/{heatId}
 *  7. Export PDF Start List (jsPDF + AutoTable)
 *
 * heatId format: {aceraId}-H{noHeat}   cth: ACR-100M-L-A-H1
 * Fasa: heat | final | saringan
 */

import { selarasKunciAcara, aliasAcara } from '../../utils/kunciMurid'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  collection, getDoc, doc, setDoc, deleteDoc, updateDoc,
  serverTimestamp, query, orderBy, where, writeBatch, deleteField,
} from 'firebase/firestore'
import { db } from '../../firebase/config'
import { getDocsPelayan } from '../../utils/bacaPelayan'
import { idAtlet } from '../../utils/atletIdUtils'
import { perluTerusFinal, semakRantaianTerusFinal, tambahTerusFinalKeBatch, noAnak } from '../../utils/terusFinalAuto'
import { useAuth } from '../../context/AuthContext'
import useSchoolId from '../../hooks/useSchoolId'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { cariRekodUntukAcara, formatPrestasiRekod, tahunRekod, lokasiRekod } from '../../utils/rekodUtils'
import { selectFinalists, getFinalistSetup, getJenisTab, serpentineSeed, bandingFinalis, infoWildcardTanpaMasa, bilHeatSaringan, denganBilHeatSF } from '../../utils/finalistUtils'
import { rollbackPostRasmi } from '../../utils/postRasmiUtils'
import { bacaPetaKelas, heatsDenganKelas, namaDenganKelas } from '../../utils/kelasUtils'

// Kejohanan tidak pakai BIB (kej.pakaiBib === false) — lajur BIB disorok di skrin + PDF.
// Diset oleh komponen utama StartList; noBib KEKAL kunci dalaman.
let PAKAI_BIB = true
import {
  WA_LORONG_KUMPULAN_DEFAULT,
  WA_LORONG_HEAT_REMOVE,
  assignLorongFinal,
  assignLorongHeat,
  detectJenisLorong,
  katLabel,
  buatStartListPDFUnified, buangLajurBib } from '../../utils/startListPdfUtils'

// ─── Helper ───────────────────────────────────────────────────────────────────

// ─── Konstanta ────────────────────────────────────────────────────────────────

// Dikemas kini dari wa_config Firestore apabila kejohanan dipilih
let LORONG_KUMPULAN    = { ...WA_LORONG_KUMPULAN_DEFAULT }   // final — kumpulan undian
let LORONG_HEAT_REMOVE = { ...WA_LORONG_HEAT_REMOVE }        // heat  — lorong dikosongkan

const FASA_LABEL = {
  heat:          'Heat / Saringan',
  final:         'Final',
  saringan_qf:   'Saringan / QF',
  saringan_sf:   'Saringan / SF',
  separuh_akhir: 'Separuh Akhir',
  terus_final:   'Terus Final',
}

const STATUS_HEAT = {
  belum_mula:   { label: 'Belum Mula',   color: 'bg-gray-100 text-gray-600' },
  sedang_jalan: { label: 'Sedang Jalan', color: 'bg-amber-100 text-amber-700' },
  selesai:      { label: 'Selesai',      color: 'bg-green-100 text-green-700' },
}

/**
 * Tapis peserta untuk sesuatu acara dari senarai pendaftaran mentah.
 * 1. Match aceraId/doc id dalam acaraIds (sumber utama)
 * 2. GUARD JANTINA — walau acaraIds rosak (pendaftaran lama sebelum Gate 4, atau
 *    silap tick acara silang jantina), peserta jantina berbeza TIDAK masuk start
 *    list. Acara campuran ('C'/'Campuran') tidak ditapis. Peserta tanpa field
 *    jantina dibiar lalu (tenant lama) supaya tiada regresi.
 * Guna di ketiga-tiga tempat StartList kumpul peserta — jangan pecah corak.
 */
// Kunci Murid Selepas Jana — gagal kunci TIDAK membatalkan jana (heat sudah ditulis)
async function kunciSelepasJana(schoolId, kejId, ids, kunci) {
  try { await selarasKunciAcara(schoolId, kejId, ids, kunci) }
  catch (e) { console.warn('selarasKunciAcara:', e) }
}
const aliasDenganAnak = acara => [...aliasAcara(acara), acara?.finalDijanaKe].filter(Boolean).map(String)

function tapisPesertaAcara(pesertaAll, acara) {
  const aliases = new Set([acara.aceraId, acara.id].filter(Boolean))
  const jAcara = acara.jantina
  const tapisJantina = jAcara === 'L' || jAcara === 'P'  // bukan campuran / kosong
  return (pesertaAll || []).filter(p => {
    if (!(p.acaraIds || []).some(id => aliases.has(id))) return false
    if (tapisJantina && (p.jantina === 'L' || p.jantina === 'P') && p.jantina !== jAcara) return false
    return true
  })
}

const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm ' +
  'focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399] bg-gray-50'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tentukanFasa(bilanganPeserta, bilanganLorong) {
  if (bilanganPeserta <= bilanganLorong)       return 'terus_final'
  if (bilanganPeserta <= bilanganLorong * 3)   return 'heat_final'
  return 'saringan_heat_final'
}

/**
 * Bahagi peserta kepada heat dengan MEMINIMUMKAN atlet sekolah sama dalam heat sama.
 *
 * Kaedah: greedy direct assignment — setiap atlet dihantar terus ke heat terbaik:
 *   1. Sekolah terbesar diproses dahulu (lebih ramai atlet → perlu tersebar awal)
 *   2. Untuk setiap atlet: pilih heat dengan paling sikit atlet dari sekolah sama
 *   3. Tiebreak: pilih heat dengan paling sikit jumlah atlet (keseimbangan)
 *   4. Saiz heat dikawal: max = ceil(n/H), tiada heat boleh melebihi had ini
 *
 * Ini lebih tepat dari serpentine kerana serpentine ada corak zigzag (period≠H)
 * yang boleh bawa atlet sekolah sama kembali ke heat sama walaupun sudah interleave.
 *
 * Contoh: A×5, B×4, C×3, 3 heat → A tersebar 2-2-1 (minimum teori: ceil(5/3)=2) ✓
 */
function bahagikanKeHeatAdil(peserta, bilanganLorong) {
  const n = peserta.length
  if (n === 0) return []
  const H = Math.ceil(n / bilanganLorong)
  if (H === 1) return [peserta]

  const maxSize = Math.ceil(n / H)
  const heats   = Array.from({ length: H }, () => [])

  // Susun: sekolah terbesar dahulu, kekalkan urutan dalam sekolah
  // (urutan dalam sekolah sudah rawak jika caraDraw='random' — caller shuffle dulu)
  const groups = {}
  for (const p of peserta) {
    const k = p.kodSekolah || '__'
    if (!groups[k]) groups[k] = []
    groups[k].push(p)
  }
  const sorted = Object.values(groups)
    .sort((a, b) => b.length - a.length)
    .flat()

  for (const atlet of sorted) {
    const ks = atlet.kodSekolah || '__'
    const same  = heats.map(h => h.filter(p => (p.kodSekolah || '__') === ks).length)
    const total = heats.map(h => h.length)

    let best = -1
    for (let i = 0; i < H; i++) {
      if (total[i] >= maxSize) continue               // heat penuh
      if (best === -1) { best = i; continue }
      if (same[i] < same[best]) { best = i; continue }
      if (same[i] === same[best] && total[i] < total[best]) best = i
    }
    // Fallback: semua heat penuh (sangat jarang) → masuk yang paling sikit
    if (best === -1) {
      let minT = Infinity
      for (let i = 0; i < H; i++) if (total[i] < minT) { minT = total[i]; best = i }
    }
    heats[best].push(atlet)
  }

  return heats
}

/**
 * Bahagi peserta kepada heat secara merata.
 * Peserta diagihkan supaya setiap heat seimbang (bukan semua penuh dulu).
 * Kaedah: isi dari belakang (heat terakhir boleh ada kurang peserta).
 */
function bahagikanKeHeat(peserta, bilanganLorong) {
  const n = peserta.length
  if (n === 0) return []
  const bilanganHeat = Math.ceil(n / bilanganLorong)
  // Sapu dari kiri: agihkan merata
  const heats = Array.from({ length: bilanganHeat }, () => [])
  // Kaedah WA: isi heat secara bergilir (serpentine)
  let heatIdx = 0
  let arah = 1
  for (let i = 0; i < peserta.length; i++) {
    heats[heatIdx].push(peserta[i])
    heatIdx += arah
    if (heatIdx >= bilanganHeat) { heatIdx = bilanganHeat - 1; arah = -1 }
    if (heatIdx < 0)             { heatIdx = 0; arah = 1 }
  }
  return heats
}

/** Assign giliran untuk padang/mass_start */
function assignGiliran(peserta) {
  return peserta.map((p, idx) => ({ ...p, giliran: idx + 1 }))
}

function buatHeatId(aceraId, fasa, noHeat) {
  const fasaKod = fasa === 'final'          ? 'F'
                : fasa === 'saringan_qf'   ? 'QF'
                : fasa === 'separuh_akhir' ? 'SF'
                : fasa === 'saringan_sf'   ? 'S' : 'H'
  return `${aceraId}-${fasaKod}${noHeat}`
}

// ─── PDF Export ───────────────────────────────────────────────────────────────

function exportStartListPDF(acara, heatList, namaKejohanan, namaSekolahMap = {}, rekodDNK = {}, kategoriList = []) {
  const pdf   = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = pdf.internal.pageSize.getWidth()
  const now   = new Date().toLocaleString('ms-MY')

  // ── Bina baris rekod (3 peringkat) ───────────────────────────────────────────
  const PERINGKAT_LABEL = { D: 'Daerah', N: 'Negeri', K: 'Kebangsaan' }
  const rekodRows = ['D', 'N', 'K'].map(p => {
    const r = rekodDNK[p]
    if (!r) return [PERINGKAT_LABEL[p], '—', '—', '—', '—']
    return [
      PERINGKAT_LABEL[p],
      tahunRekod(r.tarikhRekod),
      formatPrestasiRekod(r.prestasi, r.unit),
      r.namaAtlet || '—',
      lokasiRekod(r),
    ]
  })

  heatList.forEach((heat, hIdx) => {
    if (hIdx > 0) pdf.addPage()

    // ── Header kejohanan + acara ───────────────────────────────────────────────
    pdf.setFontSize(12)
    pdf.setFont('helvetica', 'bold')
    pdf.text('START LIST', pageW / 2, 18, { align: 'center' })
    pdf.setFontSize(10)
    pdf.text(namaKejohanan, pageW / 2, 24, { align: 'center' })
    pdf.setFontSize(9)
    pdf.setFont('helvetica', 'normal')
    pdf.text(
      `${acara.namaAcara} — Kategori ${katLabel(acara.kategoriKod, kategoriList)} ${acara.jantina === 'L' ? 'Lelaki' : acara.jantina === 'P' ? 'Perempuan' : 'Campuran'}`,
      pageW / 2, 30, { align: 'center' }
    )
    pdf.text(
      `${FASA_LABEL[heat.fasa] || heat.fasa} ${heat.noHeat} | ID: ${heat.heatId}`,
      pageW / 2, 35, { align: 'center' }
    )

    // ── Jadual rekod ──────────────────────────────────────────────────────────
    autoTable(pdf, {
      startY: 40,
      head: [['Rekod', 'Tahun', 'Masa / Jarak', 'Nama', 'Catatan']],
      body: rekodRows,
      styles: { fontSize: 8, cellPadding: 1.5 },
      headStyles: { fillColor: [80, 80, 80], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      alternateRowStyles: { fillColor: [250, 250, 250] },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 26 },
        1: { halign: 'center', cellWidth: 16 },
        2: { halign: 'center', cellWidth: 24 },
        3: { cellWidth: 50 },
        4: { cellWidth: 'auto' },
      },
      margin: { left: 15, right: 15 },
      tableLineColor: [200, 200, 200],
      tableLineWidth: 0.2,
    })

    // ── Jadual atlet / heat ───────────────────────────────────────────────────
    const isPadang = ['padang_lompat', 'padang_balin'].includes(acara.jenisAcara)
    const isMass   = acara.jenisAcara === 'mass_start'
    const head     = isPadang || isMass
      ? [['Giliran', 'No. BIB', 'Nama Atlet', 'Sekolah', 'Kategori', 'Catatan']]
      : [['Lorong',  'No. BIB', 'Nama Atlet', 'Sekolah', 'Kategori', 'Catatan']]

    const rows = (heat.peserta || [])
      .sort((a, b) => (isPadang || isMass ? a.giliran - b.giliran : a.lorong - b.lorong))
      .map(p => [
        isPadang || isMass ? (p.giliran ?? '—') : (p.lorong ?? '—'),
        p.noBib,
        p.namaAtlet,
        namaSekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah,
        katLabel(p.kategoriKod, kategoriList) || '—',
        '',
      ])

    autoTable(pdf, {
      startY: pdf.lastAutoTable.finalY + 4,
      head,
      body: rows,
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [0, 51, 153], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 247, 255] },
      columnStyles: { 0: { halign: 'center', cellWidth: 18 }, 1: { cellWidth: 20 }, 5: { cellWidth: 30 } },
      margin: { left: 15, right: 15 },
    })

    // ── Footer ────────────────────────────────────────────────────────────────
    const finalY = pdf.lastAutoTable.finalY + 8
    pdf.setFontSize(8)
    pdf.setFont('helvetica', 'normal')
    pdf.text(`Dicetak: ${now}`, 15, finalY)
    pdf.text('Tandatangan Pegawai Teknikal: ________________', pageW - 15, finalY, { align: 'right' })

    pdf.setDrawColor(0, 51, 153)
    pdf.setLineWidth(0.5)
    pdf.line(15, finalY + 4, pageW - 15, finalY + 4)
  })

  pdf.save(`StartList_${acara.aceraId}_${Date.now()}.pdf`)
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const cfg = STATUS_HEAT[status] || STATUS_HEAT.belum_mula
  return <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${cfg.color}`}>{cfg.label}</span>
}

function FasaBadge({ fasa }) {
  const colors = {
    heat:          'bg-blue-100 text-blue-700',
    final:         'bg-purple-100 text-purple-700',
    saringan_qf:   'bg-blue-100 text-blue-700',
    saringan_sf:   'bg-cyan-100 text-cyan-700',
    separuh_akhir: 'bg-indigo-100 text-indigo-700',
    terus_final:   'bg-green-100 text-green-700',
  }
  return <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${colors[fasa]||'bg-gray-100 text-gray-500'}`}>{FASA_LABEL[fasa]||fasa}</span>
}

// Lorong dipilih dlm modal ≠ tetapan acara → amaran. Bila Jana, tetapan acara
// dikemas kini supaya skrin pencatat (baca acara.bilanganLorong) papar semua lorong.
function lorongBezaAcara(acara, bilanganLorong) {
  return !!acara.bilanganLorong && Number(bilanganLorong) > 0
    && Number(bilanganLorong) !== Number(acara.bilanganLorong)
}

function AmaranLorongBeza({ acara, bilanganLorong }) {
  if (!lorongBezaAcara(acara, bilanganLorong)) return null
  return (
    <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800">
      <p className="font-bold">⚠ Tetapan acara: {acara.bilanganLorong} lorong. Anda pilih: {bilanganLorong} lorong.</p>
      <p className="mt-0.5">Bila Jana, tetapan acara akan dikemas kini kepada {bilanganLorong} lorong supaya skrin pencatat papar semua lorong.</p>
    </div>
  )
}

// Acara SARINGAN tetapi peserta ≤ lorong → tawar Jadikan Terus Final (lalai ditanda).
// Rantaian anak (SF/Final) dibaca dari pelayan untuk papar apa akan dipadam.
function useRantaianTerusFinal(perlu, schoolId, kejohananId, acara) {
  const [rantaian, setRantaian] = useState(null)
  const [ralat, setRalat]       = useState('')
  const aceraKey = acara?.aceraId || acara?.id
  useEffect(() => {
    setRantaian(null); setRalat('')
    if (!perlu || !schoolId || !kejohananId) return
    let batal = false
    semakRantaianTerusFinal(schoolId, kejohananId, acara)
      .then(r => { if (!batal) setRantaian(r) })
      .catch(e => { if (!batal) setRalat(e.message) })
    return () => { batal = true }
  }, [perlu, schoolId, kejohananId, aceraKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return { rantaian, ralat }
}

function AmaranTerusFinal({ acara, bilUnit, bilanganLorong, unit = 'peserta', tanda, setTanda, rantaian, ralat }) {
  if (!tanda) {
    return (
      <div className="px-3 py-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-800 space-y-1.5">
        <label className="flex items-center gap-2 font-bold cursor-pointer">
          <input type="checkbox" checked={false} onChange={() => setTanda(true)} className="accent-red-600" />
          Jadikan Terus Final
        </label>
        <p>Acara kekal SARINGAN — <strong>pingat TIDAK akan masuk</strong> selagi acara ini Saringan.</p>
      </div>
    )
  }
  return (
    <div className="px-3 py-2.5 bg-amber-50 border border-amber-300 rounded-lg text-[11px] text-amber-900 space-y-1.5">
      <p className="font-bold">⚠ {unit === 'pasukan' ? 'Pasukan' : 'Peserta'} tak cukup untuk saringan</p>
      <p>Acara ini disetkan SARINGAN, tetapi hanya {bilUnit} {unit} (≤ {bilanganLorong} lorong). Semua terus ke Final.</p>
      <label className="flex items-center gap-2 font-bold cursor-pointer pt-0.5">
        <input type="checkbox" checked onChange={() => setTanda(false)} className="accent-amber-600" />
        Jadikan Terus Final
      </label>
      <ul className="pl-6 space-y-0.5 list-disc">
        <li>Acara #{noAnak(acara)} → Terus Final (pingat masuk)</li>
        {ralat && <li className="text-red-700">Gagal semak acara Final: {ralat}</li>}
        {!ralat && !rantaian && <li className="text-amber-700/70">Menyemak acara Final…</li>}
        {rantaian && rantaian.anak.length > 0 && (rantaian.semuaKosong
          ? <li>Acara {rantaian.anak.map(a => `#${noAnak(a)}`).join(', ')} (kosong) akan dipadam</li>
          : <li className="text-red-700">Acara {rantaian.anak.map(a => `#${noAnak(a)}`).join(', ')} TIDAK dipadam (ada data) — semak di Urus Acara</li>)}
      </ul>
      <p className="text-amber-800/80">Buang tanda jika masih ada atlet akan didaftar (kekal saringan — pingat TIDAK masuk).</p>
    </div>
  )
}

// ─── Modal: Tetapan Generate Heat ─────────────────────────────────────────────

function GenerateModal({ acara, peserta, onClose, onGenerated, onTerusFinal, sekolahMap = {}, schoolId = '', atletBibMap = {}, kejDefaultLorong = 8 }) {
  const isPadang  = ['padang_lompat','padang_balin'].includes(acara.jenisAcara)
  const isMass    = acara.jenisAcara === 'mass_start'
  const isRelay   = acara.jenisAcara === 'relay'
  const isLorong  = !isPadang && !isMass && !isRelay

  const [bilanganLorong, setBL]   = useState(acara.bilanganLorong || kejDefaultLorong)
  const [caraDraw, setCaraDraw]   = useState('random') // random | manual | seeding
  const [generating, setGen]      = useState(false)
  const [preview, setPreview]     = useState(null)
  const [tandaTF, setTandaTF]     = useState(true)

  const bilUnit  = isRelay ? groupRelayPasukan(peserta).length : peserta.length
  const perluTF  = perluTerusFinal(acara, bilUnit, bilanganLorong)
  const { rantaian: rantaianTF, ralat: ralatTF } = useRantaianTerusFinal(perluTF, schoolId, acara._kejohananId, acara)
  const tungguTF = perluTF && tandaTF && !rantaianTF

  // Relay: group by kodSekolah + pasukanRelay (A/B/C/D)
  function groupRelayPasukan(atletList) {
    const map = {}
    atletList.forEach(p => {
      const ks  = p.kodSekolah || 'UNKNOWN'
      const pas = p.pasukanRelay || 'A'
      const key = `${ks}_${pas}`
      if (!map[key]) map[key] = { kodSekolah: ks, pasukanRelay: pas, ahliPasukan: [] }
      map[key].ahliPasukan.push(p)
    })
    return Object.values(map)
  }

  function buatPreview() {
    if (isRelay) {
      // ── Relay: group by sekolah → agih pasukan ke heat ──────────────────────
      const pasukan = groupRelayPasukan(peserta)
      if (caraDraw === 'random') {
        for (let i = pasukan.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pasukan[i], pasukan[j]] = [pasukan[j], pasukan[i]]
        }
      }
      const jenis = detectJenisLorong(acara)
      const bilL  = Number(bilanganLorong)
      const fasa  = tentukanFasa(pasukan.length, bilL)
      let heats   = []
      if (fasa === 'terus_final') {
        heats = [{ fasa: 'final', noHeat: 1, peserta: assignLorongFinal(pasukan, jenis, LORONG_KUMPULAN, null, bilL) }]
      } else {
        const bahagi = bahagikanKeHeat(pasukan, bilL)
        heats = bahagi.map((hp, i) => ({ fasa: 'heat', noHeat: i + 1, peserta: assignLorongHeat(hp, jenis, bilL, LORONG_HEAT_REMOVE) }))
      }
      setPreview({ fasa, heats })
      return
    }

    // ── Larian / Mass / Padang ────────────────────────────────────────────────
    const p = [...peserta]
    if (caraDraw === 'random') {
      for (let i = p.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [p[i], p[j]] = [p[j], p[i]]
      }
    }
    const jenis = detectJenisLorong(acara)
    const bilL  = Number(bilanganLorong)
    const fasa  = isPadang || isMass ? 'terus_final' : tentukanFasa(p.length, bilL)

    let heats = []
    if (fasa === 'terus_final' || isPadang || isMass) {
      const pesertaAssigned = isPadang || isMass
        ? assignGiliran(p)
        : assignLorongFinal(p, jenis, LORONG_KUMPULAN, null, bilL)
      heats = [{ fasa: 'final', noHeat: 1, peserta: pesertaAssigned }]
    } else {
      const bahagiHeat = bahagikanKeHeatAdil(p, bilL)
      heats = bahagiHeat.map((hp, i) => ({ fasa: 'heat', noHeat: i + 1, peserta: assignLorongHeat(hp, jenis, bilL, LORONG_HEAT_REMOVE) }))
    }
    setPreview({ fasa, heats })
  }

  async function handleGenerate(kejohananId) {
    if (!preview || !schoolId) return
    setGen(true)
    const aceraKey = acara.aceraId || acara.id
    try {
      // Padam heat lama dulu (supaya heat lama tidak kekal bersama heat baru)
      const existSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat'), where('aceraId', '==', aceraKey)))
      if (!existSnap.empty) {
        const delBatch = writeBatch(db)
        existSnap.docs.forEach(d => delBatch.delete(d.ref))
        await delBatch.commit()
      }

      const batch = writeBatch(db)
      for (const h of preview.heats) {
        const heatId = buatHeatId(aceraKey, h.fasa, h.noHeat)
        const ref = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heatId)
        batch.set(ref, {
          heatId,
          aceraId: aceraKey,
          kejohananId,
          fasa: h.fasa,
          noHeat: h.noHeat,
          status: 'belum_mula',
          windSpeed: null,
          isWindLegal: null,
          peserta: h.peserta.map(p => isRelay ? ({
            // Relay: 1 rekod per pasukan (sekolah+pasukanRelay)
            kodSekolah:   p.kodSekolah,
            pasukanRelay: p.pasukanRelay || 'A',
            lorong:       p.lorong ?? null,
            ahliPasukan:  (p.ahliPasukan || []).map(a => ({
              noBib:      atletBibMap[idAtlet(a)] || a.noBib || '',
              namaAtlet:  a.namaAtlet  || '',
              kategoriKod: a.kategoriKod || '',
            })),
            keputusan:    null,
            status:       'belum',
            rankDalamHeat: null,
          }) : ({
            // Individu: larian / padang / mass_start
            noBib:       atletBibMap[idAtlet(p)] || p.noBib,
            namaAtlet:   p.namaAtlet,
            kodSekolah:  p.kodSekolah,
            namaSekolah: sekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah || '',
            kategoriKod: p.kategoriKod || '',
            lorong:      p.lorong      ?? null,
            giliran:     p.giliran     ?? null,
            keputusan:   null,
            status:      'belum',
            cubaan:      [],
            rankDalamHeat: null,
          })),
          finalisDipilih: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }, { merge: false })
      }
      const tf = perluTF && tandaTF && rantaianTF
        ? tambahTerusFinalKeBatch(batch, schoolId, kejohananId, acara, rantaianTF) : null
      await batch.commit()
      if (tf) onTerusFinal?.(aceraKey, tf)
      await kunciSelepasJana(schoolId, kejohananId, aliasAcara(acara), true)
      // Rekod masa heat dijana — untuk gate pendaftaran PP
      await updateDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'acara', aceraKey), {
        heatDijanaAt: serverTimestamp(),
        ...(!isPadang && !isMass && lorongBezaAcara(acara, bilanganLorong)
          ? { bilanganLorong: Number(bilanganLorong) } : {}),
      }).catch(() => {})
      onGenerated()
      onClose()
    } catch (e) {
      alert('Ralat: ' + e.message)
    } finally {
      setGen(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">Jana Start List</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {acara.namaAcara} — {isRelay
                ? `${groupRelayPasukan(peserta).length} pasukan (${peserta.length} atlet)`
                : `${peserta.length} peserta`}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
          {/* Tetapan */}
          {isLorong && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-gray-500 mb-1.5 uppercase tracking-wide">Bilangan Lorong</label>
                <input type="number" min={4} max={8} value={bilanganLorong}
                  onChange={e => { setBL(e.target.value); setPreview(null) }} className={inputCls} />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-gray-500 mb-1.5 uppercase tracking-wide">Kaedah Draw</label>
                <select value={caraDraw} onChange={e => { setCaraDraw(e.target.value); setPreview(null) }} className={inputCls}>
                  <option value="random">Random Draw (Loteri)</option>
                  <option value="seeding">Seeding (ikut urutan daftar)</option>
                </select>
              </div>
            </div>
          )}
          {isLorong && <AmaranLorongBeza acara={acara} bilanganLorong={bilanganLorong} />}

          {/* Info fasa */}
          {isLorong && (
            <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 text-xs text-blue-700">
              <p className="font-bold mb-1">Auto tentukan fasa:</p>
              <p>≤ {bilanganLorong} peserta → <strong>Terus Final</strong></p>
              <p>≤ {bilanganLorong * 3} peserta → <strong>Heat → Final</strong></p>
              <p>&gt; {bilanganLorong * 3} peserta → <strong>Saringan → Heat → Final</strong></p>
              <p className="mt-1 font-semibold text-blue-600">Peserta semasa: {peserta.length} → {
                tentukanFasa(peserta.length, Number(bilanganLorong)) === 'terus_final' ? 'Terus Final' :
                tentukanFasa(peserta.length, Number(bilanganLorong)) === 'heat_final' ? 'Heat → Final' : 'Saringan → Heat → Final'
              }</p>
            </div>
          )}
          {(isPadang || isMass) && (
            <div className="bg-green-50 border border-green-100 rounded-lg p-3 text-xs text-green-700">
              <p className="font-bold">{isPadang ? 'Padang' : 'Mass Start'}:</p>
              <p>Semua {peserta.length} peserta akan assign giliran 1–{peserta.length} secara {caraDraw === 'random' ? 'rawak' : 'ikut urutan daftar'}.</p>
            </div>
          )}
          {isRelay && (() => {
            const pasukan = groupRelayPasukan(peserta)
            const fasa = tentukanFasa(pasukan.length, Number(bilanganLorong))
            return (
              <div className="bg-purple-50 border border-purple-100 rounded-lg p-3 text-xs text-purple-700 space-y-1">
                <p className="font-bold">Relay — {pasukan.length} pasukan ({peserta.length} atlet)</p>
                <p>≤ {bilanganLorong} pasukan → <strong>Terus Final</strong></p>
                <p>≤ {bilanganLorong * 3} pasukan → <strong>Heat → Final</strong></p>
                <p className="font-semibold text-purple-600">{pasukan.length} pasukan → {
                  fasa === 'terus_final' ? 'Terus Final' :
                  fasa === 'heat_final'  ? 'Heat → Final' : 'Saringan → Heat → Final'
                }</p>
              </div>
            )
          })()}

          {perluTF && (
            <AmaranTerusFinal acara={acara} bilUnit={bilUnit} bilanganLorong={bilanganLorong}
              unit={isRelay ? 'pasukan' : 'peserta'} tanda={tandaTF} setTanda={setTandaTF}
              rantaian={rantaianTF} ralat={ralatTF} />
          )}

          {/* Preview */}
          {preview && (
            <div className="space-y-3">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Preview — {preview.heats.length} Heat</p>
              {preview.heats.map(h => (
                <div key={h.noHeat} className="border border-gray-100 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-[#003399] flex items-center justify-between">
                    <span className="text-[10px] font-bold text-white">
                      {FASA_LABEL[h.fasa] || h.fasa} {h.noHeat} — {h.peserta.length} {isRelay ? 'pasukan' : 'peserta'}
                    </span>
                    <span className="text-[9px] text-blue-200">{buatHeatId(acara.aceraId, h.fasa, h.noHeat)}</span>
                  </div>
                  <table className="w-full text-[10px]">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-2 py-1 text-center font-bold text-gray-400">{isPadang||isMass?'Gil':'Lorong'}</th>
                        {isRelay ? (
                          <>
                            <th className="px-2 py-1 text-left font-bold text-gray-400">Sekolah</th>
                            <th className="px-2 py-1 text-center font-bold text-gray-400">Ahli</th>
                          </>
                        ) : (
                          <>
                            {PAKAI_BIB && <th className="px-2 py-1 text-left font-bold text-gray-400">BIB</th>}
                            <th className="px-2 py-1 text-left font-bold text-gray-400">Nama</th>
                            <th className="px-2 py-1 text-left font-bold text-gray-400">Sekolah</th>
                            {acara?.isTerbuka && <th className="px-2 py-1 text-center font-bold text-orange-500">Kat</th>}
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {[...h.peserta].sort((a,b)=>a.lorong-b.lorong).map((p, idx) => (
                        isRelay ? (
                          <tr key={`${p.kodSekolah}_${p.pasukanRelay || 'A'}_${idx}`} className="border-t border-gray-50">
                            <td className="px-2 py-1 text-center font-black text-purple-700">{p.lorong}</td>
                            <td className="px-2 py-1 font-semibold text-gray-800">
                              {sekolahMap[p.kodSekolah] || p.kodSekolah}
                              {p.pasukanRelay && <span className="ml-1.5 text-[9px] font-black px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700">Pskmn {p.pasukanRelay}</span>}
                            </td>
                            <td className="px-2 py-1 text-center text-gray-500">{(p.ahliPasukan||[]).length} atlet</td>
                          </tr>
                        ) : (
                          <tr key={p.noBib || idx} className="border-t border-gray-50">
                            <td className="px-2 py-1 text-center font-black text-[#003399]">{isPadang||isMass?p.giliran:p.lorong}</td>
                            {PAKAI_BIB && <td className="px-2 py-1 font-mono text-gray-700">{p.noBib}</td>}
                            <td className="px-2 py-1 font-semibold text-gray-800">{p.namaAtlet}</td>
                            <td className="px-2 py-1 text-gray-500">{sekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah}</td>
                            {acara?.isTerbuka && <td className="px-2 py-1 text-center font-bold text-orange-600">{p.kategoriKod || '—'}</td>}
                          </tr>
                        )
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex justify-between items-center gap-2 shrink-0">
          <button onClick={buatPreview}
            className="px-4 py-2 text-xs font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 transition-colors">
            {preview ? 'Jana Semula' : 'Preview'}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
            <button
              onClick={() => {
                // Ambil kejohananId dari acara context — pass via prop
                handleGenerate(acara._kejohananId)
              }}
              disabled={!preview || generating || tungguTF}
              className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
              {generating ? 'Menyimpan…' : perluTF && tandaTF ? 'Simpan + Jadikan Terus Final' : 'Simpan Start List'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Edit Lorong/Giliran manual ────────────────────────────────────────

function EditLorongModal({ heat, acara, kejohananId, onClose, onSaved, sekolahMap = {}, schoolId = '' }) {
  const isPadang = ['padang_lompat','padang_balin'].includes(acara.jenisAcara)
  const isMass   = acara.jenisAcara === 'mass_start'
  const [peserta, setPeserta] = useState(
    [...(heat.peserta||[])].sort((a,b)=> isPadang||isMass ? a.giliran-b.giliran : a.lorong-b.lorong)
  )
  const [saving, setSaving] = useState(false)

  function update(idx, field, val) {
    setPeserta(p => p.map((x, i) => i === idx ? { ...x, [field]: Number(val) || 0 } : x))
  }

  async function handleSave() {
    setSaving(true)
    try {
      await setDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heat.heatId),
        { peserta, updatedAt: serverTimestamp() },
        { merge: true }
      )
      onSaved(); onClose()
    } catch (e) { alert(e.message); setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-gray-800">Edit {isPadang||isMass?'Giliran':'Lorong'}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>
        <div className="overflow-y-auto flex-1 px-5 py-3 space-y-2">
          {peserta.map((p, i) => (
            <div key={p.noBib} className="flex items-center gap-3 p-2.5 bg-gray-50 rounded-lg">
              <input
                type="number" min={1} max={isPadang||isMass?peserta.length:10}
                value={isPadang||isMass ? p.giliran : p.lorong}
                onChange={e => update(i, isPadang||isMass?'giliran':'lorong', e.target.value)}
                className="w-16 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-center font-black text-[#003399] focus:outline-none focus:ring-2 focus:ring-[#003399]/25"
              />
              <div>
                <p className="text-xs font-bold text-gray-800">{p.namaAtlet}</p>
                <p className="text-[9px] font-mono text-gray-400">{PAKAI_BIB ? `${p.noBib} — ` : ''}{sekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
          <button onClick={handleSave} disabled={saving}
            className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
            {saving?'Menyimpan…':'Simpan'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Helper: Jana heat untuk satu acara (boleh guna batch atau individual) ────

async function generateHeatsForAcara({ acara, pesertaAll, kejohananId, schoolId, caraDraw, skipJikaAda, namaSekolahMap = {}, atletBibMap = {}, defaultLorong = 8, terusFinal = false, acaraList = null }) {
  const aceraKey = acara.aceraId || acara.id
  // Tapis peserta untuk acara ini (alias-match + guard jantina)
  const peserta = tapisPesertaAcara(pesertaAll, acara)
  if (peserta.length === 0) return { status: 'skip', sebab: 'tiada peserta' }

  // Semak heat sedia ada
  if (skipJikaAda) {
    const existSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat'), where('aceraId', '==', aceraKey)))
    if (!existSnap.empty) return { status: 'skip', sebab: 'heat sedia ada' }
  } else {
    // Padam heat lama
    const existSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat'), where('aceraId', '==', aceraKey)))
    if (!existSnap.empty) {
      const delBatch = writeBatch(db)
      existSnap.docs.forEach(d => delBatch.delete(d.ref))
      await delBatch.commit()
    }
  }

  const isPadang = ['padang_lompat','padang_balin'].includes(acara.jenisAcara)
  const isMass   = acara.jenisAcara === 'mass_start'
  const isRelay  = acara.jenisAcara === 'relay'
  const bilLorong = acara.bilanganLorong
    || (console.warn(`StartList: acara ${acara.aceraId} tiada bilanganLorong — guna kej default ${defaultLorong}`), defaultLorong)

  // Saringan tetapi unit ≤ lorong → selaraskan acara dalam batch heat yang sama
  async function terusFinalJikaPerlu(batch, bilUnit) {
    if (!terusFinal || !perluTerusFinal(acara, bilUnit, bilLorong)) return null
    const r = await semakRantaianTerusFinal(schoolId, kejohananId, acara, acaraList)
    return { ...tambahTerusFinalKeBatch(batch, schoolId, kejohananId, acara, r), anak: r.anak.map(noAnak) }
  }

  // ── RELAY: group by kodSekolah + pasukanRelay ─────────────────────────────
  if (isRelay) {
    const pasukanMap = {}
    peserta.forEach(p => {
      const ks  = p.kodSekolah || 'UNKNOWN'
      const pas = p.pasukanRelay || 'A'
      const key = `${ks}_${pas}`
      if (!pasukanMap[key]) pasukanMap[key] = { kodSekolah: ks, pasukanRelay: pas, ahliPasukan: [] }
      pasukanMap[key].ahliPasukan.push(p)
    })
    let pasukanList = Object.values(pasukanMap)

    if (caraDraw === 'random') {
      for (let i = pasukanList.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pasukanList[i], pasukanList[j]] = [pasukanList[j], pasukanList[i]]
      }
    }

    const jenisLorong = detectJenisLorong(acara)
    const fasa = tentukanFasa(pasukanList.length, bilLorong)
    let heats = []
    if (fasa === 'terus_final') {
      heats = [{ fasa: 'final', noHeat: 1, peserta: assignLorongFinal(pasukanList, jenisLorong, LORONG_KUMPULAN, null, bilLorong) }]
    } else {
      const bahagi = bahagikanKeHeat(pasukanList, bilLorong)
      heats = bahagi.map((hp, i) => ({ fasa: 'heat', noHeat: i + 1, peserta: assignLorongHeat(hp, jenisLorong, bilLorong, LORONG_HEAT_REMOVE) }))
    }

    const batch = writeBatch(db)
    for (const h of heats) {
      const heatId = buatHeatId(aceraKey, h.fasa, h.noHeat)
      const ref = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heatId)
      batch.set(ref, {
        heatId, aceraId: aceraKey, kejohananId,
        fasa: h.fasa, noHeat: h.noHeat, status: 'belum_mula',
        windSpeed: null, isWindLegal: null,
        peserta: h.peserta.map(pp => ({
          kodSekolah:   pp.kodSekolah,
          pasukanRelay: pp.pasukanRelay || 'A',
          lorong:       pp.lorong ?? null,
          ahliPasukan:  (pp.ahliPasukan || []).map(a => ({
            noBib:       atletBibMap[idAtlet(a)] || a.noBib || '',
            namaAtlet:   a.namaAtlet   || '',
            kategoriKod: a.kategoriKod || '',
          })),
          keputusan:     null,
          status:        'belum',
          rankDalamHeat: null,
        })),
        finalisDipilih: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }, { merge: false })
    }
    const tf = await terusFinalJikaPerlu(batch, pasukanList.length)
    await batch.commit()
    return { status: 'ok', heatCount: heats.length, pesertaCount: pasukanList.length, terusFinal: tf }
  }

  // ── Non-relay: larian / padang / mass_start ────────────────────────────────
  // Shuffle jika random
  const p = [...peserta]
  if (caraDraw === 'random') {
    for (let i = p.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]]
    }
  }

  const fasa = isPadang || isMass ? 'terus_final' : tentukanFasa(p.length, bilLorong)
  let heats = []

  const jenisLorongNonRelay = detectJenisLorong(acara)
  if (fasa === 'terus_final' || isPadang || isMass) {
    const assigned = isPadang || isMass
      ? assignGiliran(p)
      : assignLorongFinal(p, jenisLorongNonRelay, LORONG_KUMPULAN, null, bilLorong)
    heats = [{ fasa: 'final', noHeat: 1, peserta: assigned }]
  } else {
    const bahagiHeat = bahagikanKeHeatAdil(p, bilLorong)
    heats = bahagiHeat.map((hp, i) => ({ fasa: 'heat', noHeat: i + 1, peserta: assignLorongHeat(hp, jenisLorongNonRelay, bilLorong, LORONG_HEAT_REMOVE) }))
  }

  const batch = writeBatch(db)
  for (const h of heats) {
    const heatId = buatHeatId(aceraKey, h.fasa, h.noHeat)
    const ref = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heatId)
    batch.set(ref, {
      heatId, aceraId: aceraKey, kejohananId,
      fasa: h.fasa, noHeat: h.noHeat, status: 'belum_mula',
      windSpeed: null, isWindLegal: null,
      peserta: h.peserta.map(pp => ({
        noBib: atletBibMap[idAtlet(pp)] || pp.noBib,
        namaAtlet: pp.namaAtlet, kodSekolah: pp.kodSekolah,
        namaSekolah: namaSekolahMap[pp.kodSekolah] || pp.namaSekolah || pp.kodSekolah,
        kategoriKod: pp.kategoriKod || '',
        lorong: pp.lorong ?? null, giliran: pp.giliran ?? null,
        keputusan: null, status: 'belum', cubaan: [], rankDalamHeat: null,
      })),
      finalisDipilih: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }, { merge: false })
  }
  const tf = await terusFinalJikaPerlu(batch, peserta.length)
  await batch.commit()
  return { status: 'ok', heatCount: heats.length, pesertaCount: peserta.length, terusFinal: tf }
}

// ─── Modal: Jana Semua Heat ───────────────────────────────────────────────────

function JanaSemuaModal({ kejohananId, acaraList, kategoriList = [], namaSekolahMap = {}, atletBibMap = {}, onClose, onDone, onTerusFinal, schoolId = '', defaultLorong = 8 }) {
  const [caraDraw,    setCaraDraw]    = useState('random')
  const [skipJikaAda, setSkip]       = useState(true)
  const [terusFinal,  setTerusFinal] = useState(true)
  const [running,     setRunning]    = useState(false)
  const [progress,    setProgress]   = useState(null) // { done, total, log[] }
  const [done,        setDone]       = useState(false)

  const acaraAktif = acaraList.filter(a => a.isAktif !== false)

  async function handleJana() {
    setRunning(true)
    const log = []
    const total = acaraAktif.length

    // Ambil semua pendaftaran sekali
    let pesertaAll = []
    try {
      const snap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran'))
      pesertaAll = snap.docs.map(d => d.data())
    } catch (e) {
      setProgress({ done: 0, total, log: [{ status:'error', msg:'Gagal muat pendaftaran: ' + e.message }] })
      setRunning(false)
      return
    }

    let berjaya = 0, dilangkau = 0, gagal = 0
    const idsDijana = []

    for (let i = 0; i < acaraAktif.length; i++) {
      const acara = acaraAktif[i]
      const label = `${acara.namaAcara} Kat${katLabel(acara.kategoriKod, kategoriList)} ${acara.jantina}`
      try {
        const result = await generateHeatsForAcara({ acara, pesertaAll, kejohananId, schoolId, caraDraw, skipJikaAda, namaSekolahMap, atletBibMap, defaultLorong, terusFinal, acaraList })
        if (result.status === 'ok') {
          berjaya++
          idsDijana.push(...aliasAcara(acara))
          log.push({ status:'ok', msg:`✓ ${label} — ${result.heatCount} heat, ${result.pesertaCount} peserta` })
          const tf = result.terusFinal
          if (tf) onTerusFinal?.(acara.aceraId || acara.id, tf)
          if (tf) log.push({ status:'skip', msg:`  ⚡ #${noAnak(acara)} Saringan → Terus Final` + (tf.anak.length
            ? (tf.padam ? ` · Final ${tf.anak.map(n => '#' + n).join(', ')} dipadam` : ` · Final ${tf.anak.map(n => '#' + n).join(', ')} TIDAK dipadam (ada data)`)
            : '') })
          // Rekod masa heat dijana — untuk gate pendaftaran PP
          updateDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'acara', acara.aceraId || acara.id), {
            heatDijanaAt: serverTimestamp()
          }).catch(() => {})
        } else {
          dilangkau++
          log.push({ status:'skip', msg:`⟳ ${label} — dilangkau (${result.sebab})` })
        }
      } catch (e) {
        gagal++
        log.push({ status:'error', msg:`✗ ${label} — ${e.message}` })
      }
      setProgress({ done: i + 1, total, log: [...log], berjaya, dilangkau, gagal })
    }

    // Kunci murid untuk SEMUA acara yang dijana — satu laluan (jimat bacaan)
    if (idsDijana.length) await kunciSelepasJana(schoolId, kejohananId, idsDijana, true)

    setRunning(false)
    setDone(true)
  }

  const pct = progress ? Math.round(progress.done / progress.total * 100) : 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">

        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">Jana Heat — Semua Acara</h2>
            <p className="text-xs text-gray-400 mt-0.5">{acaraAktif.length} acara aktif dalam kejohanan ini</p>
          </div>
          {!running && <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>}
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">

          {!running && !done && (
            <>
              {/* Tetapan */}
              <div className="space-y-3 p-4 bg-gray-50 rounded-xl border border-gray-100">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 mb-1.5 uppercase tracking-wide">Kaedah Draw</label>
                  <div className="flex gap-2">
                    {[
                      { v:'random',  l:'Random Draw', sub:'Loteri — adil & ikut MSSM' },
                      { v:'seeding', l:'Seeding',     sub:'Ikut urutan daftar masuk' },
                    ].map(o => (
                      <button key={o.v} onClick={() => setCaraDraw(o.v)}
                        className={`flex-1 px-3 py-2.5 rounded-xl border text-left transition-all ${caraDraw===o.v?'border-[#003399] bg-[#003399]/5':'border-gray-200 hover:border-gray-300'}`}>
                        <p className={`text-xs font-bold ${caraDraw===o.v?'text-[#003399]':'text-gray-700'}`}>{o.l}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{o.sub}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-gray-500 mb-1.5 uppercase tracking-wide">Jika Heat Sudah Wujud</label>
                  <div className="flex gap-2">
                    {[
                      { v:true,  l:'Langkau',      sub:'Acara yang dah ada heat tidak disentuh', color:'text-green-700' },
                      { v:false, l:'Jana Semula',   sub:'Padam heat lama, jana baru',             color:'text-red-700'   },
                    ].map(o => (
                      <button key={String(o.v)} onClick={() => setSkip(o.v)}
                        className={`flex-1 px-3 py-2.5 rounded-xl border text-left transition-all ${skipJikaAda===o.v?'border-[#003399] bg-[#003399]/5':'border-gray-200 hover:border-gray-300'}`}>
                        <p className={`text-xs font-bold ${skipJikaAda===o.v?'text-[#003399]':'text-gray-700'}`}>{o.l}</p>
                        <p className={`text-[10px] mt-0.5 ${skipJikaAda===o.v?o.color:'text-gray-400'}`}>{o.sub}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <label className={`flex items-start gap-2 px-3 py-2.5 rounded-xl border cursor-pointer ${terusFinal ? 'border-amber-300 bg-amber-50' : 'border-red-200 bg-red-50'}`}>
                  <input type="checkbox" checked={terusFinal} onChange={e => setTerusFinal(e.target.checked)} className="mt-0.5 accent-amber-600" />
                  <span>
                    <span className="block text-xs font-bold text-gray-800">Jadikan Terus Final bila peserta tak cukup</span>
                    <span className={`block text-[10px] mt-0.5 ${terusFinal ? 'text-amber-800' : 'text-red-700'}`}>
                      {terusFinal
                        ? 'Acara SARINGAN yang peserta ≤ lorong → Terus Final (pingat masuk). Acara Final anak yang kosong dipadam.'
                        : 'Acara SARINGAN kekal saringan walau peserta ≤ lorong — pingat TIDAK masuk.'}
                    </span>
                  </span>
                </label>
              </div>

              {/* Senarai acara preview */}
              <div>
                <p className="text-[10px] font-bold text-gray-500 uppercase mb-2">Acara yang akan diproses ({acaraAktif.length})</p>
                <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                  {acaraAktif.map(a => (
                    <div key={a.aceraId} className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 rounded-lg">
                      <span className="text-[9px] font-bold text-[#003399] w-8">{katLabel(a.kategoriKod, kategoriList)}</span>
                      <span className={`text-[9px] font-black w-4 ${a.jantina==='L'?'text-blue-600':'text-pink-600'}`}>{a.jantina}</span>
                      <span className="text-[10px] text-gray-700 flex-1">{a.namaAcara}</span>
                      <span className="text-[9px] text-gray-400">{a.bilanganLorong || '—'} lorong</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Progress */}
          {(running || done) && progress && (
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs font-bold text-gray-700 mb-1.5">
                  <span>{done ? 'Selesai!' : `Memproses… ${progress.done}/${progress.total}`}</span>
                  <span>{pct}%</span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2.5">
                  <div className="bg-[#003399] h-2.5 rounded-full transition-all duration-300"
                    style={{ width: `${pct}%` }} />
                </div>
              </div>

              {/* Ringkasan */}
              {progress.berjaya !== undefined && (
                <div className="flex gap-2">
                  <div className="flex-1 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-center">
                    <p className="text-lg font-black text-green-700">{progress.berjaya}</p>
                    <p className="text-[9px] text-green-600 font-semibold">Berjaya</p>
                  </div>
                  <div className="flex-1 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-center">
                    <p className="text-lg font-black text-amber-700">{progress.dilangkau}</p>
                    <p className="text-[9px] text-amber-600 font-semibold">Dilangkau</p>
                  </div>
                  <div className="flex-1 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-center">
                    <p className="text-lg font-black text-red-700">{progress.gagal}</p>
                    <p className="text-[9px] text-red-600 font-semibold">Gagal</p>
                  </div>
                </div>
              )}

              {/* Log terminal */}
              <div className="bg-gray-900 rounded-xl p-3 max-h-48 overflow-y-auto font-mono text-[10px] space-y-0.5">
                {progress.log.map((l, i) => (
                  <p key={i} className={
                    l.status === 'ok'    ? 'text-green-400' :
                    l.status === 'skip'  ? 'text-amber-400' :
                    'text-red-400'
                  }>{l.msg}</p>
                ))}
                {running && <p className="text-gray-400 animate-pulse">▋</p>}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2 shrink-0">
          {!running && !done && (
            <>
              <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
              <button onClick={handleJana}
                className="flex items-center gap-2 px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288]">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Jana {acaraAktif.length} Acara Sekarang
              </button>
            </>
          )}
          {done && (
            <button onClick={() => { onDone(); onClose() }}
              className="px-5 py-2 text-xs font-bold bg-green-600 text-white rounded-lg hover:bg-green-700">
              Selesai — Tutup
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Jana Final dari Heat ─────────────────────────────────────────────

function JanaFinalModal({ acara, heatList, kejohananId, onClose, onGenerated, sekolahMap = {}, acaraList = [], schoolId = '', atletBibMap = {}, kejDefaultLorong = 8 }) {
  const isPadang = ['padang_lompat', 'padang_balin'].includes(acara.jenisAcara)
  const isMass   = acara.jenisAcara === 'mass_start'
  const isRelay  = acara.jenisAcara === 'relay'

  const heatPhaseHeats = heatList.filter(h => h.fasa === 'heat' || h.fasa === 'saringan_qf' || h.fasa === 'saringan_sf' || h.fasa === 'separuh_akhir')
  const fasaJana = acara.peringkat === 'saringan_qf' ? 'sukuKeSeparuh' : 'toFinal'
  const bilLorongAcara = Number(acara.bilanganLorong) || kejDefaultLorong

  const [finalis,        setFinalis]        = useState([])
  const [finalSetup,     setFinalSetup]     = useState(null)
  const [loadingSetup,   setLoadingSetup]   = useState(true)
  const [saving,         setSaving]         = useState(false)
  const [msg,            setMsg]            = useState('')
  const [lorongKumpulan, setLorongKumpulan] = useState(WA_LORONG_KUMPULAN_DEFAULT)
  const [bilHeatSF,      setBilHeatSF]      = useState(2)  // untuk suku_akhir → SF sahaja

  // Load tetapan/finalSetup (per-kejohanan) + wa_config (global) serentak
  useEffect(() => {
    Promise.all([
      kejohananId && schoolId
        ? getDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'tetapan', 'finalSetup'))
        : Promise.resolve({ exists: () => false }),
      schoolId ? getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'waConfig')) : Promise.resolve({ exists: () => false }),
    ])
      .then(([fsSnap, waSnap]) => {
        const fs = fsSnap.exists() ? fsSnap.data() : null
        setFinalSetup(fs)
        // Bil heat SF: pilihan per acara (Tetapan Final) > waConfig > 2
        const sfAcara = Number(fs?.bilHeatSFByAcara?.[String(acara.noAcara || acara.aceraId || acara.id)]) || 0
        const sfEff = sfAcara || (waSnap.exists() && Number(waSnap.data().bilHeatSukuAkhir)) || 2
        setFinalis(selectFinalists(heatPhaseHeats, acara, denganBilHeatSF(fs, acara, sfEff), fasaJana))
        if (waSnap.exists()) {
          const waData = waSnap.data()
          if (waData.lorongKumpulan) {
            const raw = waData.lorongKumpulan
            const parsed = {}
            Object.entries(raw).forEach(([jenis, grps]) => {
              parsed[jenis] = grps.map(s =>
                String(s).split(',').map(v => parseInt(v.trim())).filter(v => !isNaN(v))
              )
            })
            setLorongKumpulan({ ...WA_LORONG_KUMPULAN_DEFAULT, ...parsed })
          }
        }
        setBilHeatSF(sfEff)
      })
      .catch(() => {
        setFinalis(selectFinalists(heatPhaseHeats, acara, null, fasaJana))
      })
      .finally(() => setLoadingSetup(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Ambil gate semasa untuk paparan info
  const { bestHeat, bestTime } = finalSetup
    ? getFinalistSetup(acara, denganBilHeatSF(finalSetup, acara, bilHeatSF), fasaJana, bilHeatSaringan(heatPhaseHeats))
    : { bestHeat: 1, bestTime: 3 }

  function fmtPrestasi(val) {
    if (val == null) return '—'
    const n = Number(val)
    if (isPadang) return n.toFixed(2) + 'm'
    if (n < 60) return n.toFixed(2) + 's'
    const m = Math.floor(n / 60)
    return `${m}:${(n - m * 60).toFixed(2).padStart(5, '0')}`
  }

  // Helper: bina satu peserta entry untuk heat doc
  function buatEntryPeserta(p) {
    return isRelay ? ({
      kodSekolah:    p.kodSekolah,
      pasukanRelay:  p.pasukanRelay || 'A',
      ahliPasukan:   (p.ahliPasukan || []).map(a => ({
        noBib:       atletBibMap[idAtlet(a)] || a.noBib || '',
        namaAtlet:   a.namaAtlet   || '',
        kategoriKod: a.kategoriKod || '',
      })),
      lorong:        p.lorong      ?? null,
      keputusan:     null,
      status:        'belum',
      rankDalamHeat: null,
      _dariHeat:     p.heatId      || null,
    }) : ({
      noBib:         p.noBib || '',
      namaAtlet:     p.namaAtlet,
      kodSekolah:    p.kodSekolah,
      namaSekolah:   sekolahMap[p.kodSekolah]?.namaSekolah || sekolahMap[p.kodSekolah] || p.namaSekolah || '',
      kategoriKod:   p.kategoriKod || '',
      lorong:        p.lorong      ?? null,
      giliran:       p.giliran     ?? null,
      keputusan:     null,
      status:        'belum',
      cubaan:        [],
      rankDalamHeat: null,
      _dariHeat:     p.heatId      || null,
    })
  }

  async function handleSimpan() {
    if (finalis.length === 0) return
    setSaving(true)
    setMsg('')
    try {
      const saringanKey = acara.aceraId || acara.id
      const saringanNo  = String(acara.noAcara || saringanKey)
      const finalAcaraLinked = acaraList.find(a =>
        String(a.parentAcaraId) === saringanNo ||
        String(a.parentAcaraId) === String(saringanKey)
      )
      const targetAcara = finalAcaraLinked || acara
      const targetKey   = targetAcara.aceraId || targetAcara.id
      const fasaHeat    = fasaJana === 'sukuKeSeparuh' ? 'separuh_akhir' : 'final'
      const jenisLorong = detectJenisLorong(acara)

      if (fasaJana === 'sukuKeSeparuh') {
        // ── Serpentine seeding: bahagi finalis kepada N heat SF ──────────────
        // Finalis disusun ikut rank (terpantas dulu) sebelum serpentine
        const finalisByRank = [...finalis].sort((a, b) => bandingFinalis(a, b))
        const heatGroups    = serpentineSeed(finalisByRank, bilHeatSF)

        const batch = writeBatch(db)
        heatGroups.forEach((kumpulan, idx) => {
          const noHeat = idx + 1
          const heatId = buatHeatId(targetKey, fasaHeat, noHeat)
          const ref    = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heatId)
          // Assign lorong dalam setiap heat (WA — terpantas dapat lorong tengah)
          const assigned = assignLorongFinal(
            [...kumpulan].sort((a, b) => bandingFinalis(a, b)),
            jenisLorong,
            lorongKumpulan,
            null,
            bilLorongAcara
          )
          batch.set(ref, {
            heatId,
            aceraId:        targetKey,
            kejohananId,
            fasa:           fasaHeat,
            noHeat,
            status:         'belum_mula',
            windSpeed:      null,
            isWindLegal:    null,
            peserta:        assigned.map(buatEntryPeserta),
            finalisDipilih: kumpulan.map(p => isRelay ? p.kodSekolah : p.noBib),
            dariSaringan:   saringanKey,
            createdAt:      serverTimestamp(),
            updatedAt:      serverTimestamp(),
          })
        })
        await batch.commit()

      } else {
        // ── Satu heat final (saringan → akhir / separuh_akhir → akhir) ──────
        const heatId = buatHeatId(targetKey, fasaHeat, 1)
        const ref    = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heatId)

        const finalisUntukAssign = (!isPadang && !isMass)
          ? [...finalis].sort((a, b) => bandingFinalis(a, b))
          : finalis
        const pesertaAssigned = isPadang || isMass
          ? assignGiliran(finalis)
          : assignLorongFinal(finalisUntukAssign, jenisLorong, lorongKumpulan, null, bilLorongAcara)

        await setDoc(ref, {
          heatId,
          aceraId:        targetKey,
          kejohananId,
          fasa:           fasaHeat,
          noHeat:         1,
          status:         'belum_mula',
          windSpeed:      null,
          isWindLegal:    null,
          peserta:        pesertaAssigned.map(buatEntryPeserta),
          finalisDipilih: finalis.map(p => isRelay ? p.kodSekolah : p.noBib),
          dariSaringan:   saringanKey,
          createdAt:      serverTimestamp(),
          updatedAt:      serverTimestamp(),
        })
      }

      // Mark saringan — finalDijanaKe supaya butang Jana SF/Final hilang
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'acara', saringanKey),
        { finalDijanaKe: String(targetAcara.noAcara || targetKey) }
      ).catch(() => {})

      // Auto-register finalis ke pendaftaran acara SF/final (individu sahaja)
      if (!isRelay && finalAcaraLinked) {
        const finalAcaraId = finalAcaraLinked.aceraId || finalAcaraLinked.id
        const batch = writeBatch(db)
        for (const p of finalis) {
          if (!p.noKP) continue
          const pendRef  = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', p.noKP)
          const pendSnap = await getDoc(pendRef)
          if (pendSnap.exists()) {
            const ids = pendSnap.data().acaraIds || []
            if (!ids.includes(finalAcaraId)) {
              batch.update(pendRef, {
                acaraIds: [...ids, finalAcaraId],
                acaraKunci: [...new Set([...(pendSnap.data().acaraKunci || []), finalAcaraId])],
                updatedAt: serverTimestamp(),
              })
            }
          }
        }
        await batch.commit()
      }

      onGenerated()
      onClose()
    } catch (e) {
      setMsg('Ralat: ' + e.message)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">

        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">
              {fasaJana === 'sukuKeSeparuh' ? 'Jana Separuh Akhir' : 'Jana Heat Final'}
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">{acara.namaAcara}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">

          {/* Gate info — dari tetapan/finalSetup */}
          <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs text-blue-700 space-y-1">
            {loadingSetup ? (
              <p>Memuatkan tetapan gate…</p>
            ) : (
              <>
                <p className="font-bold">
                  Gate: {getJenisTab(acara).toUpperCase()} · Kategori {acara.kategoriKod}
                  {fasaJana === 'sukuKeSeparuh'
                    ? (finalSetup?.sukuKeSeparuhByAcara?.[String(acara.noAcara)] ? ' · Override acara aktif' : '')
                    : (finalSetup?.overrideByAcara?.[String(acara.noAcara)] ? ' · Override acara aktif' : '')}
                </p>
                <p>
                  Top <strong>{bestHeat}</strong> dari setiap {heatPhaseHeats.length} heat
                  {bestTime > 0 ? ` + <strong>${bestTime}</strong> wildcard best time` : ''}
                </p>
                <p className="text-blue-500 text-[10px]">
                  Tetapan diambil dari Acara &amp; Jadual → Tetapan Final
                </p>
              </>
            )}
          </div>

          {/* Senarai finalis */}
          <div>
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">
              {finalis.length} {isRelay ? 'Pasukan' : 'Atlet'} Layak ke {fasaJana === 'sukuKeSeparuh' ? 'Separuh Akhir' : 'Final'}
            </p>

            {!loadingSetup && finalis.length === 0 ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-center">
                <p className="text-sm font-semibold text-red-700">Tiada finalis layak.</p>
                <p className="text-xs text-red-500 mt-1">
                  Pastikan keputusan heat sudah diinput dan status RASMI.
                </p>
              </div>
            ) : (
              <div className="border border-gray-100 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#003399] text-white text-[10px]">
                      <th className="px-3 py-2 text-center w-8">#</th>
                      {isRelay ? (
                        <th className="px-3 py-2 text-left">Sekolah (Pasukan)</th>
                      ) : (
                        <>
                          {PAKAI_BIB && <th className="px-3 py-2 text-left">BIB</th>}
                          <th className="px-3 py-2 text-left">Nama</th>
                          <th className="px-3 py-2 text-left">Sekolah</th>
                        </>
                      )}
                      <th className="px-3 py-2 text-right">Prestasi</th>
                      <th className="px-3 py-2 text-center">Heat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {finalis.map((p, i) => (
                      <tr key={isRelay ? p.kodSekolah : p.noBib}
                        className="border-t border-gray-50">
                        <td className="px-3 py-2.5 text-center font-bold text-gray-500">{i + 1}</td>
                        {isRelay ? (
                          <td className="px-3 py-2.5 font-semibold text-gray-800">
                            {sekolahMap[p.kodSekolah] || p.kodSekolah}
                          </td>
                        ) : (
                          <>
                            {PAKAI_BIB && <td className="px-3 py-2.5 font-mono font-bold text-[#003399]">{p.noBib}</td>}
                            <td className="px-3 py-2.5 font-semibold text-gray-800">{p.namaAtlet}</td>
                            <td className="px-3 py-2.5 text-gray-500 text-[11px]">
                              {sekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-gray-700">
                          {p.keputusan == null && p.kedudukan ? `Kddk ${p.kedudukan}` : fmtPrestasi(p.keputusan)}
                        </td>
                        <td className="px-3 py-2.5 text-center text-gray-400 text-[10px]">
                          H{p.noHeat}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Kapasiti peringkat seterusnya: Final = lorong; QF→SF = bil heat SF × lorong */}
          {!isPadang && !isMass && (() => {
            const kapasiti = fasaJana === 'sukuKeSeparuh' ? bilHeatSF * bilLorongAcara : bilLorongAcara
            if (finalis.length <= kapasiti) return null
            const lebih = finalis.length - kapasiti
            return (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                <p className="font-bold">
                  ⚠️ {finalis.length} finalis layak, tapi {fasaJana === 'sukuKeSeparuh' ? 'Separuh Akhir' : 'Final'} hanya {kapasiti} lorong
                  {fasaJana === 'sukuKeSeparuh' ? ` (${bilHeatSF} heat × ${bilLorongAcara})` : ''}.
                </p>
                <p className="mt-0.5">
                  {lebih} {isRelay ? 'pasukan' : 'atlet'} tiada lorong. Kurangkan Best Heat di Tetapan Final, atau tambah lorong.
                </p>
              </div>
            )
          })()}
          {infoWildcardTanpaMasa(heatPhaseHeats, acara, finalSetup, fasaJana) && (
            <p className="text-[11px] text-gray-500 italic">
              Wildcard (Best Time) dilangkau untuk atlet tanpa masa — atlet Kddk sahaja layak melalui Best Heat sahaja.
            </p>
          )}

          {msg && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{msg}</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-gray-100 flex justify-between items-center gap-2 shrink-0">
          <p className="text-[10px] text-gray-400">
            {isPadang || isMass ? 'Giliran' : 'Lorong'} akan diagihkan semula (WA standard)
          </p>
          <div className="flex gap-2">
            <button onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">
              Batal
            </button>
            <button
              onClick={handleSimpan}
              disabled={saving || loadingSetup || finalis.length === 0}
              className="px-5 py-2 text-xs font-bold bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50 transition-colors">
              {saving ? 'Menyimpan…' : `✓ ${fasaJana === 'sukuKeSeparuh' ? 'Cipta Separuh Akhir' : 'Cipta Final'} (${finalis.length} ${isRelay ? 'pasukan' : 'peserta'})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Jana Heat Individu (dari Status Panel) ───────────────────────────

function QuickJanaModal({ acara, kejohananId, onClose, onDone, onTerusFinal, schoolId = '', atletBibMap = {}, namaSekolahMap = {}, kejDefaultLorong = 8, kategoriList = [] }) {
  const isPadang = ['padang_lompat','padang_balin'].includes(acara.jenisAcara)
  const isMass   = acara.jenisAcara === 'mass_start'

  const [peserta,       setPeserta]  = useState([])
  const [loadingP,      setLoadingP] = useState(true)
  const [bilanganLorong,setBL]       = useState(acara.bilanganLorong || kejDefaultLorong)
  const [caraDraw,      setCaraDraw] = useState('random')
  const [preview,       setPreview]  = useState(null)
  const [saving,        setSaving]   = useState(false)
  const [tandaTF,       setTandaTF]  = useState(true)

  // Relay di modal ini dikira ikut atlet, bukan pasukan — amaran hanya untuk individu
  const perluTF  = !loadingP && acara.jenisAcara !== 'relay' && perluTerusFinal(acara, peserta.length, bilanganLorong)
  const { rantaian: rantaianTF, ralat: ralatTF } = useRantaianTerusFinal(perluTF, schoolId, kejohananId, acara)
  const tungguTF = perluTF && tandaTF && !rantaianTF

  useEffect(() => {
    if (!schoolId) return
    getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran'))
      .then(snap => {
        const all = snap.docs.map(d => d.data())
        setPeserta(tapisPesertaAcara(all, acara))
      })
      .catch(() => {})
      .finally(() => setLoadingP(false))
  }, [acara.aceraId, kejohananId, schoolId])

  function buatPreview() {
    const p = [...peserta]
    if (caraDraw === 'random') {
      for (let i = p.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [p[i], p[j]] = [p[j], p[i]]
      }
    }
    const jenis2 = detectJenisLorong(acara)
    const bilL2  = Number(bilanganLorong)
    const fasa   = isPadang || isMass ? 'terus_final' : tentukanFasa(p.length, bilL2)
    let heats = []
    if (fasa === 'terus_final' || isPadang || isMass) {
      const assigned = isPadang || isMass
        ? assignGiliran(p)
        : assignLorongFinal(p, jenis2, LORONG_KUMPULAN, null, bilL2)
      heats = [{ fasa: 'final', noHeat: 1, peserta: assigned }]
    } else {
      heats = bahagikanKeHeatAdil(p, bilL2)
        .map((hp, i) => ({ fasa: 'heat', noHeat: i + 1, peserta: assignLorongHeat(hp, jenis2, bilL2, LORONG_HEAT_REMOVE) }))
    }
    setPreview({ fasa, heats })
  }

  async function handleSimpan() {
    if (!preview || !schoolId) return
    setSaving(true)
    const aceraKey = acara.aceraId || acara.id
    try {
      // Padam heat lama untuk acara ini sahaja
      const existSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat'), where('aceraId', '==', aceraKey)))
      if (!existSnap.empty) {
        const delBatch = writeBatch(db)
        existSnap.docs.forEach(d => delBatch.delete(d.ref))
        await delBatch.commit()
      }
      // Tulis heat baru
      const batch = writeBatch(db)
      for (const h of preview.heats) {
        const heatId = buatHeatId(aceraKey, h.fasa, h.noHeat)
        const ref = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'heat', heatId)
        batch.set(ref, {
          heatId, aceraId: aceraKey, kejohananId,
          fasa: h.fasa, noHeat: h.noHeat, status: 'belum_mula',
          windSpeed: null, isWindLegal: null,
          peserta: h.peserta.map(p => ({
            noBib: atletBibMap[idAtlet(p)] || p.noBib,
            namaAtlet: p.namaAtlet, kodSekolah: p.kodSekolah,
            namaSekolah: namaSekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah || '',
            kategoriKod: p.kategoriKod || '',
            lorong: p.lorong ?? null, giliran: p.giliran ?? null,
            keputusan: null, status: 'belum', cubaan: [], rankDalamHeat: null,
          })),
          finalisDipilih: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        }, { merge: false })
      }
      const tf = perluTF && tandaTF && rantaianTF
        ? tambahTerusFinalKeBatch(batch, schoolId, kejohananId, acara, rantaianTF) : null
      await batch.commit()
      if (tf) onTerusFinal?.(aceraKey, tf)
      await kunciSelepasJana(schoolId, kejohananId, aliasAcara(acara), true)
      if (!isPadang && !isMass && lorongBezaAcara(acara, bilanganLorong)) {
        await updateDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'acara', aceraKey), {
          bilanganLorong: Number(bilanganLorong),
        }).catch(() => {})
      }
      onDone()
      onClose()
    } catch (e) {
      alert('Ralat: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  const fasaLabel = !loadingP && peserta.length > 0 && !isPadang && !isMass
    ? (tentukanFasa(peserta.length, Number(bilanganLorong)) === 'terus_final' ? 'Terus Final'
      : tentukanFasa(peserta.length, Number(bilanganLorong)) === 'heat_final' ? 'Heat → Final'
      : 'Saringan → Heat → Final')
    : null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[88vh] flex flex-col">

        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">Jana Heat — {acara.namaAcara}</h2>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] font-bold px-2 py-0.5 bg-[#003399]/10 text-[#003399] rounded-full">Kat {katLabel(acara.kategoriKod, kategoriList)}</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${acara.jantina==='L'?'bg-blue-100 text-blue-700':'bg-pink-100 text-pink-700'}`}>
                {acara.jantina === 'L' ? 'Lelaki' : 'Perempuan'}
              </span>
              {fasaLabel && (
                <span className="text-[10px] text-gray-400">→ {fasaLabel}</span>
              )}
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none ml-4">×</button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-3">
          {loadingP ? (
            <p className="text-xs text-gray-400 text-center py-8">Memuatkan peserta…</p>
          ) : peserta.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-center">
              <p className="text-sm font-semibold text-amber-800">Tiada peserta berdaftar</p>
              <p className="text-xs text-amber-600 mt-1">Daftar atlet dahulu dalam Pendaftaran Atlet.</p>
            </div>
          ) : (
            <>
              {/* Info peserta */}
              <div className="bg-blue-50 border border-blue-100 rounded-lg px-4 py-3">
                <p className="text-xs font-bold text-blue-800">{peserta.length} peserta berdaftar</p>
                {fasaLabel && <p className="text-[10px] text-blue-500 mt-0.5">Fasa: {fasaLabel}</p>}
              </div>

              {/* Tetapan — hanya untuk lorong */}
              {!isPadang && !isMass && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">Bilangan Lorong</label>
                    <input type="number" min={4} max={8} value={bilanganLorong}
                      onChange={e => { setBL(e.target.value); setPreview(null) }} className={inputCls} />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">Kaedah Draw</label>
                    <select value={caraDraw} onChange={e => { setCaraDraw(e.target.value); setPreview(null) }} className={inputCls}>
                      <option value="random">Random (Loteri)</option>
                      <option value="seeding">Seeding (urutan daftar)</option>
                    </select>
                  </div>
                </div>
              )}
              {!isPadang && !isMass && <AmaranLorongBeza acara={acara} bilanganLorong={bilanganLorong} />}
              {perluTF && (
                <AmaranTerusFinal acara={acara} bilUnit={peserta.length} bilanganLorong={bilanganLorong}
                  tanda={tandaTF} setTanda={setTandaTF} rantaian={rantaianTF} ralat={ralatTF} />
              )}

              {/* Preview heats */}
              {preview && (
                <div className="space-y-2">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">{preview.heats.length} Heat dijana</p>
                  {preview.heats.map(h => (
                    <div key={h.noHeat} className="border border-gray-100 rounded-xl overflow-hidden">
                      <div className="px-3 py-2 bg-[#003399] flex items-center justify-between">
                        <span className="text-[10px] font-bold text-white">
                          {FASA_LABEL[h.fasa] || h.fasa} {h.noHeat} — {h.peserta.length} peserta
                        </span>
                        <span className="text-[9px] text-blue-200">{buatHeatId(acara.aceraId, h.fasa, h.noHeat)}</span>
                      </div>
                      <table className="w-full text-[10px]">
                        <tbody>
                          {(isPadang || isMass
                            ? [...h.peserta].sort((a, b) => a.giliran - b.giliran)
                            : [...h.peserta].sort((a, b) => a.lorong - b.lorong)
                          ).map(p => (
                            <tr key={p.noBib} className="border-t border-gray-50">
                              <td className="px-3 py-1 text-center font-black text-[#003399] w-8">
                                {isPadang || isMass ? p.giliran : p.lorong}
                              </td>
                              {PAKAI_BIB && <td className="px-2 py-1 font-mono text-gray-400">{p.noBib}</td>}
                              <td className="px-2 py-1 font-semibold text-gray-800">{p.namaAtlet}</td>
                              <td className="px-2 py-1 text-gray-400">{p.kodSekolah}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!loadingP && peserta.length > 0 && (
          <div className="px-5 py-3 border-t border-gray-100 flex justify-between items-center gap-2 shrink-0">
            <button onClick={buatPreview}
              className="px-4 py-2 text-xs font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 transition-colors">
              {preview ? 'Jana Semula' : 'Preview'}
            </button>
            <div className="flex gap-2">
              <button onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">
                Batal
              </button>
              <button onClick={handleSimpan} disabled={!preview || saving || tungguTF}
                className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50 transition-colors">
                {saving ? 'Menyimpan…' : perluTF && tandaTF ? 'Simpan + Jadikan Terus Final' : 'Simpan Start List'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Halaman Utama ────────────────────────────────────────────────────────────

export default function StartList() {
  const { userRole } = useAuth()
  const { schoolId } = useSchoolId()
  // Hanya superadmin + admin boleh jana/edit heat
  const canEdit = ['superadmin', 'admin'].includes(userRole)

  const [selectedKej, setSelectedKej]    = useState('')
  const [namaKej, setNamaKej]            = useState('')
  const [kejDefaultLorong, setKejDefaultLorong] = useState(8)
  const [kunciMuridSedia, setKunciMuridSedia] = useState(true)   // kej.kunciMuridV1 — backfill sekali
  const [kejPakaiBib, setKejPakaiBib] = useState(true)   // kej.pakaiBib === false → buang lajur BIB PDF
  PAKAI_BIB = kejPakaiBib
  const [kejPeringkat, setKejPeringkat]  = useState('')
  const [acaraList, setAcaraList]        = useState([])
  // Status muat kejohanan + acara: 'memuat' | 'siap' | 'ralat' — tanpa ini rangkaian
  // perlahan nampak seperti "Tiada acara." (pencatat sangka acara hilang)
  const [muatAcara, setMuatAcara]        = useState('memuat')
  const [muatTick, setMuatTick]          = useState(0)   // butang Cuba Lagi
  const [selectedAcara, setSelectedAcara]= useState(null)
  const [pesertaList, setPesertaList]    = useState([])  // dari pendaftaran
  const [atletBibMap, setAtletBibMap]    = useState({})  // idAtlet (doc id atlet) → noBib (authoritative)
  const [heatList, setHeatList]          = useState([])  // heat sedia ada
  const [rekodAcara, setRekodAcara]      = useState({ D: null, N: null, K: null })
  const [loading, setLoading]            = useState(false)
  const [modal, setModal]                = useState(null)
  const [saringanAcara, setSaringanAcara] = useState(null)   // parent saringan bila final acara dipilih
  const [saringanHeats, setSaringanHeats] = useState([])     // heats saringan untuk jana final dari final view

  const [filterKat, setFilterKat]        = useState('semua')
  const [filterJenis, setFilterJenis]    = useState('semua')
  const [searchNo, setSearchNo]          = useState('')
  const [heatCountMap, setHeatCountMap]  = useState({})   // aceraId → bilangan heat
  const [heatCountKej, setHeatCountKej]  = useState(null) // kejId yang heatCountMap-nya sudah dimuat dari pelayan
  const [heatCountTick, setHeatCountTick] = useState(0)   // trigger refresh
  const [sekolahList, setSekolahList]    = useState([])
  const [kategoriList, setKategoriList]  = useState([])
  const [pesertaCountMap, setPesertaCountMap] = useState({}) // aceraId → bilangan peserta
  const [viewMode, setViewMode]          = useState('acara') // 'acara' | 'status' | 'hari'
  const [selectedHari, setSelectedHari]  = useState(null)   // tarikh string 'YYYY-MM-DD'
  const [cetakHariLoading, setCetakHariLoading] = useState(null) // aceraId being printed
  const [quickJanaAcara, setQuickJanaAcara] = useState(null) // acara obj | null
  const [resetingAceraId, setResetingAceraId] = useState(null) // aceraId being reset
  const [resetingAll, setResetingAll]    = useState(false)
  const [resetAllConfirm, setResetAllConfirm] = useState(false)
  const [jadualMap, setJadualMap]        = useState({}) // aceraId → {tarikhAcara, masaMula, lokasi}
  const [cetakLoading, setCetakLoading]  = useState(false)
  const [cetakHeatId, setCetakHeatId]    = useState(null)  // heatId sedang dicetak
  const [cetakDropdown, setCetakDropdown] = useState(false)
  const [expandedHariAid, setExpandedHariAid] = useState(null) // aceraId expand Tab Hari
  const [hariHeatMap, setHariHeatMap]    = useState({})   // aceraId → heats[]
  const [hariHeatLoading, setHariHeatLoading] = useState(null) // aceraId sedang load
  const [pengesahanMap, setPengesahanMap] = useState({}) // kodSekolah → { disahkan, tarikhSahkan }
  const [sekolahDaftarSet, setSekolahDaftarSet] = useState(new Set()) // kodSekolah yang ada pendaftaran
  const [cetakBalapanLoading, setCetakBalapanLoading] = useState(false)
  const [cetakPadangLoading,  setCetakPadangLoading]  = useState(false)
  const [toastMsg,  setToastMsg]  = useState('')
  const [toastType, setToastType] = useState('ok')
  const toastTimerRef = useRef(null)
  function showToast(msg, type = 'ok', ms = 3500) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToastMsg(msg); setToastType(type)
    toastTimerRef.current = setTimeout(() => setToastMsg(''), ms)
  }

  // Tutup dropdown cetak bila klik luar
  useEffect(() => {
    if (!cetakDropdown) return
    function handler(e) { if (!e.target.closest('[data-cetak-menu]')) setCetakDropdown(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [cetakDropdown])

  const namaSekolahMap = useMemo(() =>
    Object.fromEntries(sekolahList.map(s => [s.kodSekolah, s.namaSekolah || s.kodSekolah])),
    [sekolahList]
  )
  const bibPrefixMap = useMemo(() =>
    Object.fromEntries(sekolahList.map(s => [s.kodSekolah, s.bibPrefix || s.kodSekolah])),
    [sekolahList]
  )

  // Fetch sekolah + kategori once
  useEffect(() => {
    if (!schoolId) return
    Promise.all([
      getDocsPelayan(collection(db, 'tenants', schoolId, 'atlet')),
      getDocsPelayan(collection(db, 'tenants', schoolId, 'sekolah')).catch(() => ({ docs: [] })),
    ]).then(([atletSnap, sekolahSnap]) => {
      const sklMap = {}
      // Sumber 1: koleksi 'sekolah' (lebih tepat, ada namaSekolah + bibPrefix)
      sekolahSnap.docs.forEach(d => {
        const s = d.data()
        const kod = s.kodSekolah || d.id
        if (kod) sklMap[kod] = { kodSekolah: kod, namaSekolah: s.namaSekolah || s.nama || kod, bibPrefix: s.bibPrefix || '', kategori: s.kategoriSekolah || '' }
      })
      // Sumber 2: koleksi 'atlet' — fallback jika sekolah tiada dalam koleksi sekolah
      const bibMap = {}
      atletSnap.docs.forEach(d => {
        const a = d.data()
        if (a.kodSekolah && !sklMap[a.kodSekolah]) {
          sklMap[a.kodSekolah] = { kodSekolah: a.kodSekolah, namaSekolah: a.namaSekolah || a.kodSekolah, bibPrefix: '', kategori: a.kategoriSekolah || '' }
        }
        if (d.id && a.noBib) bibMap[d.id] = a.noBib
      })
      const sekolahList = Object.values(sklMap).sort((a, b) => a.kodSekolah.localeCompare(b.kodSekolah))
      setSekolahList(sekolahList)
      setAtletBibMap(bibMap)
    }).catch(() => {})
  }, [schoolId])

  // Peta kelas murid (mod rumah sahaja) — dipapar dalam start list PDF
  useEffect(() => {
    if (schoolId && selectedKej) bacaPetaKelas(schoolId, selectedKej)
  }, [schoolId, selectedKej])

  // Fetch kategori bila selectedKej berubah (per-kejohanan)
  useEffect(() => {
    if (!schoolId || !selectedKej) return
    getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'kategori'), orderBy('urutan')))
      .then(snap => setKategoriList(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
      .catch(() => {})
  }, [schoolId, selectedKej])

  // Fetch kejohanan aktif
  useEffect(() => {
    if (!schoolId) return
    setMuatAcara('memuat')
    getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan'), where('statusKejohanan', 'in', ['aktif', 'draf', 'persediaan'])))
      .then(snap => {
        if (!snap.empty) {
          const d = snap.docs[0]
          setSelectedKej(d.id)
          setNamaKej(d.data().namaKejohanan || '')
          setKejDefaultLorong(d.data().defaultLorong || 8)
          setKunciMuridSedia(d.data().kunciMuridV1 === true)
          setKejPakaiBib(d.data().pakaiBib !== false)
          setKejPeringkat(d.data().peringkat || '')
        } else if (snap.metadata.fromCache) {
          setMuatAcara('ralat')  // luar talian: SDK pulang cache kosong, bukan "tiada kejohanan"
        } else {
          setMuatAcara('siap')   // tiada kejohanan aktif — bukan ralat
        }
      }).catch(e => { console.error('StartList: gagal muat kejohanan', e); setMuatAcara('ralat') })
  }, [schoolId, muatTick])

  // Fetch acara + jadual bila kejohanan berubah
  useEffect(() => {
    if (!selectedKej || !schoolId) { setAcaraList([]); setSelectedAcara(null); setPesertaCountMap({}); setJadualMap({}); return }
    setMuatAcara('memuat')
    // Muat wa_config — lorongKumpulan (final) + lorongHeatRemove (heat)
    getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'waConfig'))
      .then(d => {
        if (d.exists()) {
          const data = d.data()
          if (data.lorongKumpulan) {
            const parsed = {}
            Object.entries(data.lorongKumpulan).forEach(([jenis, grps]) => {
              parsed[jenis] = grps.map(s =>
                String(s).split(',').map(v => parseInt(v.trim())).filter(v => !isNaN(v))
              )
            })
            LORONG_KUMPULAN = { ...WA_LORONG_KUMPULAN_DEFAULT, ...parsed }
          } else {
            LORONG_KUMPULAN = { ...WA_LORONG_KUMPULAN_DEFAULT }
          }
          if (data.lorongHeatRemove) {
            const parsed = {}
            Object.entries(data.lorongHeatRemove).forEach(([jenis, arr]) => {
              parsed[jenis] = String(arr).split(',').map(v => parseInt(v.trim())).filter(v => !isNaN(v))
            })
            LORONG_HEAT_REMOVE = { ...WA_LORONG_HEAT_REMOVE, ...parsed }
          } else {
            LORONG_HEAT_REMOVE = { ...WA_LORONG_HEAT_REMOVE }
          }
        } else {
          LORONG_KUMPULAN    = { ...WA_LORONG_KUMPULAN_DEFAULT }
          LORONG_HEAT_REMOVE = { ...WA_LORONG_HEAT_REMOVE }
        }
      })
      .catch(() => {
        LORONG_KUMPULAN    = { ...WA_LORONG_KUMPULAN_DEFAULT }
        LORONG_HEAT_REMOVE = { ...WA_LORONG_HEAT_REMOVE }
      })
    // jadualMap dibina dari doc acara (SUMBER UTAMA — acara.tarikhAcara/masa/lokasi),
    // kemudian koleksi `jadual` di-overlay atas jika wujud (tenant lama). Koleksi
    // `jadual` kosong untuk tenant GP → dulu Tab Hari mati; kini acara jadi sumber.
    getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'acara'), orderBy('kategoriKod')))
      .then(async snap => {
        const acaraDocs = snap.docs.map(d => { const data = d.data(); return { id: d.id, ...data, aceraId: data.aceraId || d.id } })
        // Luar talian: SDK pulang cache kosong — jangan papar "Tiada acara." palsu
        if (acaraDocs.length === 0 && snap.metadata.fromCache) { setMuatAcara('ralat'); return }
        setAcaraList(acaraDocs)
        setSelectedAcara(null)

        // 1) Dari acara — acara guna field `masa`, jadualMap guna `masaMula`
        const map = {}
        acaraDocs.forEach(a => {
          const aid = a.aceraId || a.id
          map[aid] = {
            tarikhAcara: a.tarikhAcara || '',
            masaMula:    a.masa || a.masaMula || '',
            lokasi:      a.lokasi || '',
          }
        })

        // 2) Overlay koleksi `jadual` (tenant lama) — nilai yang di-set di situ menang
        try {
          const jSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'jadual')))
          jSnap.docs.forEach(d => {
            const j = d.data()
            const aid = j.aceraId || j.acaraId
            if (!aid) return
            const prev = map[aid] || {}
            map[aid] = {
              tarikhAcara: j.tarikhAcara || prev.tarikhAcara || '',
              masaMula:    j.masaMula    || prev.masaMula    || '',
              lokasi:      j.lokasi      || prev.lokasi      || '',
            }
          })
        } catch { /* koleksi jadual mungkin tiada — abaikan, acara sudah cukup */ }

        setJadualMap(map)
        setMuatAcara('siap')
      }).catch(e => { console.error('StartList: gagal muat acara', e); setMuatAcara('ralat') })
    // Fetch pengesahan semua sekolah
    getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'pengesahan'))
      .then(snap => {
        const map = {}
        snap.docs.forEach(d => { map[d.id] = d.data() })
        setPengesahanMap(map)
      }).catch(() => {})
  }, [selectedKej, muatTick])

  // Fetch peserta count semua acara (untuk status panel)
  useEffect(() => {
    if (!selectedKej || !schoolId) { setPesertaCountMap({}); return }
    getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'pendaftaran'))
      .then(snap => {
        const map = {}
        const sekolahSet = new Set()
        snap.docs.forEach(d => {
          const p = d.data()
          if (p.kodSekolah) sekolahSet.add(p.kodSekolah)
          ;(p.acaraIds || []).forEach(aid => {
            map[aid] = (map[aid] || 0) + 1
          })
        })
        setPesertaCountMap(map)
        setSekolahDaftarSet(sekolahSet)
      }).catch(() => {})
  }, [selectedKej, heatCountTick])

  // Fetch bilangan heat semua acara (untuk badge dalam senarai)
  useEffect(() => {
    if (!selectedKej || !schoolId || acaraList.length === 0) { setHeatCountMap({}); return }
    let cancelled = false
    // Fetch all heats for this kejohanan in one query, then group by aceraId
    getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'))
      .then(snap => {
        if (cancelled) return
        const map = {}
        snap.docs.forEach(d => {
          const aid = d.data().aceraId
          if (aid) map[aid] = (map[aid] || 0) + 1
        })
        setHeatCountMap(map)
        setHeatCountKej(selectedKej)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [selectedKej, schoolId, acaraList, heatCountTick])

  // Kunci Murid — heat yang dijana SEBELUM ciri ini wujud: kunci SEKALI bagi setiap kejohanan
  // (admin sahaja; rules tolak sesi pencatat). Flag kej.kunciMuridV1 elak bacaan berulang.
  const backfillKunciJalan = useRef(false)
  useEffect(() => {
    if (kunciMuridSedia || !canEdit || !selectedKej || !schoolId || backfillKunciJalan.current) return
    if (heatCountKej !== selectedKej) return   // tunggu heat dimuat — jika tidak, flag ditanda tanpa kunci
    const ids = Object.keys(heatCountMap)
    if (acaraList.length === 0) return
    backfillKunciJalan.current = true
    ;(async () => {
      try {
        const alias = acaraList.filter(a => ids.includes(a.aceraId || a.id)).flatMap(aliasAcara)
        if (alias.length) await selarasKunciAcara(schoolId, selectedKej, alias, true)
        await updateDoc(doc(db, 'tenants', schoolId, 'kejohanan', selectedKej), { kunciMuridV1: true })
        setKunciMuridSedia(true)
      } catch (e) { console.warn('backfill kunci murid:', e); backfillKunciJalan.current = false }
    })()
  }, [kunciMuridSedia, canEdit, selectedKej, schoolId, heatCountMap, heatCountKej, acaraList])

  // Fetch peserta + heat + rekod bila acara berubah
  // Selepas Jana Heat tukar acara saringan → Terus Final: kemas state skrin
  // (senarai acara dimuat sekali per kejohanan, tiada listener)
  const terapTerusFinal = useCallback((aid, tf) => {
    const ubah = a => (a.aceraId || a.id) === aid ? { ...a, ...tf.tempatan } : a
    setAcaraList(l => l.filter(a => !tf.anakIds.includes(a.id)).map(ubah))
    setSelectedAcara(s => s ? ubah(s) : s)
  }, [])

  const fetchAcaraData = useCallback(async () => {
    if (!selectedAcara || !selectedKej || !schoolId) {
      setPesertaList([]); setHeatList([])
      setRekodAcara({ D: null, N: null, K: null })
      return
    }
    setLoading(true)
    const aceraKey = selectedAcara.aceraId || selectedAcara.id
    try {
      const [pendSnap, heatSnap, rekod] = await Promise.all([
        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'pendaftaran'))),
        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aceraKey))),
        cariRekodUntukAcara(schoolId, selectedAcara),
      ])
      // Tapis peserta (alias-match + guard jantina)
      const peserta = tapisPesertaAcara(pendSnap.docs.map(d => d.data()), selectedAcara)
      setPesertaList(peserta)
      setHeatList(heatSnap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.noHeat ?? 0) - (b.noHeat ?? 0)))
      setRekodAcara(rekod)
      setHeatCountTick(t => t + 1)
    } catch (e) { console.error('fetchAcaraData error:', e) } finally { setLoading(false) }
  }, [selectedAcara, selectedKej, schoolId])

  useEffect(() => { fetchAcaraData() }, [fetchAcaraData])

  // ── Load saringan heats bila final acara dipilih ──────────────────────────
  useEffect(() => {
    if (!selectedAcara?.parentAcaraId || !selectedKej || !schoolId) {
      setSaringanAcara(null)
      setSaringanHeats([])
      return
    }
    const sar = acaraList.find(a =>
      String(a.noAcara) === String(selectedAcara.parentAcaraId) ||
      (a.aceraId || a.id) === String(selectedAcara.parentAcaraId)
    )
    setSaringanAcara(sar || null)
    if (!sar) { setSaringanHeats([]); return }
    const sarKey = sar.aceraId || sar.id
    getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', sarKey)))
      .then(snap => setSaringanHeats(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
      .catch(() => setSaringanHeats([]))
  }, [selectedAcara, selectedKej, schoolId, acaraList])

  // ── Helper: semak sama ada mana-mana heat ada keputusan/rasmi ───────────────
  function heatAdaKeputusan(heats) {
    return heats.filter(h => {
      const hasKeputusan = (h.peserta || []).some(p => p.keputusan != null && p.keputusan !== '')
      return hasKeputusan || h.statusKeputusan === 'rasmi'
    })
  }

  // ── Rollback semua heat rasmi milik SATU acara (guna heat docs yang dipass —
  // elak fetch berulang). Dipanggil untuk acara semasa DAN acara anak (Final/SF).
  async function rollbackHeatRasmiUntukAcara(acara, heatDocs) {
    const heatRasmi = heatDocs.filter(h => ['rasmi', 'diterima'].includes(h.statusKeputusan))
    if (heatRasmi.length === 0) return

    const PKOD = { sekolah: 'S', daerah: 'D', negeri: 'N', kebangsaan: 'K' }
    const peringkatKej = PKOD[(kejPeringkat || '').toLowerCase()] || 'D'
    const isSaringanAcara = ['saringan_qf', 'saringan_sf', 'separuh_akhir'].includes(acara.peringkat || '')
    const acaraKey = acara.aceraId || acara.id

    for (const h of heatRasmi) {
      const grantMedal = !isSaringanAcara && (['final', 'terus_final'].includes(h.fasa) || heatRasmi.length === 1)
      await rollbackPostRasmi(db,
        { id: h.id, peserta: h.peserta || [] },
        { ...acara, id: acaraKey },
        selectedKej,
        { schoolId, isRelay: acara.jenisAcara === 'relay', peringkatKej, grantMedal }
      ).catch(e => console.warn('rollbackHeatRasmiUntukAcara:', e.message))
    }
  }

  // ── Rollback heat Final/SF yang sudah rasmi sebelum acara saringan induknya
  // di-reset/dipadam. Tanpa ini, "Jana Semula" boleh menulis ganti Final rasmi
  // dengan senarai finalis baru tanpa menarik balik pingat/mata/rekod lama.
  async function rollbackFinalHeatJikaRasmi(saringanAcara) {
    if (!saringanAcara || !selectedKej || !schoolId) return
    const saringanKey = saringanAcara.aceraId || saringanAcara.id
    const saringanNo  = String(saringanAcara.noAcara || saringanKey)
    const anakAcara = acaraList.find(a =>
      String(a.parentAcaraId) === saringanNo || String(a.parentAcaraId) === String(saringanKey)
    )
    if (!anakAcara) return
    const anakKey = anakAcara.aceraId || anakAcara.id
    const anakSnap = await getDocsPelayan(
      query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', anakKey))
    )
    const anakHeats = anakSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    await rollbackHeatRasmiUntukAcara(anakAcara, anakHeats)
  }

  function gateResetMsg(bilHeat, namaAcara = '') {
    return `Jana Semula tidak dibenar.\n\n` +
      `${bilHeat} heat dalam ${namaAcara || 'acara ini'} sudah ada keputusan diinput.\n\n` +
      `Hubungi superadmin untuk override.`
  }

  function gateResetSuperadminMsg(bilHeat, namaAcara = '') {
    return `AMARAN\n\n` +
      `${bilHeat} heat dalam ${namaAcara || 'acara ini'} sudah ada keputusan.\n` +
      `Jana semula akan PADAM semua keputusan tersebut.\n\nTeruskan?`
  }

  async function handlePadamSemuaHeat() {
    if (!selectedAcara || !selectedKej) return
    // Fetch heat TERKINI dari Firestore — heatList (React state) boleh stale jika
    // keputusan rasmi dimasukkan di peranti/tab lain selepas acara ini dipilih di sini.
    const aceraKeyFresh = selectedAcara.aceraId || selectedAcara.id
    const freshSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aceraKeyFresh)))
    const freshHeats = freshSnap.docs.map(d => ({ id: d.id, heatId: d.id, ...d.data() }))
    // Gate: semak keputusan guna data fresh, bukan heatList yang mungkin stale
    const heatsAdaKeputusan = heatAdaKeputusan(freshHeats)
    if (heatsAdaKeputusan.length > 0) {
      if (!['superadmin', 'admin'].includes(userRole)) {
        alert(gateResetMsg(heatsAdaKeputusan.length, selectedAcara.namaAcara))
        return
      }
      if (!window.confirm(gateResetSuperadminMsg(heatsAdaKeputusan.length, selectedAcara.namaAcara))) return
    } else {
      if (!window.confirm('Padam semua heat? Ini akan reset start list acara ini.')) return
    }
    if (selectedAcara.finalDijanaKe &&
        !window.confirm(`Acara #${selectedAcara.finalDijanaKe} (Separuh Akhir/Final) sudah dijana daripada acara ini. Jika ia sudah RASMI, pingat/mata/rekod yang berkaitan akan ditarik balik secara automatik sebelum reset. Teruskan?`)) return
    try {
      // Rollback dulu heat rasmi acara INI SENDIRI (cth Terus Final tanpa anak),
      // kemudian heat Final/SF anak (cth acara saringan) — kedua-dua kes disokong.
      await rollbackHeatRasmiUntukAcara(selectedAcara, freshHeats)
      await rollbackFinalHeatJikaRasmi(selectedAcara)
      const batch = writeBatch(db)
      freshHeats.forEach(h => {
        batch.delete(doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', h.heatId))
      })
      await batch.commit()
      await kunciSelepasJana(schoolId, selectedKej, aliasDenganAnak(selectedAcara), false)
      // Clear finalDijanaKe supaya label "Final Sudah Dijana" hilang dalam pencatat
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'acara', selectedAcara.aceraId),
        { finalDijanaKe: deleteField() }
      ).catch(() => {})
      setHeatList([])
      setHeatCountTick(t => t + 1)
    } catch (e) { alert(e.message) }
  }

  // Reset heat untuk satu acara (dari Status panel)
  async function handleResetHeatAcara(acara) {
    if (!selectedKej || !schoolId) return
    const aid = acara.aceraId || acara.id
    setResetingAceraId(aid)
    try {
      const heatSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid)))
      // Gate: semak keputusan
      const heatsData = heatSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      const adaKeputusan = heatAdaKeputusan(heatsData)
      if (adaKeputusan.length > 0) {
        if (!['superadmin', 'admin'].includes(userRole)) {
          alert(gateResetMsg(adaKeputusan.length, acara.namaAcara))
          setResetingAceraId(null)
          return
        }
        if (!window.confirm(gateResetSuperadminMsg(adaKeputusan.length, acara.namaAcara))) {
          setResetingAceraId(null)
          return
        }
      }
      if (acara.finalDijanaKe &&
          !window.confirm(`Acara #${acara.finalDijanaKe} (Separuh Akhir/Final) sudah dijana daripada acara ini. Jika ia sudah RASMI, pingat/mata/rekod yang berkaitan akan ditarik balik secara automatik sebelum reset. Teruskan?`)) {
        setResetingAceraId(null)
        return
      }
      // Rollback dulu heat rasmi acara INI SENDIRI (cth Terus Final tanpa anak),
      // kemudian heat Final/SF anak (cth acara saringan) — kedua-dua kes disokong.
      await rollbackHeatRasmiUntukAcara(acara, heatsData)
      await rollbackFinalHeatJikaRasmi(acara)
      if (!heatSnap.empty) {
        const batch = writeBatch(db)
        heatSnap.docs.forEach(d => batch.delete(d.ref))
        await batch.commit()
      }
      await kunciSelepasJana(schoolId, selectedKej, aliasDenganAnak(acara), false)
      // Clear finalDijanaKe supaya label "Final Sudah Dijana" hilang dalam pencatat
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'acara', aid),
        { finalDijanaKe: deleteField() }
      ).catch(() => {})
      // Reset pengesahan sekolah yang daftar acara ini sahaja
      const pendSnap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'pendaftaran'))
      const skolahTerkesan = new Set(
        pendSnap.docs
          .filter(d => (d.data().acaraIds || []).includes(aid))
          .map(d => d.data().kodSekolah)
          .filter(Boolean)
      )
      if (skolahTerkesan.size > 0) {
        const pgSnap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'pengesahan'))
        const pgBatch = writeBatch(db)
        pgSnap.docs
          .filter(d => skolahTerkesan.has(d.id))
          .forEach(d => pgBatch.delete(d.ref))
        await pgBatch.commit()
        setPengesahanMap(prev => {
          const next = { ...prev }
          skolahTerkesan.forEach(k => delete next[k])
          return next
        })
      }
      if (selectedAcara && (selectedAcara.aceraId || selectedAcara.id) === aid) {
        setHeatList([])
      }
      setHeatCountTick(t => t + 1)
    } catch (e) { alert(e.message) }
    finally { setResetingAceraId(null) }
  }

  // Reset heat SEMUA acara
  async function handleResetSemuaHeat() {
    if (!selectedKej || !schoolId) return
    if (!canEdit) {
      alert('Reset Semua Heat hanya boleh dilakukan oleh Admin atau Superadmin.')
      return
    }
    setResetingAll(true)
    try {
      const acaraAktif = acaraList.filter(a => a.isAktif !== false)
      for (const acara of acaraAktif) {
        const aid = acara.aceraId || acara.id
        const heatSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid)))
        // Rollback dulu heat rasmi acara INI SENDIRI (cth Terus Final tanpa anak),
        // kemudian heat Final/SF anak (cth acara saringan) — kedua-dua kes disokong.
        const heatsData = heatSnap.docs.map(d => ({ id: d.id, ...d.data() }))
        await rollbackHeatRasmiUntukAcara(acara, heatsData)
        await rollbackFinalHeatJikaRasmi(acara)
        if (!heatSnap.empty) {
          const batch = writeBatch(db)
          heatSnap.docs.forEach(d => batch.delete(d.ref))
          await batch.commit()
        }
        // Clear finalDijanaKe supaya label "Final Sudah Dijana" hilang dalam pencatat
        await updateDoc(
          doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'acara', aid),
          { finalDijanaKe: deleteField() }
        ).catch(() => {})
      }
      await kunciSelepasJana(schoolId, selectedKej, acaraList.flatMap(aliasDenganAnak), false)
      // Reset semua pengesahan
      const pgSnap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'pengesahan'))
      if (!pgSnap.empty) {
        const pgBatch = writeBatch(db)
        pgSnap.docs.forEach(d => pgBatch.delete(d.ref))
        await pgBatch.commit()
        setPengesahanMap({})
      }
      setHeatList([])
      setHeatCountTick(t => t + 1)
      setResetAllConfirm(false)
      alert('Reset berjaya. Semua start list dan pengesahan telah dipadamkan.')
    } catch (e) { alert(e.message) }
    finally { setResetingAll(false) }
  }

  // ── Tab Hari: expand acara → tunjuk heat + per-heat cetak ───────────────────
  async function toggleExpandHari(a) {
    const aid = a.aceraId || a.id
    if (expandedHariAid === aid) { setExpandedHariAid(null); return }
    setExpandedHariAid(aid)
    if (hariHeatMap[aid]) return // sudah dimuatkan
    setHariHeatLoading(aid)
    try {
      const snap = await getDocsPelayan(
        query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid))
      )
      setHariHeatMap(prev => ({
        ...prev,
        [aid]: snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.noHeat ?? 0) - (b.noHeat ?? 0)),
      }))
    } catch {}
    finally { setHariHeatLoading(null) }
  }

  async function cetakHeatDariHari(a, heat) {
    const aid  = a.aceraId || a.id
    const cKey = `${aid}:${heat.heatId}`
    setCetakHeatId(cKey)
    try {
      const [cfgSnap, rekodDNK, allHeatsSnap] = await Promise.all([
        getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home')),
        cariRekodUntukAcara(schoolId, a),
        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid))),
      ])
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      const jumlahHeatTotal = allHeatsSnap.docs.filter(d => d.data().fasa !== 'final').length
      const pdf = buatStartListPDFUnified({
        acara:     a,
        heats:     heatsDenganKelas([heat]),
        namaKej:   cfg.tajukUtama || namaKej,
        jadual:    jadualMap[aid] || {},
        jumlahHeatTotal,
        rekodDNK,
        namaSekolahMap,
        kategoriList,
        logoKiri:  cfg.logoKiriBase64  || null,
        logoKanan: cfg.logoKananBase64 || null,
        bibPrefixMap,
        pakaiBib: kejPakaiBib,
      })
      pdf.save(`StartList_${aid}_${heat.heatId}_${Date.now()}.pdf`)
      const bil = (heat.bilanganCetak || 0) + 1
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', heat.heatId),
        { bilanganCetak: bil, tarikhCetak: serverTimestamp() }
      )
      setHariHeatMap(prev => ({
        ...prev,
        [aid]: (prev[aid] || []).map(h =>
          h.heatId === heat.heatId ? { ...h, bilanganCetak: bil, tarikhCetak: new Date() } : h
        ),
      }))
    } catch (e) { alert('Gagal cetak: ' + e.message) }
    finally { setCetakHeatId(null) }
  }

  async function resetKiraanHariHeat(a, heat) {
    if (!['superadmin', 'admin'].includes(userRole)) return
    if (!window.confirm(`Reset kiraan cetak ${FASA_LABEL[heat.fasa]||heat.fasa} ${heat.noHeat}?`)) return
    const aid = a.aceraId || a.id
    try {
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', heat.heatId),
        { bilanganCetak: 0, tarikhCetak: null }
      )
      setHariHeatMap(prev => ({
        ...prev,
        [aid]: (prev[aid] || []).map(h =>
          h.heatId === heat.heatId ? { ...h, bilanganCetak: 0, tarikhCetak: null } : h
        ),
      }))
    } catch (e) { alert('Gagal reset: ' + e.message) }
  }

  // ── Cetak Start List by Hari ──────────────────────────────────────────────────
  async function cetakStartListByHari(tarikh) {
    if (!selectedKej) return
    setCetakLoading(true); setCetakDropdown(false)
    try {
      // 1. Acara pada hari ini, sort ikut masa
      const acaraHari = acaraList
        .filter(a => {
          const aid = a.aceraId || a.id
          return (jadualMap[aid]?.tarikhAcara || '') === tarikh
        })
        .sort((a, b) => {
          const mA = jadualMap[a.aceraId || a.id]?.masaMula || '99:99'
          const mB = jadualMap[b.aceraId || b.id]?.masaMula || '99:99'
          return mA.localeCompare(mB)
        })

      if (acaraHari.length === 0) { alert('Tiada acara berjadual pada tarikh ini.'); return }

      // 2. Fetch heat data semua acara hari ini
      const acaraWithHeats = await Promise.all(
        acaraHari.map(async a => {
          const aid = a.aceraId || a.id
          const snap = await getDocsPelayan(
            query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid))
          )
          return { ...a, heats: snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.noHeat ?? 0) - (b.noHeat ?? 0)), jadual: jadualMap[aid] || {} }
        })
      )

      // 3. Logo dari tetapan/home
      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      function imgFmt(b64) {
        if (!b64) return 'PNG'
        if (b64.startsWith('data:image/jpeg') || b64.startsWith('data:image/jpg')) return 'JPEG'
        return 'PNG'
      }

      // 4. Bina PDF
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const W = pdf.internal.pageSize.getWidth()
      const M = 12

      // Format tarikh paparan
      const tarikhLabel = tarikh
        ? new Date(tarikh + 'T00:00:00').toLocaleDateString('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        : tarikh

      function buatHeader(isFirstPage) {
        let y = 10
        // Logo kiri
        if (cfg.logoKiriBase64) {
          try { pdf.addImage(cfg.logoKiriBase64, imgFmt(cfg.logoKiriBase64), M, y, 18, 18) } catch {}
        }
        // Logo kanan
        if (cfg.logoKananBase64) {
          try { pdf.addImage(cfg.logoKananBase64, imgFmt(cfg.logoKananBase64), W - M - 18, y, 18, 18) } catch {}
        }
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(11)
        pdf.text(cfg.tajukUtama || namaKej || 'Kejohanan Olahraga Antara Murid', W / 2, y + 7, { align: 'center' })
        pdf.setFontSize(9)
        pdf.setFont('helvetica', 'normal')
        pdf.text('START LIST', W / 2, y + 13, { align: 'center' })
        pdf.setFontSize(8)
        pdf.text(tarikhLabel, W / 2, y + 18, { align: 'center' })
        pdf.setDrawColor(0, 51, 153)
        pdf.setLineWidth(0.7)
        pdf.line(M, y + 22, W - M, y + 22)
        return y + 27
      }

      let curY = buatHeader(true)
      let isFirst = true

      for (const a of acaraWithHeats) {
        const isPadangAcara = ['padang_lompat', 'padang_balin'].includes(a.jenisAcara)
        const isRelayAcara  = a.jenisAcara === 'relay'
        const katLbl = katLabel(a.kategoriKod, kategoriList)
        const masa   = a.jadual?.masaMula || '—'
        const lokasi = a.jadual?.lokasi   || '—'
        const peringkatLabel = a.peringkat === 'saringan_qf' ? 'Suku Akhir'
          : a.peringkat === 'saringan_sf' ? 'Separuh Akhir'
          : 'Akhir'

        // New page if near bottom
        if (!isFirst && curY > 240) {
          pdf.addPage()
          curY = buatHeader(false)
        }
        isFirst = false

        // Acara header bar
        pdf.setFillColor(0, 51, 153)
        pdf.roundedRect(M, curY, W - M * 2, 9, 1, 1, 'F')
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(9)
        pdf.setTextColor(255, 255, 255)
        pdf.text(`${masa}  |  ${a.namaAcara}`, M + 3, curY + 6)
        pdf.setFontSize(7.5)
        pdf.setFont('helvetica', 'normal')
        pdf.text(`Kat: ${katLbl}   Peringkat: ${peringkatLabel}   Lokasi: ${lokasi}`, W - M - 3, curY + 6, { align: 'right' })
        pdf.setTextColor(0, 0, 0)
        curY += 11

        if (a.heats.length === 0) {
          // Tiada heat dijana
          pdf.setFontSize(8)
          pdf.setFont('helvetica', 'italic')
          pdf.setTextColor(150, 150, 150)
          pdf.text('Heat belum dijana', M + 3, curY + 5)
          pdf.setTextColor(0, 0, 0)
          curY += 10
          continue
        }

        for (const heat of a.heats) {
          const pesertaHeat = (heat.peserta || []).sort((x, y) =>
            isPadangAcara ? (x.giliran ?? 99) - (y.giliran ?? 99) : (x.lorong ?? 99) - (y.lorong ?? 99)
          )

          // Check page break before each heat
          const estHeight = 8 + pesertaHeat.length * 6 + 4
          if (curY + estHeight > 275) {
            pdf.addPage()
            curY = buatHeader(false)
          }

          // Heat label
          pdf.setFillColor(230, 235, 255)
          pdf.rect(M, curY, W - M * 2, 6.5, 'F')
          pdf.setFont('helvetica', 'bold')
          pdf.setFontSize(8)
          pdf.setTextColor(0, 51, 153)
          const fasaStr = heat.fasa === 'final' ? 'FINAL' : heat.fasa === 'saringan_qf' ? 'SARINGAN/QF' : heat.fasa === 'saringan_sf' ? 'SARINGAN/SF' : heat.fasa === 'separuh_akhir' ? 'SEPARUH AKHIR' : `HEAT ${heat.noHeat}`
          pdf.text(fasaStr, M + 3, curY + 4.5)
          pdf.setTextColor(0, 0, 0)
          curY += 7

          // Heat table
          let head = isPadangAcara
            ? [['#', 'Nama Atlet', 'Sekolah', 'No. Badan']]
            : [['Lorong', 'Nama Atlet', 'Sekolah', 'No. Badan']]

          let body = pesertaHeat.map(p => [
            isPadangAcara ? (p.giliran ?? '—') : (p.lorong ?? '—'),
            namaDenganKelas(p.namaAtlet || p.nama || '—', p.noBib),
            namaSekolahMap[p.kodSekolah] || p.kodSekolah || '—',
            p.noBib || '—',
          ])
          if (!PAKAI_BIB) ({ head, body } = buangLajurBib(head, body))

          autoTable(pdf, {
            startY: curY,
            head,
            body,
            styles:       { fontSize: 7.5, cellPadding: 1.5 },
            headStyles:   { fillColor: [200, 210, 240], textColor: [0, 30, 100], fontStyle: 'bold', fontSize: 7.5 },
            columnStyles: {
              0: { halign: 'center', cellWidth: 16 },
              3: { halign: 'center', cellWidth: 22 },
            },
            margin: { left: M, right: M },
            tableLineColor: [200, 210, 240],
            tableLineWidth: 0.2,
          })
          curY = pdf.lastAutoTable.finalY + 4
        }
        curY += 3 // gap antara acara
      }

      // Footer
      pdf.setFontSize(7)
      pdf.setFont('helvetica', 'normal')
      pdf.setTextColor(150)
      const dicetak = new Date().toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      pdf.text(`Dicetak: ${dicetak}   |   ${acaraHari.length} acara`, M, pdf.internal.pageSize.getHeight() - 6)
      pdf.setTextColor(0)

      pdf.save(`StartList_${tarikh}.pdf`)

      // 5. Kemaskini bilanganCetak semua heat yang dicetak
      const now = new Date()
      const batch = writeBatch(db)
      acaraWithHeats.forEach(a => {
        const aid = a.aceraId || a.id
        a.heats.forEach(heat => {
          if (!heat.heatId && !heat.id) return
          const heatId = heat.heatId || heat.id
          const hRef = doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', heatId)
          batch.update(hRef, {
            bilanganCetak: (heat.bilanganCetak || 0) + 1,
            tarikhCetak:   serverTimestamp(),
          })
        })
      })
      await batch.commit()

      // Kemaskini hariHeatMap (local state) supaya counter tunjuk segera
      setHariHeatMap(prev => {
        const next = { ...prev }
        acaraWithHeats.forEach(a => {
          const aid = a.aceraId || a.id
          if (next[aid]) {
            next[aid] = next[aid].map(h => {
              const match = a.heats.find(x => (x.heatId || x.id) === (h.heatId || h.id))
              if (!match) return h
              return { ...h, bilanganCetak: (h.bilanganCetak || 0) + 1, tarikhCetak: now }
            })
          }
        })
        return next
      })
    } catch (e) { alert('Gagal cetak: ' + e.message) }
    finally { setCetakLoading(false) }
  }

  // ── Helper: format tarikh cetak ──────────────────────────────────────────────
  function formatTarikhCetak(ts) {
    if (!ts) return null
    try {
      const d = ts.toDate ? ts.toDate() : new Date(ts)
      return d.toLocaleDateString('ms-MY', { day: 'numeric', month: 'short', year: 'numeric' })
    } catch { return null }
  }

  // ── Cetak Satu Heat (4 Salinan) ───────────────────────────────────────────────
  // Normalkan heat supaya fasa + heatId sentiasa ada (InputKeputusan simpan peringkat bukan fasa)
  function normalizeHeat(h) {
    const docId = h.heatId || h.id
    return {
      ...h,
      heatId: docId,
      fasa: h.fasa || (h.peringkat === 'final' ? 'final' : ['saringan_qf','saringan_sf'].includes(h.peringkat) ? h.peringkat : 'heat'),
      peserta: (h.peserta || []).map(p => ({
        ...p,
        noBib:      String(p.noBib      ?? ''),
        namaAtlet:  String(p.namaAtlet  ?? ''),
        kodSekolah: String(p.kodSekolah ?? ''),
      })),
    }
  }

  async function cetakSatuHeat(heat) {
    if (!selectedAcara || !selectedKej || !schoolId) return
    const h = normalizeHeat(heat)
    setCetakHeatId(h.heatId)
    try {
      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      const jadual = jadualMap[selectedAcara.aceraId || selectedAcara.id] || {}
      const jumlahHeatTotal = heatList.filter(x => x.fasa !== 'final').length
      const pdf = buatStartListPDFUnified({
        acara:     selectedAcara,
        heats:     heatsDenganKelas([h]),
        namaKej:   cfg.tajukUtama || namaKej,
        jadual,
        rekodDNK:  rekodAcara,
        namaSekolahMap,
        kategoriList,
        logoKiri:  cfg.logoKiriBase64  || null,
        logoKanan: cfg.logoKananBase64 || null,
        bibPrefixMap,
        pakaiBib: kejPakaiBib,
        jumlahHeatTotal,
      })
      pdf.save(`StartList_${selectedAcara.aceraId}_${h.heatId}_${Date.now()}.pdf`)
      // Rekod dalam Firestore
      const bil = (heat.bilanganCetak || 0) + 1
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', h.heatId),
        { bilanganCetak: bil, tarikhCetak: serverTimestamp() }
      )
      setHeatList(prev => prev.map(x =>
        (x.heatId || x.id) === h.heatId ? { ...x, bilanganCetak: bil, tarikhCetak: new Date() } : x
      ))
    } catch (e) { alert('Gagal cetak: ' + e.message) }
    finally { setCetakHeatId(null) }
  }

  // ── Cetak Semua Heat (4 Salinan × semua heat) ─────────────────────────────────
  async function cetakSemuaHeat() {
    if (!selectedAcara || heatList.length === 0 || !schoolId) return
    setCetakLoading(true)
    try {
      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      const jadual = jadualMap[selectedAcara.aceraId || selectedAcara.id] || {}
      const normalizedHeats = heatList.map(normalizeHeat)
      const pdf = buatStartListPDFUnified({
        acara:     selectedAcara,
        heats:     heatsDenganKelas(normalizedHeats),
        namaKej:   cfg.tajukUtama || namaKej,
        jadual,
        rekodDNK:  rekodAcara,
        namaSekolahMap,
        kategoriList,
        logoKiri:  cfg.logoKiriBase64  || null,
        logoKanan: cfg.logoKananBase64 || null,
        bibPrefixMap,
        pakaiBib: kejPakaiBib,
      })
      pdf.save(`StartList_${selectedAcara.aceraId}_${Date.now()}.pdf`)
      // Rekod semua heat dalam Firestore
      const batch = writeBatch(db)
      normalizedHeats.forEach(h => {
        batch.update(
          doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', h.heatId),
          { bilanganCetak: (h.bilanganCetak || 0) + 1, tarikhCetak: serverTimestamp() }
        )
      })
      await batch.commit()
      const now = new Date()
      setHeatList(prev => prev.map(h => ({
        ...h, bilanganCetak: (h.bilanganCetak || 0) + 1, tarikhCetak: now,
      })))
    } catch (e) { alert('Gagal cetak: ' + e.message) }
    finally { setCetakLoading(false) }
  }

  // ── Reset Kiraan Cetak — satu heat (superadmin sahaja) ────────────────────────
  async function resetKiraanHeat(heat) {
    if (!['superadmin', 'admin'].includes(userRole)) return
    if (!window.confirm(
      `Reset kiraan cetak untuk ${FASA_LABEL[heat.fasa] || heat.fasa} ${heat.noHeat}?\n\nIni akan set semula kiraan kepada 0.`
    )) return
    try {
      await updateDoc(
        doc(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat', heat.heatId),
        { bilanganCetak: 0, tarikhCetak: null }
      )
      setHeatList(prev => prev.map(h =>
        h.heatId === heat.heatId ? { ...h, bilanganCetak: 0, tarikhCetak: null } : h
      ))
    } catch (e) { alert('Gagal reset: ' + e.message) }
  }

  // ── Cetak Start List — Satu Acara dari tab Hari ───────────────────────────────
  async function cetakAcaraDariHari(acara) {
    const aid = acara.aceraId || acara.id
    setCetakHariLoading(aid)
    try {
      // Fetch heat untuk acara ini
      const heatSnap = await getDocsPelayan(
        query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid))
      )
      const heats = heatSnap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.noHeat ?? 0) - (b.noHeat ?? 0))
      if (heats.length === 0) { alert('Heat belum dijana untuk acara ini.'); return }

      // Logo dari tetapan/home
      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      function imgFmt(b64) {
        if (!b64) return 'PNG'
        if (b64.startsWith('data:image/jpeg') || b64.startsWith('data:image/jpg')) return 'JPEG'
        return 'PNG'
      }

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const W = pdf.internal.pageSize.getWidth()
      const M = 12
      const isPadangAcara = ['padang_lompat', 'padang_balin'].includes(acara.jenisAcara)
      const katLbl = katLabel(acara.kategoriKod, kategoriList)
      const jadual = jadualMap[aid] || {}
      const masa   = jadual.masaMula || '—'
      const lokasi = jadual.lokasi   || '—'
      const tarikhLabel = jadual.tarikhAcara
        ? new Date(jadual.tarikhAcara + 'T00:00:00').toLocaleDateString('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        : '—'
      const peringkatLabel = acara.peringkat === 'saringan_qf' ? 'Suku Akhir'
        : acara.peringkat === 'saringan_sf' ? 'Separuh Akhir'
        : acara.peringkat === 'separuh_akhir' ? 'Separuh Akhir'
        : 'Akhir'

      function buatHeader() {
        let y = 10
        if (cfg.logoKiriBase64) {
          try { pdf.addImage(cfg.logoKiriBase64, imgFmt(cfg.logoKiriBase64), M, y, 18, 18) } catch {}
        }
        if (cfg.logoKananBase64) {
          try { pdf.addImage(cfg.logoKananBase64, imgFmt(cfg.logoKananBase64), W - M - 18, y, 18, 18) } catch {}
        }
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(11)
        pdf.text(cfg.tajukUtama || namaKej || 'Kejohanan Olahraga Antara Murid', W / 2, y + 7, { align: 'center' })
        pdf.setFontSize(9)
        pdf.setFont('helvetica', 'normal')
        pdf.text('START LIST', W / 2, y + 13, { align: 'center' })
        pdf.setFontSize(8)
        pdf.text(tarikhLabel, W / 2, y + 18, { align: 'center' })
        pdf.setDrawColor(0, 51, 153)
        pdf.setLineWidth(0.7)
        pdf.line(M, y + 22, W - M, y + 22)
        return y + 27
      }

      let curY = buatHeader()

      // Bar nama acara
      pdf.setFillColor(0, 51, 153)
      pdf.roundedRect(M, curY, W - M * 2, 9, 1, 1, 'F')
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9)
      pdf.setTextColor(255, 255, 255)
      pdf.text(`${masa}  |  ${acara.namaAcara}`, M + 3, curY + 6)
      pdf.setFontSize(7.5); pdf.setFont('helvetica', 'normal')
      pdf.text(`Kat: ${katLbl}   Peringkat: ${peringkatLabel}   Lokasi: ${lokasi}`, W - M - 3, curY + 6, { align: 'right' })
      pdf.setTextColor(0, 0, 0)
      curY += 12

      // Heat-heat
      for (const heat of heats) {
        const pesertaHeat = [...(heat.peserta || [])].sort((a, b) =>
          isPadangAcara ? (a.giliran ?? 99) - (b.giliran ?? 99) : (a.lorong ?? 99) - (b.lorong ?? 99)
        )
        const estHeight = 8 + pesertaHeat.length * 6 + 4
        if (curY + estHeight > 275) {
          pdf.addPage()
          curY = buatHeader()
          pdf.setFillColor(0, 51, 153)
          pdf.roundedRect(M, curY, W - M * 2, 9, 1, 1, 'F')
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9)
          pdf.setTextColor(255, 255, 255)
          pdf.text(`${masa}  |  ${acara.namaAcara} (sambungan)`, M + 3, curY + 6)
          pdf.setTextColor(0, 0, 0)
          curY += 12
        }

        pdf.setFillColor(230, 235, 255)
        pdf.rect(M, curY, W - M * 2, 6.5, 'F')
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8)
        pdf.setTextColor(0, 51, 153)
        const fasaStr = heat.fasa === 'final' ? 'FINAL' : heat.fasa === 'saringan_qf' ? 'SARINGAN/QF' : heat.fasa === 'saringan_sf' ? 'SARINGAN/SF' : heat.fasa === 'separuh_akhir' ? 'SEPARUH AKHIR' : `HEAT ${heat.noHeat}`
        pdf.text(fasaStr, M + 3, curY + 4.5)
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7)
        pdf.text(`${pesertaHeat.length} peserta`, W - M - 3, curY + 4.5, { align: 'right' })
        pdf.setTextColor(0, 0, 0)
        curY += 7

        let head = isPadangAcara
          ? [['#', 'Nama Atlet', 'Sekolah', 'No. Badan']]
          : [['Lorong', 'Nama Atlet', 'Sekolah', 'No. Badan']]
        let body = pesertaHeat.map(p => [
          isPadangAcara ? (p.giliran ?? '—') : (p.lorong ?? '—'),
          namaDenganKelas(p.namaAtlet || '—', p.noBib),
          namaSekolahMap[p.kodSekolah] || p.kodSekolah || '—',
          p.noBib || '—',
        ])
        if (!PAKAI_BIB) ({ head, body } = buangLajurBib(head, body))
        autoTable(pdf, {
          startY: curY, head, body,
          styles: { fontSize: 7.5, cellPadding: 1.5 },
          headStyles: { fillColor: [200, 210, 240], textColor: [0, 30, 100], fontStyle: 'bold', fontSize: 7.5 },
          columnStyles: { 0: { halign: 'center', cellWidth: 16 }, 3: { halign: 'center', cellWidth: 22 } },
          margin: { left: M, right: M },
          tableLineColor: [200, 210, 240], tableLineWidth: 0.2,
        })
        curY = pdf.lastAutoTable.finalY + 4
      }

      pdf.setFontSize(7); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(150)
      const dicetak = new Date().toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      pdf.text(`Dicetak: ${dicetak}   |   ${heats.length} heat`, M, pdf.internal.pageSize.getHeight() - 6)
      pdf.setTextColor(0)

      pdf.save(`StartList_${aid}_${Date.now()}.pdf`)
    } catch (e) { alert('Gagal cetak: ' + e.message) }
    finally { setCetakHariLoading(null) }
  }

  // ── Cetak Laporan Pengesahan ──────────────────────────────────────────────────
  async function cetakLaporanPengesahan(sekolahRows, totalSahkan) {
    try {
      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      function imgFmt(b64) {
        if (!b64) return 'PNG'
        if (b64.startsWith('data:image/jpeg') || b64.startsWith('data:image/jpg')) return 'JPEG'
        return 'PNG'
      }

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const W = pdf.internal.pageSize.getWidth()
      const M = 14

      // Header
      let y = 10
      if (cfg.logoKiriBase64) { try { pdf.addImage(cfg.logoKiriBase64, imgFmt(cfg.logoKiriBase64), M, y, 18, 18) } catch {} }
      if (cfg.logoKananBase64) { try { pdf.addImage(cfg.logoKananBase64, imgFmt(cfg.logoKananBase64), W - M - 18, y, 18, 18) } catch {} }
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11)
      pdf.text(cfg.tajukUtama || namaKej || 'Kejohanan Olahraga', W / 2, y + 7, { align: 'center' })
      pdf.setFontSize(9); pdf.setFont('helvetica', 'normal')
      pdf.text('LAPORAN PENGESAHAN PENDAFTARAN SEKOLAH', W / 2, y + 14, { align: 'center' })
      pdf.setDrawColor(0, 51, 153); pdf.setLineWidth(0.7)
      pdf.line(M, y + 19, W - M, y + 19)
      y += 24

      // Summary bar
      const dicetak = new Date().toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      pdf.setFontSize(8); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(100)
      pdf.text(`Dicetak: ${dicetak}`, M, y)
      pdf.text(`${totalSahkan} / ${sekolahRows.length} sekolah telah mengesahkan pendaftaran`, W - M, y, { align: 'right' })
      pdf.setTextColor(0)
      y += 6

      // Table
      autoTable(pdf, {
        startY: y,
        head: [['Bil', 'Sekolah', 'Kod', 'Status', 'Tarikh Pengesahan']],
        body: sekolahRows.map((r, i) => [
          i + 1,
          r.nama,
          r.kod,
          r.pg?.disahkan ? 'Disahkan' : 'Belum Sahkan',
          r.pg?.disahkan && r.pg?.tarikhSahkan
            ? new Date(r.pg.tarikhSahkan?.toDate?.() || r.pg.tarikhSahkan).toLocaleString('ms-MY', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '—',
        ]),
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [0, 51, 153], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
        alternateRowStyles: { fillColor: [245, 248, 255] },
        columnStyles: {
          0: { halign: 'center', cellWidth: 10 },
          2: { halign: 'center', cellWidth: 24, font: 'courier', fontSize: 7.5 },
          3: { halign: 'center', cellWidth: 28 },
          4: { cellWidth: 40 },
        },
        didDrawCell: (data) => {
          if (data.column.index === 3 && data.section === 'body') {
            const val = data.cell.raw
            if (val === 'Disahkan') {
              pdf.setTextColor(0, 120, 50)
            } else {
              pdf.setTextColor(180, 100, 0)
            }
          }
        },
        willDrawCell: (data) => {
          if (data.column.index === 3 && data.section === 'body') {
            const val = data.cell.raw
            data.cell.styles.textColor = val === 'Disahkan' ? [0, 120, 50] : [180, 100, 0]
            data.cell.styles.fontStyle = 'bold'
          }
        },
        margin: { left: M, right: M },
        tableLineColor: [200, 210, 240],
        tableLineWidth: 0.2,
      })

      const finalY = pdf.lastAutoTable.finalY + 10
      // Summary box
      pdf.setFillColor(0, 51, 153)
      pdf.roundedRect(M, finalY, W - M * 2, 10, 1, 1, 'F')
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(255)
      pdf.text(`Jumlah: ${totalSahkan} Disahkan  |  ${sekolahRows.length - totalSahkan} Belum Sahkan  |  ${sekolahRows.length} Sekolah Berdaftar`, W / 2, finalY + 6.5, { align: 'center' })
      pdf.setTextColor(0)

      pdf.save(`Pengesahan_Pendaftaran_${Date.now()}.pdf`)
    } catch (e) { alert('Gagal cetak: ' + e.message) }
  }

  // ── Cetak Semua Balapan — Portrait A4 ────────────────────────────────────────
  async function cetakSemuaBalapan() {
    if (!selectedKej) return
    setCetakBalapanLoading(true)
    try {
      const acaraBalapan = acaraList
        .filter(a => a.isAktif !== false && !['padang_lompat', 'padang_balin'].includes(a.jenisAcara))
        .sort((a, b) => (a.noAcara || 0) - (b.noAcara || 0))
      if (acaraBalapan.length === 0) { alert('Tiada acara balapan.'); return }

      const acaraWithHeats = await Promise.all(
        acaraBalapan.map(async a => {
          const aid = a.aceraId || a.id
          const snap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid)))
          return { ...a, heats: snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.noHeat ?? 0) - (b.noHeat ?? 0)), jadual: jadualMap[aid] || {} }
        })
      )
      const acaraAdaHeat = acaraWithHeats.filter(a => a.heats.length > 0)
      if (acaraAdaHeat.length === 0) { alert('Tiada heat dijana untuk mana-mana acara balapan.'); return }

      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      function imgFmt(b64) {
        if (!b64) return 'PNG'
        if (b64.startsWith('data:image/jpeg') || b64.startsWith('data:image/jpg')) return 'JPEG'
        return 'PNG'
      }

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const W = pdf.internal.pageSize.getWidth()
      const M = 12

      function buatHeader() {
        let y = 10
        if (cfg.logoKiriBase64) { try { pdf.addImage(cfg.logoKiriBase64, imgFmt(cfg.logoKiriBase64), M, y, 18, 18) } catch {} }
        if (cfg.logoKananBase64) { try { pdf.addImage(cfg.logoKananBase64, imgFmt(cfg.logoKananBase64), W - M - 18, y, 18, 18) } catch {} }
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11)
        pdf.text(cfg.tajukUtama || namaKej || 'Kejohanan Olahraga Antara Murid', W / 2, y + 7, { align: 'center' })
        pdf.setFontSize(9); pdf.setFont('helvetica', 'normal')
        pdf.text('START LIST — ACARA BALAPAN', W / 2, y + 13, { align: 'center' })
        pdf.setDrawColor(0, 51, 153); pdf.setLineWidth(0.7)
        pdf.line(M, y + 18, W - M, y + 18)
        return y + 23
      }

      let curY = buatHeader()
      let isFirst = true

      for (const a of acaraAdaHeat) {
        const isMassAcara = a.jenisAcara === 'mass_start'
        const katLbl = katLabel(a.kategoriKod, kategoriList)
        const masa   = a.jadual?.masaMula || '—'
        const lokasi = a.jadual?.lokasi   || '—'
        const peringkatLabel = a.peringkat === 'saringan_qf' ? 'Suku Akhir'
          : a.peringkat === 'saringan_sf' ? 'Separuh Akhir'
          : 'Akhir'

        if (!isFirst && curY > 240) { pdf.addPage(); curY = buatHeader() }
        isFirst = false

        pdf.setFillColor(0, 51, 153)
        pdf.roundedRect(M, curY, W - M * 2, 9, 1, 1, 'F')
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(255, 255, 255)
        pdf.text(`${masa}  |  ${a.namaAcara}`, M + 3, curY + 6)
        pdf.setFontSize(7.5); pdf.setFont('helvetica', 'normal')
        pdf.text(`Kat: ${katLbl}   Peringkat: ${peringkatLabel}   Lokasi: ${lokasi}`, W - M - 3, curY + 6, { align: 'right' })
        pdf.setTextColor(0, 0, 0)
        curY += 11

        for (const heat of a.heats) {
          const pesertaHeat = [...(heat.peserta || [])].sort((x, y) =>
            isMassAcara ? (x.giliran ?? 99) - (y.giliran ?? 99) : (x.lorong ?? 99) - (y.lorong ?? 99)
          )
          const estHeight = 8 + pesertaHeat.length * 6 + 4
          if (curY + estHeight > 275) { pdf.addPage(); curY = buatHeader() }

          pdf.setFillColor(230, 235, 255)
          pdf.rect(M, curY, W - M * 2, 6.5, 'F')
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.setTextColor(0, 51, 153)
          const fasaStr = heat.fasa === 'final' ? 'FINAL' : heat.fasa === 'saringan_qf' ? 'SARINGAN/QF' : heat.fasa === 'saringan_sf' ? 'SARINGAN/SF' : heat.fasa === 'separuh_akhir' ? 'SEPARUH AKHIR' : `HEAT ${heat.noHeat}`
          pdf.text(fasaStr, M + 3, curY + 4.5)
          pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7)
          pdf.text(`${pesertaHeat.length} peserta`, W - M - 3, curY + 4.5, { align: 'right' })
          pdf.setTextColor(0, 0, 0)
          curY += 7

          let head = isMassAcara
            ? [['#', 'Nama Atlet', 'Sekolah', 'No. Badan']]
            : [['Lorong', 'Nama Atlet', 'Sekolah', 'No. Badan']]
          let body = pesertaHeat.map(p => [
            isMassAcara ? (p.giliran ?? '—') : (p.lorong ?? '—'),
            namaDenganKelas(p.namaAtlet || '—', p.noBib),
            namaSekolahMap[p.kodSekolah] || p.kodSekolah || '—',
            p.noBib || '—',
          ])
          if (!PAKAI_BIB) ({ head, body } = buangLajurBib(head, body))
          autoTable(pdf, {
            startY: curY, head, body,
            styles: { fontSize: 7.5, cellPadding: 1.5 },
            headStyles: { fillColor: [200, 210, 240], textColor: [0, 30, 100], fontStyle: 'bold', fontSize: 7.5 },
            columnStyles: { 0: { halign: 'center', cellWidth: 16 }, 3: { halign: 'center', cellWidth: 22 } },
            margin: { left: M, right: M },
            tableLineColor: [200, 210, 240], tableLineWidth: 0.2,
          })
          curY = pdf.lastAutoTable.finalY + 4
        }
        curY += 3
      }

      const dicetak = new Date().toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      pdf.setFontSize(7); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(150)
      pdf.text(`Dicetak: ${dicetak}   |   ${acaraAdaHeat.length} acara balapan`, M, pdf.internal.pageSize.getHeight() - 6)
      pdf.setTextColor(0)
      pdf.save(`StartList_Balapan_${Date.now()}.pdf`)
    } catch (e) { alert('Gagal cetak balapan: ' + e.message) }
    finally { setCetakBalapanLoading(false) }
  }

  // ── Cetak Semua Padang — Landscape A4 ────────────────────────────────────────
  async function cetakSemuaPadang() {
    if (!selectedKej) return
    setCetakPadangLoading(true)
    try {
      const acaraPadang = acaraList
        .filter(a => a.isAktif !== false && ['padang_lompat', 'padang_balin'].includes(a.jenisAcara))
        .sort((a, b) => (a.noAcara || 0) - (b.noAcara || 0))
      if (acaraPadang.length === 0) { showToast('Tiada acara padang.', 'err'); return }

      const acaraWithHeats = await Promise.all(
        acaraPadang.map(async a => {
          const aid = a.aceraId || a.id
          const snap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', selectedKej, 'heat'), where('aceraId', '==', aid)))
          return { ...a, heats: snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.noHeat ?? 0) - (b.noHeat ?? 0)), jadual: jadualMap[aid] || {} }
        })
      )
      const acaraAdaHeat = acaraWithHeats.filter(a => a.heats.length > 0)
      if (acaraAdaHeat.length === 0) { showToast('Tiada heat dijana untuk mana-mana acara padang.', 'err'); return }

      const cfgSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      const cfg = cfgSnap.exists() ? cfgSnap.data() : {}
      function imgFmt(b64) {
        if (!b64) return 'PNG'
        if (b64.startsWith('data:image/jpeg') || b64.startsWith('data:image/jpg')) return 'JPEG'
        return 'PNG'
      }

      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      const W = pdf.internal.pageSize.getWidth()   // 297
      const H = pdf.internal.pageSize.getHeight()  // 210
      const M = 12

      function buatHeader() {
        let y = 10
        if (cfg.logoKiriBase64) { try { pdf.addImage(cfg.logoKiriBase64, imgFmt(cfg.logoKiriBase64), M, y, 18, 18) } catch {} }
        if (cfg.logoKananBase64) { try { pdf.addImage(cfg.logoKananBase64, imgFmt(cfg.logoKananBase64), W - M - 18, y, 18, 18) } catch {} }
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12)
        pdf.text(cfg.tajukUtama || namaKej || 'Kejohanan Olahraga Antara Murid', W / 2, y + 7, { align: 'center' })
        pdf.setFontSize(9); pdf.setFont('helvetica', 'normal')
        pdf.text('START LIST — ACARA PADANG', W / 2, y + 14, { align: 'center' })
        pdf.setDrawColor(0, 51, 153); pdf.setLineWidth(0.7)
        pdf.line(M, y + 19, W - M, y + 19)
        return y + 24
      }

      let curY = buatHeader()
      let isFirst = true

      for (const a of acaraAdaHeat) {
        const katLbl = katLabel(a.kategoriKod, kategoriList)
        const masa   = a.jadual?.masaMula || '—'
        const lokasi = a.jadual?.lokasi   || '—'
        const peringkatLabel = a.peringkat === 'saringan_qf' ? 'Suku Akhir'
          : a.peringkat === 'saringan_sf' ? 'Separuh Akhir'
          : 'Akhir'

        if (!isFirst && curY > H - 30) { pdf.addPage(); curY = buatHeader() }
        isFirst = false

        pdf.setFillColor(0, 51, 153)
        pdf.roundedRect(M, curY, W - M * 2, 9, 1, 1, 'F')
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(255, 255, 255)
        pdf.text(`${masa}  |  ${a.namaAcara}`, M + 3, curY + 6)
        pdf.setFontSize(7.5); pdf.setFont('helvetica', 'normal')
        pdf.text(`Kat: ${katLbl}   Peringkat: ${peringkatLabel}   Lokasi: ${lokasi}`, W - M - 3, curY + 6, { align: 'right' })
        pdf.setTextColor(0, 0, 0)
        curY += 11

        for (const heat of a.heats) {
          const pesertaHeat = [...(heat.peserta || [])].sort((x, y) => (x.giliran ?? 99) - (y.giliran ?? 99))
          const estHeight = 8 + pesertaHeat.length * 6 + 4
          if (curY + estHeight > H - 15) { pdf.addPage(); curY = buatHeader() }

          pdf.setFillColor(230, 235, 255)
          pdf.rect(M, curY, W - M * 2, 6.5, 'F')
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.setTextColor(0, 51, 153)
          const fasaStr = heat.fasa === 'final' ? 'FINAL' : heat.fasa === 'saringan_qf' ? 'SARINGAN/QF' : heat.fasa === 'saringan_sf' ? 'SARINGAN/SF' : heat.fasa === 'separuh_akhir' ? 'SEPARUH AKHIR' : `HEAT ${heat.noHeat}`
          pdf.text(fasaStr, M + 3, curY + 4.5)
          pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7)
          pdf.text(`${pesertaHeat.length} peserta`, W - M - 3, curY + 4.5, { align: 'right' })
          pdf.setTextColor(0, 0, 0)
          curY += 7

          let head = [['Giliran', 'Nama Atlet', 'Sekolah', 'No. Badan', 'Cubaan 1', 'Cubaan 2', 'Cubaan 3', 'Terbaik']]
          let body = pesertaHeat.map(p => [
            p.giliran ?? '—',
            namaDenganKelas(p.namaAtlet || '—', p.noBib),
            namaSekolahMap[p.kodSekolah] || p.kodSekolah || '—',
            p.noBib || '—',
            '', '', '', '',
          ])
          let colStyles = {
            0: { halign: 'center', cellWidth: 18 },
            3: { halign: 'center', cellWidth: 20 },
            4: { halign: 'center', cellWidth: 26 },
            5: { halign: 'center', cellWidth: 26 },
            6: { halign: 'center', cellWidth: 26 },
            7: { halign: 'center', cellWidth: 26 },
          }
          if (!PAKAI_BIB) ({ head, body, colStyles } = buangLajurBib(head, body, colStyles))
          autoTable(pdf, {
            startY: curY, head, body,
            styles: { fontSize: 7.5, cellPadding: 2, minCellHeight: 10 },
            headStyles: { fillColor: [200, 210, 240], textColor: [0, 30, 100], fontStyle: 'bold', fontSize: 7.5, halign: 'center' },
            columnStyles: colStyles,
            margin: { left: M, right: M },
            tableLineColor: [80, 80, 80], tableLineWidth: 0.4,
          })
          curY = pdf.lastAutoTable.finalY + 4
        }
        curY += 3
      }

      const dicetak = new Date().toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      pdf.setFontSize(7); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(150)
      pdf.text(`Dicetak: ${dicetak}   |   ${acaraAdaHeat.length} acara padang`, M, H - 6)
      pdf.setTextColor(0)
      pdf.save(`StartList_Padang_${Date.now()}.pdf`)
    } catch (e) { showToast('Gagal cetak padang: ' + e.message, 'err') }
    finally { setCetakPadangLoading(false) }
  }

  // Acara filtered
  const katList = [...new Set(acaraList.map(a => a.kategoriKod))].sort()
  const jenisShort = {lorong:'Lorong',mass_start:'Mass',padang_lompat:'Lompat',padang_balin:'Balin',relay:'Relay'}
  const acaraFiltered = acaraList.filter(a => {
    if (a.isAktif === false) return false
    if (filterKat !== 'semua' && a.kategoriKod !== filterKat) return false
    if (filterJenis !== 'semua' && a.jenisAcara !== filterJenis) return false
    if (searchNo.trim()) {
      const q = searchNo.trim()
      const matchNo   = String(a.noAcara || '').includes(q)
      const matchNama = (a.namaAcara || '').toLowerCase().includes(q.toLowerCase())
      if (!matchNo && !matchNama) return false
    }
    return true
  })

  const isPadang = selectedAcara && ['padang_lompat','padang_balin'].includes(selectedAcara.jenisAcara)
  const isMass   = selectedAcara?.jenisAcara === 'mass_start'
  const isRelay  = selectedAcara?.jenisAcara === 'relay'

  // ── Derived: Heat → Final gate ────────────────────────────────────────────
  const isSukuAkhirAcara    = selectedAcara?.peringkat === 'saringan_qf'
  const isSeparuhAkhirAcara = selectedAcara?.peringkat === 'separuh_akhir'
  const isSaringanSF        = selectedAcara?.peringkat === 'saringan_sf'
  const heatPhaseHeats = heatList.filter(h => h.fasa === 'heat' || h.fasa === 'saringan_qf' || h.fasa === 'saringan_sf' || h.fasa === 'separuh_akhir')
  // Semua acara yang jana final ke acara lain: semak finalDijanaKe (bukan heat fasa:'final' dalam heatList sendiri)
  const finalExists    = (isSukuAkhirAcara || isSeparuhAkhirAcara || isSaringanSF)
    ? !!(selectedAcara?.finalDijanaKe)
    : heatList.some(h => h.fasa === 'final')
  const allHeatRasmi   = heatPhaseHeats.length > 0 &&
    heatPhaseHeats.every(h => ['rasmi', 'diterima'].includes(h.statusKeputusan))
  const canJanaFinal   = canEdit && allHeatRasmi && !finalExists

  // ── Derived: Jana Final dari final acara view ──────────────────────────────
  const isFinalAcara        = !!(selectedAcara?.parentAcaraId)
  const sarPhaseHeats       = saringanHeats.filter(h => h.fasa === 'heat' || h.fasa === 'saringan_qf' || h.fasa === 'saringan_sf')
  const sarAllRasmi         = sarPhaseHeats.length > 0 &&
    sarPhaseHeats.every(h => ['rasmi', 'diterima'].includes(h.statusKeputusan))
  const canJanaFinalFromFinal = canEdit && isFinalAcara && heatList.length === 0 && sarAllRasmi

  return (
    <div className="p-5 max-w-6xl mx-auto space-y-4">

      {toastMsg && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl shadow-lg text-sm font-semibold pointer-events-none transition-all ${
          toastType === 'ok' ? 'bg-teal-600 text-white' : 'bg-red-600 text-white'
        }`}>{toastMsg}</div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-gray-900">Start List</h1>
          <p className="text-xs text-gray-400 mt-0.5">
            {canEdit ? 'Jana heat, assign lorong/giliran, export PDF' : 'Paparan susunan heat dan lorong atlet'}
          </p>
          {namaKej && <p className="text-xs font-semibold text-[#003399] mt-0.5">{namaKej}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!canEdit && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg">
              <svg className="w-3.5 h-3.5 text-amber-600" fill="currentColor" viewBox="0 0 20 20">
                <path d="M10 12a2 2 0 100-4 2 2 0 000 4z"/>
                <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd"/>
              </svg>
              <span className="text-[10px] font-bold text-amber-700">Paparan Sahaja</span>
            </div>
          )}
          {selectedKej && acaraList.length > 0 && (
            <div className="flex rounded-xl border border-gray-200 overflow-hidden">
              <button onClick={() => setViewMode('acara')}
                className={`px-3 py-2 text-[10px] font-bold transition-colors ${viewMode==='acara'?'bg-[#003399] text-white':'bg-white text-gray-600 hover:bg-gray-50'}`}>
                Acara
              </button>
              <button onClick={() => setViewMode('status')}
                className={`px-3 py-2 text-[10px] font-bold transition-colors border-l border-gray-200 ${viewMode==='status'?'bg-[#003399] text-white':'bg-white text-gray-600 hover:bg-gray-50'}`}>
                Status
              </button>
              <button onClick={() => setViewMode('hari')}
                className={`px-3 py-2 text-[10px] font-bold transition-colors border-l border-gray-200 ${viewMode==='hari'?'bg-[#003399] text-white':'bg-white text-gray-600 hover:bg-gray-50'}`}>
                Hari
              </button>
            </div>
          )}
          {canEdit && selectedKej && acaraList.length > 0 && (
            <>
              <button
                onClick={() => setResetAllConfirm(true)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold border border-red-200 text-red-600 bg-white rounded-xl hover:bg-red-50 transition-colors">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                Reset Semua
              </button>
              <button
                onClick={() => setModal({ type: 'janaSemua' })}
                className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#003399] text-white rounded-xl hover:bg-[#002288] transition-colors shadow-sm">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Jana Semua Heat
              </button>
            </>
          )}
        </div>
      </div>

      {/* Status muat — elak "Tiada acara." palsu bila rangkaian perlahan / gagal */}
      {muatAcara === 'memuat' && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm py-12 text-center">
          <div className="w-6 h-6 mx-auto mb-3 border-2 border-[#003399] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500 font-semibold">Memuatkan acara…</p>
          <p className="text-[11px] text-gray-400 mt-1">Jika lambat, semak sambungan internet.</p>
        </div>
      )}
      {muatAcara === 'ralat' && (
        <div className="bg-red-50 rounded-xl border border-red-200 py-10 text-center">
          <p className="text-sm font-semibold text-red-700">Gagal memuatkan acara.</p>
          <p className="text-[11px] text-red-500 mt-1">Semak sambungan internet, kemudian cuba lagi.</p>
          <button onClick={() => setMuatTick(t => t + 1)}
            className="mt-3 px-4 py-2 text-xs font-bold bg-[#003399] text-white rounded-xl hover:bg-[#002288] transition-colors">
            Cuba Lagi
          </button>
        </div>
      )}
      {muatAcara === 'siap' && !selectedKej && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm py-12 text-center">
          <p className="text-sm text-gray-400">Tiada kejohanan aktif.</p>
        </div>
      )}

      {muatAcara === 'siap' && selectedKej && viewMode === 'status' && (() => {
        // ── Status Panel ──────────────────────────────────────────────────────
        const acaraAktif = acaraList.filter(a => a.isAktif !== false)
        const totalAcara = acaraAktif.length
        const sudahJana  = acaraAktif.filter(a => (heatCountMap[a.aceraId || a.id] || 0) > 0).length
        const adaPeserta = acaraAktif.filter(a => (pesertaCountMap[a.aceraId || a.id] || 0) > 0).length
        const belumJana  = acaraAktif.filter(a =>
          (pesertaCountMap[a.aceraId || a.id] || 0) > 0 &&
          (heatCountMap[a.aceraId || a.id] || 0) === 0
        ).length

        // Filter by searchNo (shared with acara panel)
        const acaraCarian = searchNo.trim()
          ? acaraAktif.filter(a => {
              const q = searchNo.trim()
              return String(a.noAcara || '').includes(q) ||
                     (a.namaAcara || '').toLowerCase().includes(q.toLowerCase())
            })
          : acaraAktif

        // Group by kategoriKod
        const byKat = {}
        acaraCarian.forEach(a => {
          const k = a.kategoriKod || '?'
          if (!byKat[k]) byKat[k] = []
          byKat[k].push(a)
        })
        const katKeys = Object.keys(byKat).sort()

        function statusBadge(aceraId) {
          const peserta = pesertaCountMap[aceraId] || 0
          const heat    = heatCountMap[aceraId]    || 0
          if (peserta === 0) return <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">Tiada Peserta</span>
          if (heat === 0)    return <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">Belum Jana</span>
          return <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700">✓ {heat} Heat</span>
        }

        // Peta: noAcara → finalAcara (untuk pair Saringan↔Final)
        const finalByParent = {}
        acaraCarian.forEach(a => {
          if (a.parentAcaraId) finalByParent[String(a.parentAcaraId)] = a
        })

        return (
          <div className="space-y-4">
            {/* Search bar */}
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 111 11a6 6 0 0116 0z"/>
              </svg>
              <input
                type="text"
                placeholder="Cari no. acara atau nama… (cth: 101, 200m)"
                value={searchNo}
                onChange={e => setSearchNo(e.target.value)}
                className="w-full pl-10 pr-10 py-2.5 text-sm border border-gray-200 rounded-xl bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399]"
              />
              {searchNo && (
                <button onClick={() => setSearchNo('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-lg leading-none">
                  ×
                </button>
              )}
            </div>
            {searchNo.trim() && (
              <p className="text-xs text-[#003399] font-semibold -mt-2">
                {acaraCarian.length} acara ditemui untuk "{searchNo.trim()}"
              </p>
            )}
            {/* Summary cards */}
            <div className="grid grid-cols-4 gap-3">
              {[
                { label: 'Jumlah Acara',  val: totalAcara, cls: 'bg-white border-gray-100 text-gray-800' },
                { label: 'Ada Peserta',   val: adaPeserta, cls: 'bg-blue-50 border-blue-100 text-blue-800' },
                { label: 'Sudah Jana',    val: sudahJana,  cls: 'bg-green-50 border-green-100 text-green-800' },
                { label: 'Belum Jana',    val: belumJana,  cls: belumJana>0?'bg-amber-50 border-amber-200 text-amber-800':'bg-white border-gray-100 text-gray-400' },
              ].map(c => (
                <div key={c.label} className={`rounded-xl border shadow-sm p-3 text-center ${c.cls}`}>
                  <p className="text-2xl font-black">{c.val}</p>
                  <p className="text-[10px] font-semibold mt-0.5 opacity-70">{c.label}</p>
                </div>
              ))}
            </div>

            {/* Progress bar + Reset Semua */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-gray-700">Kemajuan Jana Start List</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {adaPeserta > 0 ? Math.round(sudahJana/adaPeserta*100) : 0}% siap · {totalAcara - adaPeserta} acara tiada peserta
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <p className="text-xs font-bold text-[#003399]">{sudahJana} / {adaPeserta} acara</p>
                  {canEdit && sudahJana > 0 && (
                    <button
                      onClick={() => setResetAllConfirm(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-colors">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      Reset Semua Heat
                    </button>
                  )}
                </div>
              </div>
              <div className="w-full bg-gray-100 rounded-full h-2.5">
                <div
                  className="bg-[#003399] h-2.5 rounded-full transition-all"
                  style={{ width: adaPeserta > 0 ? `${Math.round(sudahJana/adaPeserta*100)}%` : '0%' }}
                />
              </div>
            </div>

            {/* Cetak Start List — Bulk Buttons */}
            {acaraList.length > 0 && (
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-3">
                <div>
                  <p className="text-xs font-bold text-gray-700">Cetak Start List Semua Acara</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">PDF satu fail — hanya acara yang heat sudah dijana</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={cetakSemuaBalapan}
                    disabled={cetakBalapanLoading || cetakPadangLoading}
                    className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#003399] text-white rounded-xl hover:bg-[#002288] disabled:opacity-50 transition-colors shadow-sm">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                    </svg>
                    {cetakBalapanLoading ? 'Menjana PDF…' : 'Cetak Semua Balapan (Portrait)'}
                  </button>
                  <button
                    onClick={cetakSemuaPadang}
                    disabled={cetakBalapanLoading || cetakPadangLoading}
                    className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-teal-700 text-white rounded-xl hover:bg-teal-800 disabled:opacity-50 transition-colors shadow-sm">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                    </svg>
                    {cetakPadangLoading ? 'Menjana PDF…' : 'Cetak Semua Padang (Landscape)'}
                  </button>
                </div>
              </div>
            )}

            {/* Cetak Start List by Hari */}
            {(() => {
              const tarikhUnik = [...new Set(
                acaraList
                  .filter(a => jadualMap[a.aceraId || a.id]?.tarikhAcara)
                  .map(a => jadualMap[a.aceraId || a.id].tarikhAcara)
              )].sort()
              if (tarikhUnik.length === 0) return null
              return (
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <p className="text-xs font-bold text-gray-700">Cetak Start List Ikut Hari</p>
                      <p className="text-[10px] text-gray-400 mt-0.5">PDF ikut hari — hanya acara yang heat sudah dijana</p>
                    </div>
                    <div className="relative" data-cetak-menu>
                      <button
                        onClick={() => setCetakDropdown(v => !v)}
                        disabled={cetakLoading}
                        className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#003399] text-white rounded-xl hover:bg-[#002288] disabled:opacity-50 transition-colors shadow-sm">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                        </svg>
                        {cetakLoading ? 'Menjana PDF…' : 'Cetak Start List'}
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                      {cetakDropdown && (
                        <div className="absolute right-0 mt-1 z-20 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden min-w-[200px]">
                          {tarikhUnik.map(t => {
                            const label = new Date(t + 'T00:00:00').toLocaleDateString('ms-MY', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
                            const bilanganAcara = acaraList.filter(a => (jadualMap[a.aceraId || a.id]?.tarikhAcara || '') === t).length
                            return (
                              <button key={t} onClick={() => cetakStartListByHari(t)}
                                className="w-full text-left px-4 py-2.5 text-xs hover:bg-blue-50 transition-colors border-b border-gray-50 last:border-0">
                                <p className="font-bold text-gray-800">{label}</p>
                                <p className="text-[10px] text-gray-400 mt-0.5">{bilanganAcara} acara</p>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* ── Status Pengesahan Sekolah ── */}
            {sekolahDaftarSet.size > 0 && (() => {
              // Semua sekolah yang ada pendaftaran, sort: sudah sahkan dulu
              const sekolahRows = [...sekolahDaftarSet]
                .map(kod => ({
                  kod,
                  nama: sekolahList.find(s => s.kodSekolah === kod)?.namaSekolah || kod,
                  pg: pengesahanMap[kod] || null,
                }))
                .sort((a, b) => {
                  const aS = a.pg?.disahkan ? 1 : 0
                  const bS = b.pg?.disahkan ? 1 : 0
                  return bS - aS || a.nama.localeCompare(b.nama, 'ms')
                })
              const totalSahkan = sekolahRows.filter(r => r.pg?.disahkan).length
              const total = sekolahRows.length
              return (
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-gray-800">Pengesahan Pendaftaran Sekolah</p>
                      <p className="text-[10px] text-gray-400 mt-0.5">{totalSahkan} / {total} sekolah telah sahkan</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {totalSahkan === total && total > 0
                        ? <span className="text-[9px] font-bold px-2 py-1 bg-green-100 text-green-700 rounded-full">Semua disahkan ✓</span>
                        : <span className="text-[9px] font-bold px-2 py-1 bg-amber-100 text-amber-700 rounded-full">{total - totalSahkan} belum sahkan</span>
                      }
                      <button
                        onClick={() => cetakLaporanPengesahan(sekolahRows, totalSahkan)}
                        title="Cetak laporan pengesahan"
                        className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 transition-colors">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                        </svg>
                        PDF
                      </button>
                    </div>
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100">
                        <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">Sekolah</th>
                        <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase w-28">Status</th>
                        <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">Tarikh Sahkan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {sekolahRows.map(({ kod, nama, pg }) => {
                        const tarikhStr = pg?.tarikhSahkan
                          ? new Date(pg.tarikhSahkan?.toDate?.() || pg.tarikhSahkan).toLocaleString('ms-MY', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                          : '—'
                        return (
                          <tr key={kod} className="hover:bg-gray-50 transition-colors">
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-gray-800 text-[10px]">{nama}</p>
                              <p className="font-mono text-gray-400 text-[9px]">{kod}</p>
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {pg?.disahkan
                                ? <span className="text-[9px] font-bold px-2 py-0.5 bg-green-100 text-green-700 rounded-full">✓ Disahkan</span>
                                : <span className="text-[9px] font-bold px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">Belum Sahkan</span>
                              }
                            </td>
                            <td className="px-3 py-2.5 text-[10px] text-gray-500">{pg?.disahkan ? tarikhStr : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            })()}

            {/* Table per kategori */}
            {katKeys.map(kat => (
              <div key={kat} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 bg-[#003399] flex items-center gap-2">
                  <span className="text-xs font-black text-white">Kategori {katLabel(kat, kategoriList)}</span>
                  <span className="text-[10px] text-blue-200">{byKat[kat].length} acara</span>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-50 bg-gray-50">
                      <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase w-10">No</th>
                      <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">Acara</th>
                      <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase w-8">J</th>
                      <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase w-16">Peserta</th>
                      <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase w-14">Heat</th>
                      <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase w-28">Status</th>
                      <th className="px-3 py-2 w-14"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                    // Sort: saringan dulu, kemudian final-nya tepat di bawah
                    const sorted = [...byKat[kat]].sort((a, b) => (a.noAcara || 0) - (b.noAcara || 0))
                    const rendered = []
                    const shownFinals = new Set()
                    sorted.forEach(a => {
                      if (a.parentAcaraId) return // final — render bersama saringan
                      rendered.push(a)
                      // Jika ini saringan, tambah final-nya tepat selepas
                      const noStr = String(a.noAcara || '')
                      const linkedFinal = finalByParent[noStr]
                      if (linkedFinal && !shownFinals.has(linkedFinal.aceraId)) {
                        rendered.push(linkedFinal)
                        shownFinals.add(linkedFinal.aceraId)
                      }
                    })
                    // Tambah final yang belum ditunjuk (tiada saringan pasangan)
                    sorted.forEach(a => {
                      if (a.parentAcaraId && !shownFinals.has(a.aceraId)) rendered.push(a)
                    })
                    return rendered.map(a => {
                      const aid      = a.aceraId || a.id
                      const peserta  = pesertaCountMap[aid] || 0
                      const heat     = heatCountMap[aid] || 0
                      const isFinal  = !!a.parentAcaraId
                      const bl       = a.bilanganLorong || kejDefaultLorong
                      const isPadangA = ['padang_lompat','padang_balin'].includes(a.jenisAcara)
                      const isMassA   = a.jenisAcara === 'mass_start'

                      // Fasa prediction
                      let fasaPredEl = null
                      if (!isPadangA && !isMassA && peserta > 0 && a.peringkat !== 'akhir') {
                        const f = tentukanFasa(peserta, bl)
                        const fpLabel = f === 'terus_final' ? '1 heat (Terus Final)'
                          : f === 'heat_final' ? 'Heat → Final'
                          : 'Saringan → Heat → Final'
                        const fpCls = f === 'terus_final' ? 'text-green-600'
                          : f === 'heat_final' ? 'text-blue-600' : 'text-amber-600'
                        fasaPredEl = <span className={`text-[8px] font-semibold ${fpCls}`}>{fpLabel}</span>
                      }

                      // Peringkat badge
                      let pBadge
                      if (['saringan_qf','saringan_sf'].includes(a.peringkat)) {
                        pBadge = <span className="text-[8px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">SARINGAN</span>
                      } else if (a.parentAcaraId) {
                        pBadge = <span className="text-[8px] font-black px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">FINAL</span>
                      } else {
                        pBadge = <span className="text-[8px] font-black px-2 py-0.5 rounded-full bg-green-100 text-green-800 border border-green-200">TERUS FINAL</span>
                      }

                      return (
                        <tr key={aid} className={`border-t border-gray-50 hover:bg-blue-50/30 transition-colors ${isFinal ? 'bg-purple-50/20' : ''}`}>
                          <td className={`py-2.5 text-[10px] font-mono text-gray-400 ${isFinal ? 'pl-6' : 'pl-3'}`}>
                            {isFinal ? '└' : ''}{a.noAcara || '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              {pBadge}
                              <p className="font-semibold text-gray-800 text-xs">{a.namaAcara}</p>
                            </div>
                            {fasaPredEl && <div className="mt-0.5 ml-0.5">{fasaPredEl}</div>}
                            {a.parentAcaraId && (
                              <p className="text-[8px] text-purple-400 mt-0.5">← Saringan #{a.parentAcaraId}</p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center font-black text-[10px]">
                            <span className={a.jantina==='L'?'text-blue-600':'text-pink-600'}>{a.jantina}</span>
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-gray-700">
                            {peserta > 0 ? peserta : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-3 py-2.5 text-center font-bold text-[#003399]">
                            {heat > 0 ? heat : <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-3 py-2.5 text-center">{statusBadge(aid)}</td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {canEdit && heat > 0 && (
                                <button
                                  onClick={() => handleResetHeatAcara(a)}
                                  disabled={resetingAceraId === aid}
                                  title="Padam heat — perlu kebenaran superadmin jika ada keputusan"
                                  className="text-[9px] font-bold px-2 py-1 rounded-lg border border-red-200 text-red-500 hover:bg-red-50 disabled:opacity-40 transition-colors">
                                  {resetingAceraId === aid ? '…' : 'Reset'}
                                </button>
                              )}
                              {canEdit && peserta > 0 && (
                                <button
                                  onClick={() => setQuickJanaAcara(a)}
                                  className={`text-[9px] font-bold px-2.5 py-1 rounded-lg transition-colors shadow-sm ${
                                    heat > 0
                                      ? 'border border-amber-300 text-amber-700 hover:bg-amber-50'
                                      : 'bg-[#003399] text-white hover:bg-[#002288]'
                                  }`}>
                                  {heat > 0 ? 'Jana Semula' : 'Jana Heat'}
                                </button>
                              )}
                              <button
                                onClick={() => { setSelectedAcara(a); setViewMode('acara') }}
                                className="text-[9px] font-bold text-[#003399] hover:underline px-1">
                                Lihat →
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  })()}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )
      })()}

      {/* ── Tab Hari ──────────────────────────────────────────────────────────── */}
      {muatAcara === 'siap' && selectedKej && viewMode === 'hari' && (() => {
        const TBA = '__tba__' // tab maya untuk acara tanpa tarikh
        // Kumpul semua tarikh unik dari acara aktif; acara tanpa tarikh → TBA
        const tarikhSet = new Set()
        let adaTanpaTarikh = false
        acaraList.forEach(a => {
          if (a.isAktif === false) return
          const t = jadualMap[a.aceraId || a.id]?.tarikhAcara || ''
          if (t) tarikhSet.add(t)
          else adaTanpaTarikh = true
        })
        // Tarikh sebenar dulu (sorted), tab "Belum Set" sentiasa di hujung
        const tarikhList = [...tarikhSet].sort()
        const hariTabs = adaTanpaTarikh ? [...tarikhList, TBA] : tarikhList

        // Auto-pilih hari pertama jika belum ada pilihan
        const hariAktif = selectedHari && hariTabs.includes(selectedHari)
          ? selectedHari
          : hariTabs[0] || null

        // Acara untuk hari yang dipilih, sort by masaMula → noAcara
        const acaraHari = acaraList
          .filter(a => {
            if (a.isAktif === false) return false
            const t = jadualMap[a.aceraId || a.id]?.tarikhAcara || ''
            return hariAktif === TBA ? !t : t === hariAktif
          })
          .sort((a, b) => {
            const mA = jadualMap[a.aceraId || a.id]?.masaMula || '99:99'
            const mB = jadualMap[b.aceraId || b.id]?.masaMula || '99:99'
            if (mA !== mB) return mA.localeCompare(mB)
            return (a.noAcara || 0) - (b.noAcara || 0)
          })

        return (
          <div className="space-y-4">
            {hariTabs.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm py-12 text-center">
                <p className="text-sm text-gray-400">Tiada acara. Tambah acara dalam menu <b>Acara &amp; Jadual</b>.</p>
              </div>
            ) : (
              <>
                {/* Sub-tab hari */}
                <div className="flex flex-wrap gap-2">
                  {hariTabs.map((t, idx) => {
                    const isTba = t === TBA
                    const label = isTba
                      ? 'Belum Set Tarikh'
                      : new Date(t + 'T00:00:00').toLocaleDateString('ms-MY', { weekday: 'short', day: 'numeric', month: 'short' })
                    const isActive = t === hariAktif
                    return (
                      <button key={t} onClick={() => setSelectedHari(t)}
                        className={`px-3 py-1.5 text-[10px] font-bold rounded-lg border transition-colors ${
                          isActive ? 'bg-[#003399] text-white border-[#003399]'
                          : isTba ? 'bg-white text-amber-600 border-amber-300 border-dashed hover:border-amber-400'
                          : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
                        }`}>
                        {isTba ? '⚠ Belum Set Tarikh' : `Hari ${idx + 1} — ${label}`}
                      </button>
                    )
                  })}
                </div>

                {/* Jadual acara hari dipilih */}
                {hariAktif && (() => {
                  const isTba = hariAktif === TBA
                  const tarikhPapar = isTba
                    ? 'Acara Belum Set Tarikh'
                    : new Date(hariAktif + 'T00:00:00').toLocaleDateString('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
                  return (
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-gray-800">{tarikhPapar}</p>
                          <p className="text-[10px] text-gray-400 mt-0.5">
                            {isTba
                              ? `${acaraHari.length} acara — isi tarikh dalam menu Acara & Jadual`
                              : `${acaraHari.length} acara dijadualkan`}
                          </p>
                        </div>
                        {!isTba && (
                          <button
                            onClick={() => cetakStartListByHari(hariAktif)}
                            disabled={cetakLoading}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 disabled:opacity-50 transition-colors">
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                            {cetakLoading ? 'Mencetak…' : 'Cetak Semua Hari Ini'}
                          </button>
                        )}
                      </div>

                      {acaraHari.length === 0 ? (
                        <div className="py-10 text-center">
                          <p className="text-xs text-gray-400">Tiada acara dijadualkan pada hari ini.</p>
                        </div>
                      ) : (
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="bg-gray-50 border-b border-gray-100">
                              <th className="px-3 py-2.5 text-left font-bold text-gray-500 text-[10px] uppercase tracking-wide w-12">No.</th>
                              <th className="px-3 py-2.5 text-left font-bold text-gray-500 text-[10px] uppercase tracking-wide">Acara</th>
                              <th className="px-3 py-2.5 text-center font-bold text-gray-500 text-[10px] uppercase tracking-wide w-10">J</th>
                              <th className="px-3 py-2.5 text-center font-bold text-gray-500 text-[10px] uppercase tracking-wide w-16">Peserta</th>
                              <th className="px-3 py-2.5 text-center font-bold text-gray-500 text-[10px] uppercase tracking-wide w-24">Status</th>
                              <th className="px-3 py-2.5 text-center font-bold text-gray-500 text-[10px] uppercase tracking-wide w-14">Cetak</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-50">
                            {acaraHari.map(a => {
                              const aid = a.aceraId || a.id
                              const heat = heatCountMap[aid] || 0
                              const peserta = pesertaCountMap[aid] || 0
                              const masa = jadualMap[aid]?.masaMula || '—'
                              const peringkatBadge = ['saringan_qf','saringan_sf'].includes(a.peringkat)
                                ? <span className="ml-1 text-[8px] font-bold px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-full">Saringan</span>
                                : a.parentAcaraId
                                ? <span className="ml-1 text-[8px] font-bold px-1.5 py-0.5 bg-purple-100 text-purple-700 rounded-full">Final</span>
                                : <span className="ml-1 text-[8px] font-bold px-1.5 py-0.5 bg-green-100 text-green-700 rounded-full">T.Final</span>

                              // Status
                              let statusEl
                              if (heat > 0) {
                                statusEl = (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 bg-green-100 text-green-700 rounded-full">
                                    <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
                                    Dijana ({heat})
                                  </span>
                                )
                              } else if (peserta > 0) {
                                statusEl = <span className="text-[9px] font-bold px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">Belum Jana</span>
                              } else {
                                statusEl = <span className="text-[9px] font-bold px-2 py-0.5 bg-gray-100 text-gray-400 rounded-full">Tiada Peserta</span>
                              }

                              const isExpanded = expandedHariAid === aid
                              const hariHeats  = hariHeatMap[aid] || []
                              const isLoadingH = hariHeatLoading === aid

                              return (
                                <>
                                <tr key={aid} className={`hover:bg-gray-50 transition-colors ${isExpanded ? 'bg-blue-50/40' : ''}`}>
                                  <td className="px-3 py-2.5">
                                    <div className="font-black text-[#003399] text-xs">{a.noAcara || '—'}</div>
                                    <div className="text-[9px] text-gray-400 font-mono mt-0.5">{masa}</div>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <div className="flex items-center flex-wrap gap-0.5">
                                      <span className="font-semibold text-gray-800">{a.namaAcara}</span>
                                      {peringkatBadge}
                                    </div>
                                    <div className="text-[9px] text-gray-400 mt-0.5">{katLabel(a.kategoriKod, kategoriList)}</div>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">
                                    <span className={`text-[10px] font-black ${a.jantina === 'L' ? 'text-blue-600' : 'text-pink-600'}`}>{a.jantina}</span>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">
                                    <span className="text-xs font-bold text-gray-700">{peserta > 0 ? peserta : <span className="text-gray-300">—</span>}</span>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">{statusEl}</td>
                                  <td className="px-3 py-2.5 text-center">
                                    {heat > 0 ? (
                                      <button
                                        onClick={() => toggleExpandHari(a)}
                                        title={isExpanded ? 'Tutup' : 'Tunjuk heat & cetak'}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[9px] font-bold rounded-lg border transition-colors ${
                                          isExpanded
                                            ? 'bg-[#003399] text-white border-[#003399]'
                                            : 'border-[#003399] text-[#003399] hover:bg-blue-50'
                                        }`}>
                                        {isLoadingH ? '…' : (() => {
                                          const totalCetak = hariHeats.reduce((s, h) => s + (h.bilanganCetak || 0), 0)
                                          const sudahCetak = hariHeats.length > 0 && totalCetak > 0
                                          return (
                                            <span className="flex items-center gap-1">
                                              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                                              {heat} Heat
                                              {hariHeats.length > 0 && (
                                                sudahCetak
                                                  ? <span className={`ml-0.5 text-[8px] font-black px-1 py-0.5 rounded ${isExpanded ? 'bg-white/20 text-white' : 'bg-green-100 text-green-700'}`}>✓{totalCetak}</span>
                                                  : <span className={`ml-0.5 text-[8px] px-1 py-0.5 rounded ${isExpanded ? 'bg-white/20 text-white/70' : 'bg-gray-100 text-gray-400'}`}>○</span>
                                              )}
                                              {isExpanded ? '▲' : '▼'}
                                            </span>
                                          )
                                        })()}
                                      </button>
                                    ) : (
                                      <span className="text-gray-200">—</span>
                                    )}
                                  </td>
                                </tr>
                                {/* Expand: senarai heat dengan per-heat cetak */}
                                {isExpanded && (
                                  <tr key={`${aid}_expand`}>
                                    <td colSpan={6} className="px-4 pb-3 pt-0 bg-blue-50/30">
                                      {isLoadingH ? (
                                        <p className="text-[10px] text-gray-400 py-2">Memuatkan heat…</p>
                                      ) : hariHeats.length === 0 ? (
                                        <p className="text-[10px] text-gray-400 py-2">Tiada heat.</p>
                                      ) : (
                                        <div className="space-y-1.5 pt-1">
                                          {hariHeats.map(heat => (
                                            <div key={heat.heatId} className="flex items-center justify-between gap-3 bg-white rounded-lg border border-gray-100 px-3 py-2">
                                              <div className="flex items-center gap-2">
                                                <FasaBadge fasa={heat.fasa} />
                                                <span className="text-[10px] font-bold text-gray-700">{FASA_LABEL[heat.fasa]||heat.fasa} {heat.noHeat}</span>
                                                <span className="text-[9px] text-gray-400">{(heat.peserta||[]).length} peserta</span>
                                              </div>
                                              <div className="flex items-center gap-2">
                                                {(heat.bilanganCetak || 0) > 0 ? (
                                                  <span className="text-[9px] font-bold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full">
                                                    ✓ {heat.bilanganCetak}× — {formatTarikhCetak(heat.tarikhCetak) || '—'}
                                                  </span>
                                                ) : (
                                                  <span className="text-[9px] text-gray-400">○ Belum dicetak</span>
                                                )}
                                                {['superadmin', 'admin'].includes(userRole) && (heat.bilanganCetak || 0) > 0 && (
                                                  <button
                                                    onClick={() => resetKiraanHariHeat(a, heat)}
                                                    title="Reset kiraan cetak"
                                                    className="text-[10px] text-gray-400 hover:text-red-500 font-bold transition-colors">
                                                    ↺
                                                  </button>
                                                )}
                                                <button
                                                  onClick={() => cetakHeatDariHari(a, heat)}
                                                  disabled={cetakHeatId === `${aid}:${heat.heatId}`}
                                                  className="flex items-center gap-1 px-2.5 py-1 text-[9px] font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 disabled:opacity-50 transition-colors">
                                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                                                  {cetakHeatId === `${aid}:${heat.heatId}` ? 'Mencetak…' : 'Cetak'}
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )}
                                </>
                              )
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )
                })()}
              </>
            )}
          </div>
        )
      })()}

      {muatAcara === 'siap' && selectedKej && viewMode === 'acara' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

          {/* ── Kiri: Senarai Acara ── */}
          <div className="space-y-3">
            {/* Search by no acara */}
            <div className="relative">
              <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 111 11a6 6 0 0116 0z"/>
              </svg>
              <input
                type="text"
                placeholder="Cari no. acara atau nama… (cth: 101)"
                value={searchNo}
                onChange={e => setSearchNo(e.target.value)}
                className="w-full pl-8 pr-8 py-2 text-xs border border-gray-200 rounded-lg bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399]"
              />
              {searchNo && (
                <button onClick={() => setSearchNo('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-base leading-none">
                  ×
                </button>
              )}
            </div>
            {/* Filter kat */}
            <div className="flex flex-wrap gap-1.5">
              {['semua', ...katList].map(k => (
                <button key={k} onClick={() => setFilterKat(k)}
                  className={`px-2.5 py-1 text-[10px] font-bold rounded-lg border transition-colors ${filterKat===k?'bg-[#003399] text-white border-[#003399]':'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}>
                  {k==='semua'?'Semua':`Kat ${katLabel(k, kategoriList)}`}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['semua','lorong','mass_start','padang_lompat','padang_balin','relay'].map(j => (
                <button key={j} onClick={() => setFilterJenis(j)}
                  className={`px-2.5 py-1 text-[10px] font-semibold rounded-lg border transition-colors ${filterJenis===j?'bg-[#003399] text-white border-[#003399]':'bg-white text-gray-500 border-gray-200 hover:border-gray-300'}`}>
                  {j==='semua'?'Semua':jenisShort[j]}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              {acaraFiltered.map(a => {
                const isSelected = selectedAcara?.aceraId === a.aceraId
                const aid        = a.aceraId || a.id
                const heatCount  = heatCountMap[aid] ?? 0
                const pesertaCount = pesertaCountMap[aid] ?? 0
                const bl         = a.bilanganLorong || kejDefaultLorong
                const isPadangA  = ['padang_lompat','padang_balin'].includes(a.jenisAcara)
                const isMassA    = a.jenisAcara === 'mass_start'

                // Peringkat badge
                let peringkatBadge
                if (a.peringkat === 'saringan_qf') {
                  peringkatBadge = <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 shrink-0">QF</span>
                } else if (a.peringkat === 'saringan_sf') {
                  peringkatBadge = <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-700 shrink-0">SF</span>
                } else if (a.peringkat === 'separuh_akhir') {
                  peringkatBadge = <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 shrink-0">SF</span>
                } else if (a.parentAcaraId) {
                  peringkatBadge = <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 shrink-0">FINAL</span>
                } else {
                  peringkatBadge = <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-green-100 text-green-700 shrink-0">T.FINAL</span>
                }

                // Fasa prediction (hanya untuk lorong)
                let fasaPred = null
                if (!isPadangA && !isMassA && pesertaCount > 0) {
                  const f = tentukanFasa(pesertaCount, bl)
                  fasaPred = f === 'terus_final'     ? `${pesertaCount} peserta → 1 heat`
                           : f === 'heat_final'      ? `${pesertaCount} peserta → Heat → Final`
                           : `${pesertaCount} peserta → Saringan → Final`
                }

                // Heat status badge
                let heatBadge = null
                if (heatCount > 0) {
                  const hasFinal = isSelected ? heatList.some(h => h.fasa === 'final') : false
                  heatBadge = (
                    <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                      hasFinal ? 'bg-purple-100 text-purple-700' : 'bg-green-100 text-green-700'
                    }`}>
                      {heatCount} heat{hasFinal ? ' + Final' : ''}
                    </span>
                  )
                }

                return (
                  <button key={aid}
                    onClick={() => setSelectedAcara(a)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all ${
                      isSelected ? 'border-[#003399] bg-blue-50 shadow-sm' : 'border-gray-100 bg-white hover:border-gray-300'
                    }`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {peringkatBadge}
                          <p className="text-xs font-bold text-gray-800 truncate">{a.namaAcara}</p>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="text-[9px] font-bold text-[#003399]">{katLabel(a.kategoriKod, kategoriList)}</span>
                          <span className={`text-[9px] font-black ${a.jantina==='L'?'text-blue-600':'text-pink-600'}`}>{a.jantina}</span>
                          <span className="text-[9px] text-gray-400">{jenisShort[a.jenisAcara]}</span>
                          {fasaPred && <span className="text-[9px] text-gray-400 italic">{fasaPred}</span>}
                        </div>
                      </div>
                      {heatBadge}
                    </div>
                  </button>
                )
              })}
              {acaraFiltered.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-4">
                  {searchNo.trim() ? `Tiada acara untuk "${searchNo.trim()}"` : 'Tiada acara.'}
                </p>
              )}
            </div>
          </div>

          {/* ── Kanan: Detail Heat ── */}
          <div className="lg:col-span-2 space-y-3">
            {!selectedAcara ? (
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm py-16 text-center">
                <p className="text-sm text-gray-400">Pilih acara di sebelah kiri</p>
              </div>
            ) : (
              <>
                {/* Acara header */}
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-gray-800">{selectedAcara.namaAcara}</h2>
                      <p className="text-[10px] font-mono text-gray-400 mt-0.5">{selectedAcara.aceraId}</p>
                      <div className="flex gap-2 mt-2">
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-blue-50 text-blue-700 rounded-full">
                          {selectedAcara.jenisAcara === 'relay'
                            ? `${new Set(pesertaList.map(p => p.kodSekolah).filter(Boolean)).size} pasukan berdaftar (${pesertaList.length} atlet)`
                            : isFinalAcara && heatList.length > 0
                              ? `${heatList.reduce((s, h) => s + (h.peserta || []).length, 0)} finalis`
                              : `${pesertaList.length} peserta berdaftar`}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 bg-purple-50 text-purple-700 rounded-full">{heatList.length} heat</span>
                      </div>
                      {selectedAcara.terusFinalAuto && (
                        <p className="mt-2 text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                          ⚡ Terus Final — peserta tak cukup, tiada saringan
                          {(selectedAcara.finalDibatalkan || []).map(f => (
                            <span key={f.noAcara} className="block">Final #{f.noAcara}{f.masa ? ` (${f.masa})` : ''} dibatalkan — maklumkan PP/juruhebah jika perlu</span>
                          ))}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2 flex-wrap justify-end items-center">
                      {/* View-only badge untuk bukan admin */}
                      {!canEdit && (
                        <span className="text-[10px] font-bold px-2.5 py-1 bg-amber-50 border border-amber-200 text-amber-700 rounded-lg">
                          Paparan Sahaja
                        </span>
                      )}
                      {/* Cetak Semua Heat — tunjuk bila ada heat (admin & pencatat) */}
                      {heatList.length > 0 && (
                        <button onClick={cetakSemuaHeat}
                          disabled={cetakLoading || cetakHeatId !== null}
                          className="flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 disabled:opacity-50 transition-colors">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                          {cetakLoading ? 'Mencetak…' : 'Cetak Semua Heat'}
                        </button>
                      )}
                      {/* Reset — admin, ada heat */}
                      {canEdit && heatList.length > 0 && (
                        <button onClick={handlePadamSemuaHeat}
                          className="px-3 py-2 text-[10px] font-bold border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-colors">
                          Reset
                        </button>
                      )}
                      {/* Jana Heat — sentiasa nampak untuk admin, disabled bila tiada peserta */}
                      {canEdit && (
                        <button onClick={() => setModal({ type: 'generate' })}
                          disabled={pesertaList.length === 0}
                          className="flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                          {heatList.length > 0 ? 'Jana Semula' : 'Jana Heat'}
                        </button>
                      )}
                      {/* Butang Jana Final — muncul bila semua heat RASMI & tiada final lagi */}
                      {canJanaFinal && (
                        <button
                          onClick={() => setModal({ type: 'janaFinal' })}
                          className="flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors shadow-sm">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          {isSukuAkhirAcara ? 'Jana SF' : 'Jana Final'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* ── Rekod Acara ── */}
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 flex items-center gap-2">
                    <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
                    </svg>
                    <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Rekod Acara</p>
                  </div>

                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="border-b border-gray-100 bg-gray-50/50">
                        <th className="px-4 py-1.5 text-left font-bold text-gray-400 w-24">Rekod</th>
                        <th className="px-3 py-1.5 text-center font-bold text-gray-400 w-14">Tahun</th>
                        <th className="px-3 py-1.5 text-center font-bold text-gray-400 w-20">Masa/Jarak</th>
                        <th className="px-3 py-1.5 text-left font-bold text-gray-400">Nama</th>
                        <th className="px-3 py-1.5 text-left font-bold text-gray-400">Catatan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { key: 'D', label: 'Daerah',      cls: 'text-gray-600' },
                        { key: 'N', label: 'Negeri',      cls: 'text-indigo-700' },
                        { key: 'K', label: 'Kebangsaan',  cls: 'text-red-700' },
                      ].map(({ key, label, cls }) => {
                        const r = rekodAcara[key]
                        return (
                          <tr key={key} className="border-b border-gray-50 last:border-0">
                            <td className={`px-4 py-2 font-bold ${cls}`}>{label}</td>
                            <td className="px-3 py-2 text-center text-gray-500">{r ? tahunRekod(r.tarikhRekod) : '—'}</td>
                            <td className="px-3 py-2 text-center font-mono font-semibold text-gray-700">{r ? formatPrestasiRekod(r.prestasi, r.unit) : '—'}</td>
                            <td className="px-3 py-2 text-gray-700">{r ? (r.namaAtlet || '—') : '—'}</td>
                            <td className="px-3 py-2 text-gray-400">{r ? lokasiRekod(r) : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Banner: Semua heat RASMI — sedia jana Final */}
                {canJanaFinal && (
                  <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-purple-600 text-lg">🏁</span>
                      <div>
                        <p className="text-xs font-bold text-purple-800">Semua Heat RASMI</p>
                        <p className="text-[10px] text-purple-500">
                          {heatPhaseHeats.length} heat selesai · Sedia pilih finalis dan jana {isSukuAkhirAcara ? 'Separuh Akhir' : 'heat Final'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setModal({ type: 'janaFinal' })}
                      className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors shrink-0">
                      {isSukuAkhirAcara ? 'Jana SF →' : 'Jana Final →'}
                    </button>
                  </div>
                )}

                {/* Banner: Final acara — jana dari sini */}
                {canJanaFinalFromFinal && (
                  <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-purple-600 text-lg">🏁</span>
                      <div>
                        <p className="text-xs font-bold text-purple-800">Final Belum Dijana</p>
                        <p className="text-[10px] text-purple-500">
                          Saringan #{saringanAcara?.noAcara} · {sarPhaseHeats.length} heat rasmi · Sedia jana final
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setModal({ type: 'janaFinal', fromFinal: true })}
                      className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors shrink-0">
                      Jana Final →
                    </button>
                  </div>
                )}

                {/* Banner: Final sudah wujud */}
                {finalExists && (
                  <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-2.5 flex items-center gap-2">
                    <span className="text-green-600">✓</span>
                    <p className="text-xs font-semibold text-green-700">Heat Final sudah dijana.</p>
                  </div>
                )}

                {/* Peserta belum ada heat */}
                {pesertaList.length === 0 && !(isFinalAcara && heatList.length > 0) && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center">
                    <p className="text-sm font-semibold text-amber-800">Tiada peserta berdaftar untuk acara ini.</p>
                    <p className="text-xs text-amber-600 mt-1">Daftar atlet dahulu dalam modul Pendaftaran Atlet.</p>
                  </div>
                )}

                {/* Loading */}
                {loading && (
                  <div className="py-8 text-center text-sm text-gray-400">Memuatkan…</div>
                )}

                {/* Heat cards */}
                {!loading && heatList.map(heat => {
                  const sortedPeserta = [...(heat.peserta||[])].sort((a,b) =>
                    isPadang||isMass ? a.giliran-b.giliran : a.lorong-b.lorong
                  )
                  return (
                    <div key={heat.heatId} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                      {/* Heat header — sama layout KOAM */}
                      <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <FasaBadge fasa={heat.fasa} />
                          <span className="text-xs font-bold text-gray-700">
                            {heat.fasa === 'final' ? 'Final'
                              : heat.fasa === 'saringan_qf' ? `Heat / Saringan QF ${heat.noHeat}`
                              : heat.fasa === 'saringan_sf' ? `Heat / Saringan SF ${heat.noHeat}`
                              : heat.fasa === 'separuh_akhir' ? `Separuh Akhir ${heat.noHeat}`
                              : `Heat / Saringan ${heat.noHeat}`}
                          </span>
                          <span className="text-[9px] text-gray-400">· {sortedPeserta.length} {isRelay ? 'pasukan' : 'atlet'}</span>
                          <StatusBadge status={heat.status} />
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Badge kiraan cetak */}
                          {(heat.bilanganCetak || 0) > 0 ? (
                            <span className="flex items-center gap-1 text-[9px] font-bold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full">
                              ✓ {heat.bilanganCetak}× dicetak
                            </span>
                          ) : (
                            <span className="text-[9px] text-gray-400">Belum dicetak</span>
                          )}
                          {/* Reset kiraan — superadmin & admin */}
                          {['superadmin', 'admin'].includes(userRole) && (heat.bilanganCetak || 0) > 0 && (
                            <button onClick={() => resetKiraanHeat(heat)} title="Reset kiraan cetak"
                              className="text-[10px] text-gray-400 hover:text-red-500 transition-colors font-bold">↺</button>
                          )}
                          {/* Cetak heat ini */}
                          <button onClick={() => cetakSatuHeat(heat)}
                            disabled={cetakHeatId === heat.heatId || cetakLoading}
                            className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold border border-[#003399] text-[#003399] rounded-lg hover:bg-blue-50 disabled:opacity-50 transition-colors">
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                            {cetakHeatId === heat.heatId ? 'Mencetak…' : 'Cetak'}
                          </button>
                          {/* Edit lorong */}
                          {canEdit && (
                            <button onClick={() => setModal({ type: 'editlorong', heat })}
                              className="px-3 py-1.5 text-[10px] font-bold border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 transition-colors">
                              Edit {isPadang||isMass?'Giliran':'Lorong'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Peserta table */}
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-gray-50 bg-white">
                              <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase w-14">
                                {isPadang||isMass ? 'Gil' : 'Lorong'}
                              </th>
                              {isRelay ? (
                                <>
                                  <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">Sekolah (Pasukan)</th>
                                  <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase">Ahli</th>
                                </>
                              ) : (
                                <>
                                  {PAKAI_BIB && <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">BIB</th>}
                                  <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">Nama Atlet</th>
                                  <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase">Sekolah</th>
                                </>
                              )}
                              <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase">Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sortedPeserta.map((p, idx) => isRelay ? (
                              <tr key={p.kodSekolah || idx} className="border-b border-gray-50 hover:bg-gray-50/50">
                                <td className="px-3 py-2 text-center font-black text-purple-700 text-sm">{p.lorong}</td>
                                <td className="px-3 py-2 font-semibold text-gray-800">
                                  {namaSekolahMap[p.kodSekolah] || p.kodSekolah}
                                </td>
                                <td className="px-3 py-2 text-center text-gray-500">
                                  {(p.ahliPasukan||[]).length} atlet
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                    p.status === 'belum' ? 'bg-gray-100 text-gray-400' :
                                    p.status === 'DNS'   ? 'bg-red-100 text-red-600' :
                                    p.status === 'DQ'    ? 'bg-red-100 text-red-700' :
                                    'bg-green-100 text-green-700'
                                  }`}>{p.status === 'belum' ? '—' : p.status}</span>
                                </td>
                              </tr>
                            ) : (
                              <tr key={p.noBib || idx} className="border-b border-gray-50 hover:bg-gray-50/50">
                                <td className="px-3 py-2 text-center font-black text-[#003399] text-sm">
                                  {isPadang||isMass ? p.giliran : p.lorong}
                                </td>
                                {PAKAI_BIB && <td className="px-3 py-2 font-mono font-bold text-gray-700">{p.noBib}</td>}
                                <td className="px-3 py-2 font-semibold text-gray-800">{p.namaAtlet}</td>
                                <td className="px-3 py-2 text-gray-500">{namaSekolahMap[p.kodSekolah] || p.namaSekolah || p.kodSekolah}</td>
                                <td className="px-3 py-2 text-center">
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                    p.status === 'belum' ? 'bg-gray-100 text-gray-400' :
                                    p.status === 'DNS'   ? 'bg-red-100 text-red-600' :
                                    p.status === 'DQ'    ? 'bg-red-100 text-red-700' :
                                    'bg-green-100 text-green-700'
                                  }`}>{p.status === 'belum' ? '—' : p.status}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )
                })}

                {/* Empty state */}
                {!loading && heatList.length === 0 && pesertaList.length > 0 && (
                  <div className="bg-white rounded-xl border border-dashed border-gray-300 shadow-sm py-10 text-center">
                    <p className="text-sm text-gray-500 font-semibold">Start List belum dijana.</p>
                    <p className="text-xs text-gray-400 mt-1">Klik "Jana Heat" untuk assign lorong/giliran secara automatik.</p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Quick Jana Modal — dari Status Panel */}
      {quickJanaAcara && selectedKej && (
        <QuickJanaModal
          acara={quickJanaAcara}
          kejohananId={selectedKej}
          schoolId={schoolId}
          atletBibMap={atletBibMap}
          namaSekolahMap={namaSekolahMap}
          kejDefaultLorong={kejDefaultLorong}
          kategoriList={kategoriList}
          onTerusFinal={terapTerusFinal}
          onClose={() => setQuickJanaAcara(null)}
          onDone={() => { setHeatCountTick(t => t + 1); setQuickJanaAcara(null) }}
        />
      )}

      {/* Modals */}
      {modal?.type === 'janaSemua' && selectedKej && (
        <JanaSemuaModal
          kejohananId={selectedKej}
          acaraList={acaraList}
          kategoriList={kategoriList}
          namaSekolahMap={namaSekolahMap}
          atletBibMap={atletBibMap}
          schoolId={schoolId}
          defaultLorong={kejDefaultLorong}
          onTerusFinal={terapTerusFinal}
          onClose={() => setModal(null)}
          onDone={fetchAcaraData}
        />
      )}
      {modal?.type === 'generate' && selectedAcara && (
        <GenerateModal
          acara={{ ...selectedAcara, _kejohananId: selectedKej }}
          peserta={pesertaList}
          onClose={() => setModal(null)}
          onGenerated={fetchAcaraData}
          onTerusFinal={terapTerusFinal}
          sekolahMap={namaSekolahMap}
          atletBibMap={atletBibMap}
          schoolId={schoolId}
          kejDefaultLorong={kejDefaultLorong}
        />
      )}
      {modal?.type === 'editlorong' && selectedAcara && (
        <EditLorongModal
          heat={modal.heat}
          acara={selectedAcara}
          kejohananId={selectedKej}
          onClose={() => setModal(null)}
          onSaved={fetchAcaraData}
          sekolahMap={namaSekolahMap}
          schoolId={schoolId}
        />
      )}
      {modal?.type === 'janaFinal' && selectedAcara && (
        <JanaFinalModal
          acara={{ ...(modal.fromFinal && saringanAcara ? saringanAcara : selectedAcara), _kejohananId: selectedKej }}
          heatList={modal.fromFinal ? saringanHeats : heatList}
          kejohananId={selectedKej}
          onClose={() => setModal(null)}
          onGenerated={fetchAcaraData}
          sekolahMap={namaSekolahMap}
          acaraList={acaraList}
          atletBibMap={atletBibMap}
          schoolId={schoolId}
          kejDefaultLorong={kejDefaultLorong}
        />
      )}

      {/* Modal: Konfirmasi Reset Semua Heat */}
      {resetAllConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <h2 className="text-sm font-bold text-gray-800">Reset Semua Start List?</h2>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  Tindakan ini akan memadamkan <strong>semua heat</strong> bagi semua acara dalam kejohanan ini.
                  Pengurus Pasukan akan boleh mendaftar/edit/buang peserta semula.
                </p>
                <div className="mt-2 px-3 py-2 bg-red-50 border border-red-200 rounded-lg">
                  <p className="text-[10px] text-red-700 font-semibold">
                    {acaraList.filter(a => a.isAktif !== false && (heatCountMap[a.aceraId || a.id] || 0) > 0).length} acara akan di-reset.
                    Tindakan ini tidak boleh dibatalkan.
                  </p>
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setResetAllConfirm(false)} disabled={resetingAll}
                className="flex-1 px-3 py-2 text-xs font-semibold border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50">
                Batal
              </button>
              <button onClick={handleResetSemuaHeat} disabled={resetingAll}
                className="flex-1 px-3 py-2 text-xs font-bold bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50">
                {resetingAll ? 'Memproses…' : 'Ya, Reset Semua'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
