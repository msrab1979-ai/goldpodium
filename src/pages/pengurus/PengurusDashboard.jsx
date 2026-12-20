/**
 * PengurusDashboard — /pengurus/dashboard
 *
 * Dua tab:
 *  Tab 1 — Urus Atlet    : CRUD master atlet + import Excel
 *  Tab 2 — Daftar Acara  : Daftar atlet ke acara (dengan 8-gate validation)
 *
 * GP Multi-tenant:
 *  atlet      → tenants/{schoolId}/atlet/{idAtlet}       (idAtlet = noKP data lama / atletId)
 *  pendaftaran → tenants/{schoolId}/kejohanan/{kejId}/pendaftaran/{idAtlet}
 *  acara       → tenants/{schoolId}/kejohanan/{kejId}/acara/{id}
 *  kategori    → tenants/{schoolId}/kejohanan/{kejId}/kategori/{id}
 *  sekolah     → tenants/{schoolId}/sekolah/{kodSekolah}
 *  counter     → tenants/{schoolId}/pendaftaran_counter/{kejId}_{kodSekolah}
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import {
  collection, getDocs, doc, setDoc, updateDoc, deleteDoc,
  serverTimestamp, query, where, getDoc, writeBatch, runTransaction,
} from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../context/AuthContext'
import { withPortalView } from '../../hooks/useSchoolId'
import { validasiPendaftaran } from '../../utils/validasiPendaftaran'
import { idAtlet, samaIdAtlet, medanIdAtlet, tarikhDariTahun, paparTarikhLahir } from '../../utils/atletIdUtils'
import { bacaPakaiNoKP, tempahIdMurid } from '../../utils/tetapanMurid'
import { kiraKategori, senaraiKategoriLayak, padanJantina, warnaBadgeKategori } from '../../utils/kategoriUtils'
import { acaraIsKumpulan, hadRelay, sahSaizPasukan, teksSaizPasukan, semakKuotaJantina, teksKuotaJantina } from '../../utils/hadAcaraUtils'
import { bibSeterusnya, prefixBib } from '../../utils/bibUtils'
import { tempahBib, semakBibBertindih, mesejBibBertindih } from '../../utils/bibTempah'
import { getDocsPelayan, pastiPelayan } from '../../utils/bacaPelayan'
import { kemasKelas, semakKelasUmur, bacaKelasStandard, senaraiStandard, kelasSah, mesejKelasTiada } from '../../utils/kelasUtils'
import { acaraDikunci, atletDikunci } from '../../utils/kunciMurid'
import { buangLajurBib } from '../../utils/startListPdfUtils'
import { bacaModTenant, MOD_RUMAH } from '../../utils/modTenant'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

// ─── Konstanta ────────────────────────────────────────────────────────────────

const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm ' +
  'focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399] bg-gray-50'

// ─── Helpers ──────────────────────────────────────────────────────────────────

// kiraKategori / senaraiKategoriLayak / padanJantina — lihat utils/kategoriUtils.js

// Kejohanan tidak pakai BIB (kej.pakaiBib === false) — BIB disorok di semua paparan PP.
// Diset oleh komponen utama; noBib KEKAL kunci dalaman.
let PAKAI_BIB = true

// Kira kuota Gate 1 dari data tempatan (pendaftaranList + acaraList + kategoriList).
// Tiada Firestore call — guna data yang dah diload dalam state.
// Logik sama dengan gate1_hadAcaraAtlet: acaraIsKumpulan (relay lama tanpa isIndividu = kumpulan).
// Return: { penuh: bool, semasa: number, had: number, namaAcara: string[] }
function kiraKuotaAtletLocal(idMurid, isAcaraBaruIndividu, tarikhLahir, jantina, tahunKej, pendaftaranList, allAcaraList, kategoriList) {
  const katAtlet = kiraKategori(tarikhLahir, jantina, tahunKej, kategoriList)
  if (!katAtlet) return { penuh: false, semasa: 0, had: 0, namaAcara: [] }

  const katObj = kategoriList.find(k => (k.kod || k.id) === katAtlet)
  const hadIndividu = katObj?.hadAcaraIndividu ?? 3
  const hadBeregu   = katObj?.hadAcaraBeregu   ?? 2
  const had = isAcaraBaruIndividu ? hadIndividu : hadBeregu

  const pendAtlet = pendaftaranList.filter(p => idAtlet(p) === idMurid)
  const semuaAcaraIds = pendAtlet.flatMap(p => p.acaraIds || [])

  let bilanganIndividu = 0
  let bilanganBeregu   = 0
  const namaIndividu = []
  const namaBeregu   = []

  semuaAcaraIds.forEach(id => {
    const acaraDoc = allAcaraList.find(a => a.id === id)
    if (!acaraDoc) return
    if (acaraIsKumpulan(acaraDoc)) {
      bilanganBeregu++
      namaBeregu.push(acaraDoc.namaAcara || id)
    } else {
      bilanganIndividu++
      namaIndividu.push(acaraDoc.namaAcara || id)
    }
  })

  const semasa = isAcaraBaruIndividu ? bilanganIndividu : bilanganBeregu
  const namaAcara = isAcaraBaruIndividu ? namaIndividu : namaBeregu
  return { penuh: semasa >= had, semasa, had, namaAcara }
}

function formatNoKP(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 12)
  if (digits.length < 12) return null
  return `${digits.slice(0,6)}-${digits.slice(6,8)}-${digits.slice(8)}`
}

function autoTarikhLahir(noKP12) {
  const yy = parseInt(noKP12.slice(0,2), 10)
  const mm = parseInt(noKP12.slice(2,4), 10)
  const dd = parseInt(noKP12.slice(4,6), 10)
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  const curYY = new Date().getFullYear() % 100
  const year  = (yy <= curYY ? 2000 : 1900) + yy
  return `${year}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`
}

function autoJantina(noKP12) {
  const lastDigit = parseInt(noKP12.slice(11), 10)
  return lastDigit % 2 === 0 ? 'P' : 'L'
}

function formatDeadlineMY(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  if (isNaN(d)) return isoStr
  return d.toLocaleString('ms-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  })
}

// ─── Download Template: Atlet ─────────────────────────────────────────────────

async function downloadTemplateAtlet(bibPrefix = '', bibFormat = 3) {
  const XLSX = await import('xlsx')
  const wb  = XLSX.utils.book_new()
  const p   = bibPrefix || 'XXX'
  const fmt = n => p + String(n).padStart(bibFormat, '0')
  const headers = ['noKP (12 digit)', 'nama', 'noBib', 'kelas']
  const examples = [
    ['120115-12-0001', 'Ahmad bin Ali',    fmt(1), '4 INTEL'],
    ['130220-14-0002', 'Siti binti Bakar', fmt(2), '5 BESTARI'],
    ['140305-16-0003', 'Raju a/l Muthu',   fmt(3), '6 CERDIK'],
  ]
  const ws = XLSX.utils.aoa_to_sheet([headers, ...examples])
  ws['!cols'] = [{ wch:20 }, { wch:35 }, { wch:12 }, { wch:14 }]
  XLSX.utils.book_append_sheet(wb, ws, 'ATLET')

  const panduan = [
    ['PANDUAN PENGISIAN TEMPLAT ATLET — GOLD PODIUM'],
    [''],
    ['Kolum', 'Wajib', 'Penerangan'],
    ['noKP (12 digit)', 'Ya', 'No. Kad Pengenalan — 12 digit (boleh ada sempang atau tidak)'],
    ['nama',            'Ya', 'Nama penuh atlet seperti dalam kad pengenalan'],
    ['noBib',           'Ya', `No. Badan atlet — contoh: ${fmt(1)}, ${fmt(2)}, ${fmt(3)}`],
    ['kelas',           'Pilihan', 'Kelas murid — contoh: 4 INTEL (wajib untuk Sukan Tahunan rumah sukan)'],
    [''],
    ['AUTO-DETECT dari No. KP (tidak perlu isi):', '', ''],
    ['Jantina',      '(auto)', 'Digit terakhir No. KP — ganjil = Lelaki, genap = Perempuan'],
    ['Tarikh Lahir', '(auto)', '6 digit pertama No. KP (YYMMDD) → auto tukar ke YYYY-MM-DD'],
    [''],
    ['NOTA:', 'Baris pertama adalah HEADER — jangan padam atau ubah.', ''],
    ['', 'Fail boleh disimpan semula sebagai .xlsx atau .csv.', ''],
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(panduan)
  ws2['!cols'] = [{ wch:22 }, { wch:65 }, { wch:5 }]
  XLSX.utils.book_append_sheet(wb, ws2, 'PANDUAN')

  XLSX.writeFile(wb, 'template_atlet_gp.xlsx')
}

// ─── Download Template: Daftar Acara ─────────────────────────────────────────

async function downloadTemplateDaftar(bibPrefix = '', bibFormat = 3, acaraList = []) {
  const XLSX = await import('xlsx')
  const wb  = XLSX.utils.book_new()
  const p   = bibPrefix || 'XXX'
  const fmt = n => p + String(n).padStart(bibFormat, '0')

  const headers = ['noBib', 'noKP', 'noAcara']
  const examples = [
    [fmt(1), '120115-12-0001', '101'],
    [fmt(2), '130220-14-0002', '102'],
    [fmt(3), '140305-16-0003', '101'],
  ]
  const ws = XLSX.utils.aoa_to_sheet([headers, ...examples])
  ws['!cols'] = [{ wch: 12 }, { wch: 20 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, ws, 'DAFTAR')

  if (acaraList.length > 0) {
    const aHdrs = ['noAcara', 'namaAcara', 'kategori', 'jantina']
    const aRows = acaraList
      .filter(a => a.isAktif !== false && !a.parentAcaraId)
      .sort((a, b) => (Number(a.noAcara) || 0) - (Number(b.noAcara) || 0))
      .map(a => [a.noAcara, a.namaAcara, a.kategoriKod, a.jantina === 'L' ? 'Lelaki' : a.jantina === 'P' ? 'Perempuan' : a.jantina])
    const ws2 = XLSX.utils.aoa_to_sheet([aHdrs, ...aRows])
    ws2['!cols'] = [{ wch: 10 }, { wch: 40 }, { wch: 10 }, { wch: 10 }]
    XLSX.utils.book_append_sheet(wb, ws2, 'SENARAI ACARA')
  }

  const panduan = [
    ['PANDUAN IMPORT DAFTAR ACARA — GOLD PODIUM'],
    [''],
    ['Kolum', 'Wajib', 'Penerangan'],
    ['noBib',   'Ya', `No. Badan — mesti bermula dengan prefix "${p}" (cth: ${fmt(1)}, ${fmt(2)})`],
    ['noKP',    'Ya', 'No. Kad Pengenalan — 12 digit (boleh ada sempang atau tidak)'],
    ['noAcara', 'Ya', 'No. Acara — rujuk sheet "SENARAI ACARA" (cth: 101, 102, 201)'],
    [''],
    ['NOTA:', 'Baris 1 adalah HEADER — jangan padam atau ubah nama kolum.', ''],
    ['', 'Satu atlet boleh didaftar ke pelbagai acara — satu baris per acara.', ''],
    ['', 'Atlet mesti sudah ada dalam tab "Urus Atlet" sebelum import daftar.', ''],
  ]
  const ws3 = XLSX.utils.aoa_to_sheet(panduan)
  ws3['!cols'] = [{ wch: 12 }, { wch: 5 }, { wch: 70 }]
  XLSX.utils.book_append_sheet(wb, ws3, 'PANDUAN')

  XLSX.writeFile(wb, 'template_daftar_acara_gp.xlsx')
}

// ─── Sub-Components ───────────────────────────────────────────────────────────

// Relay: { saiz, simpanan, had (pasukan), total } — hadAcaraUtils.hadRelay
const hadRelayInfo = hadRelay

function Tip({ text, children }) {
  return (
    <span className="relative group/tip">
      {children}
      <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap rounded bg-gray-800 px-2 py-0.5 text-[10px] font-medium text-white opacity-0 group-hover/tip:opacity-100 transition-opacity duration-0 z-50">
        {text}
      </span>
    </span>
  )
}

function FormField({ label, hint, required, children }) {
  return (
    <div>
      <label className="block text-[10px] font-bold text-gray-500 mb-1.5 uppercase tracking-wide">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      {children}
      {hint && <p className="text-[10px] text-gray-400 mt-1">{hint}</p>}
    </div>
  )
}

function JantinaBadge({ j }) {
  if (!j) return null
  const isCampuran = j === 'C' || j === 'Campuran'
  return (
    <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-full ${
      isCampuran ? 'bg-purple-100 text-purple-700'
      : j === 'L' ? 'bg-blue-100 text-blue-700'
      : 'bg-pink-100 text-pink-700'
    }`}>{isCampuran ? 'C' : j}</span>
  )
}

function KategoriBadge({ kat, kategoriList = [] }) {
  if (!kat) return <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">?</span>
  const found = kategoriList.find(k => (k.kod || k.id) === kat)
  const label = found?.label || found?.nama || kat
  const colorClass = warnaBadgeKategori(found || { kod: kat }, label)
  return <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${colorClass}`}>{label}</span>
}

// ─── Modal: Tambah / Edit Atlet ───────────────────────────────────────────────

function AtletModal({ mode, initial, schoolId, kodSekolah, sekolahData, existingBibs,
                      myPendaftaran, kejohananId, tahunKej, kategoriList, onClose, onSaved, pakaiBib = true,
                      modRumah = false, senaraiAtlet = [], pakaiNoKP = true, kelasStandard = [] }) {
  const isEdit    = mode === 'edit'
  // Kunci Murid Selepas Jana — identiti murid dalam start list hanya admin boleh ubah
  const kunciMurid = isEdit && atletDikunci(initial)
  // Murid tanpa No KP: edit murid ber-ID (doc ID kekal) ATAU tambah baharu bila tenant
  // tidak pakai KP (Nama · Jantina · Tahun Lahir, ID dari kaunter) — tetapanMurid.js
  const tanpaKP   = isEdit ? !initial?.noKP : !pakaiNoKP
  const bibPrefix = (sekolahData?.bibPrefix || '').toUpperCase()
  const bibFormat = Number(sekolahData?.bibFormat) || 3
  const initBibNum = initial?.noBib?.startsWith(bibPrefix)
    ? initial.noBib.slice(bibPrefix.length)
    : (initial?.noBib || '')

  const [form, setForm] = useState({
    noKP:        initial?.noKP        || '',
    nama:        initial?.nama        || '',
    jantina:     initial?.jantina     || (tanpaKP ? '' : 'L'),
    tarikhLahir: initial?.tarikhLahir || '',
    tahunLahir:  String(initial?.tahunLahir || initial?.tarikhLahir?.slice(0, 4) || ''),
    kelas:       initial?.kelas       || '',
  })
  const [bibNum, setBibNum]     = useState(initBibNum)
  const [saving, setSaving]     = useState(false)
  const [err, setErr]           = useState('')
  const [warnPending, setWarnPending] = useState(false)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  function handleNoKPChange(raw) {
    const digits = raw.replace(/\D/g, '').slice(0, 12)
    let fmt = digits
    if (digits.length > 6) fmt = digits.slice(0,6) + '-' + digits.slice(6)
    if (digits.length > 8) fmt = digits.slice(0,6) + '-' + digits.slice(6,8) + '-' + digits.slice(8)
    let tarikhLahir = form.tarikhLahir
    if (digits.length >= 6) {
      const tl = autoTarikhLahir(digits.padEnd(12, '0'))
      if (tl) tarikhLahir = tl
    }
    let jantina = form.jantina
    if (digits.length === 12) jantina = autoJantina(digits)
    setForm(f => ({ ...f, noKP: fmt, tarikhLahir, jantina }))
  }

  // Tidak pakai BIB: kekalkan BIB sedia ada (edit) atau jana automatik (tambah)
  const fullNoBib = !pakaiBib
    ? (initial?.noBib || bibSeterusnya(existingBibs, prefixBib(sekolahData, kodSekolah), bibFormat, sekolahData?.bibMula || 1))
    : bibPrefix && bibNum
      ? bibPrefix + String(bibNum).padStart(bibFormat, '0')
      : bibNum

  const kategoriCalon = senaraiKategoriLayak(form.tarikhLahir, form.jantina, tahunKej, kategoriList)

  // Kelas (mod rumah): cadangan dari kelas sedia ada, amaran nama sama + kelas vs umur
  const senaraiKelas = [...new Set(senaraiAtlet.map(a => a.kelas).filter(Boolean))].sort()
  const namaSama = form.nama.trim().length >= 3
    ? senaraiAtlet.filter(a => !samaIdAtlet(a, initial) && (a.nama || '').trim().toUpperCase() === form.nama.trim().toUpperCase())
    : []
  const amaranKelas = modRumah ? semakKelasUmur(form.kelas, form.tarikhLahir, tahunKej) : ''

  const sensitiveChanged = isEdit && (
    form.jantina !== initial?.jantina ||
    form.tarikhLahir !== initial?.tarikhLahir
  )
  const atletPend  = (myPendaftaran || []).filter(p => samaIdAtlet(p, initial))
  const acaraCount = atletPend.flatMap(p => p.acaraIds || []).length

  async function doSave() {
    setErr('')
    if (!tanpaKP && !form.noKP.trim()) return setErr('No. Kad Pengenalan wajib diisi.')
    if (!form.nama.trim())   return setErr('Nama atlet wajib diisi.')
    if (tanpaKP && !form.jantina) return setErr('Pilih jantina murid.')
    if (!form.tarikhLahir)   return setErr(tanpaKP ? 'Pilih tahun lahir murid.' : 'Tarikh lahir wajib diisi.')
    if (modRumah && !kemasKelas(form.kelas)) return setErr('Kelas wajib diisi (cth: 4 Intel).')
    if (modRumah && !kelasSah(form.kelas, kelasStandard)) return setErr(mesejKelasTiada(form.kelas, kelasStandard) + ' Sila pilih dari senarai.')
    if (!fullNoBib?.trim())  return setErr('Nombor Badan wajib diisi.')

    const maxBibNum = Math.pow(10, bibFormat) - 1
    const bibNumInt = parseInt(bibNum, 10)
    if (pakaiBib && bibPrefix && bibNum) {
      if (isNaN(bibNumInt) || bibNumInt < 1 || bibNumInt > maxBibNum) {
        return setErr(`Nombor Badan melebihi format ${bibFormat} digit. Julat sah: 1–${maxBibNum}.`)
      }
    }
    let finalNoKP = null
    if (!tanpaKP) {
      const noKP = form.noKP.replace(/-/g, '')
      if (!/^\d{12}$/.test(noKP)) return setErr('Format No. K/P tidak sah — 12 digit diperlukan.')
      finalNoKP = `${noKP.slice(0,6)}-${noKP.slice(6,8)}-${noKP.slice(8)}`
    }
    // Tambah tanpa KP: ID ditempah dalam try (kaunter transaction)
    let docAtlet    = tanpaKP ? (isEdit ? idAtlet(initial) : null) : finalNoKP
    let finalBib    = fullNoBib.trim().toUpperCase()
    const bibDup    = (existingBibs || []).filter(b => b === finalBib)
    const isSameBib = isEdit && initial?.noBib === finalBib
    if (bibDup.length > 0 && !isSameBib) return setErr(`Nombor Badan "${finalBib}" sudah digunakan.`)

    setSaving(true)
    try {
      // BIB automatik (tidak pakai BIB) ditempah atomik; semua BIB disemak seluruh tenant
      // dari pelayan sebelum tulis — senarai skrin mungkin lapuk (peranti lain / sekolah lain)
      if (!pakaiBib && !initial?.noBib) {
        [finalBib] = await tempahBib(schoolId, kodSekolah, sekolahData, 1, existingBibs)
      }
      if (!(isEdit && initial?.noBib === finalBib)) {
        const tindih = await semakBibBertindih(schoolId, [finalBib], isEdit && docAtlet ? [docAtlet] : [])
        if (tindih.length > 0) return setErr(mesejBibBertindih(tindih))
      }

      // Padam pendaftaran lama jika maklumat kritikal berubah
      if (sensitiveChanged && acaraCount > 0 && kejohananId) {
        const batch = writeBatch(db)
        atletPend.forEach(p => batch.delete(
          doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', p.id || p.noKP)
        ))
        await batch.commit()
      }

      if (!docAtlet) [docAtlet] = await tempahIdMurid(schoolId, kodSekolah)

      if (!isEdit) {
        const ex = await getDoc(doc(db, 'tenants', schoolId, 'atlet', docAtlet))
        if (ex.exists()) { setSaving(false); return setErr(`Atlet ${docAtlet} sudah wujud.`) }
      }

      const payload = {
        ...(finalNoKP ? { noKP: finalNoKP } : {}),
        ...(tanpaKP ? { atletId: docAtlet, tahunLahir: Number(form.tahunLahir), tarikhLahirAnggaran: true } : {}),
        nama: form.nama.trim(),
        jantina: form.jantina, tarikhLahir: form.tarikhLahir,
        kelas:           kemasKelas(form.kelas) || null,
        noBib:           finalBib,
        kodSekolah:      kodSekolah || '',
        kategoriSekolah: sekolahData?.kategori   || 'SM',
        negeri:          sekolahData?.negeri      || '',
        daerah:          sekolahData?.daerah      || '',
        warganegara: 'MY', isAktif: true,
        updatedAt: serverTimestamp(),
      }
      if (!isEdit) payload.createdAt = serverTimestamp()
      await setDoc(doc(db, 'tenants', schoolId, 'atlet', docAtlet), payload, { merge: isEdit })

      // Sync namaAtlet + noBib dalam pendaftaran doc
      const bibChanged = isEdit && initial?.noBib !== finalBib
      const kelasBaru  = kemasKelas(form.kelas) || null
      if (isEdit && kejohananId && (form.nama?.trim() || bibChanged || kelasBaru !== (initial?.kelas || null))) {
        const pendSnap = await getDocsPelayan(
          collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran')
        )
        const batch2 = writeBatch(db)
        let n = 0
        pendSnap.docs.forEach(d => {
          if (idAtlet(d.data()) === docAtlet) {
            const patch = { updatedAt: serverTimestamp() }
            if (form.nama?.trim()) patch.namaAtlet = form.nama.trim()
            if (bibChanged)        patch.noBib     = finalBib
            patch.kelas = kelasBaru
            batch2.update(d.ref, patch)
            n++
          }
        })
        if (n > 0) await batch2.commit()
      }

      onSaved(); onClose()
    } catch (e) { setErr(e.message) }
    finally { setSaving(false) }
  }

  function handleSave() {
    if (isEdit && sensitiveChanged && acaraCount > 0) {
      setWarnPending(true)
    } else {
      doSave()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[94vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-gray-800">{isEdit ? 'Edit Maklumat Atlet' : 'Tambah Atlet Baru'}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>
        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">

          {warnPending && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
              <p className="text-xs font-bold text-amber-800">Amaran — Maklumat Kritikal Berubah</p>
              <p className="text-xs text-amber-700 leading-relaxed">
                Anda menukar{' '}
                <strong>
                  {[form.jantina !== initial?.jantina && 'Jantina',
                    form.tarikhLahir !== initial?.tarikhLahir && (tanpaKP ? 'Tahun Lahir' : 'Tarikh Lahir')].filter(Boolean).join(' & ')}
                </strong>
                . Perubahan ini akan memadamkan <strong>{acaraCount} pendaftaran acara</strong> bagi atlet ini.
              </p>
              <div className="flex gap-2">
                <button onClick={() => setWarnPending(false)} disabled={saving}
                  className="flex-1 px-3 py-2 text-xs font-bold border border-amber-300 text-amber-700 rounded-lg hover:bg-amber-100">
                  Batal
                </button>
                <button onClick={doSave} disabled={saving}
                  className="flex-1 px-3 py-2 text-xs font-bold bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50">
                  {saving ? 'Memproses…' : 'Teruskan & Padam Pendaftaran'}
                </button>
              </div>
            </div>
          )}

          {!warnPending && (
            <>
              {kunciMurid && (
                <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                  🔒 Murid ini sudah dalam start list. Nama, jantina, tarikh lahir dan BIB hanya boleh diubah oleh pentadbir.
                </p>
              )}
              <fieldset disabled={kunciMurid} className="contents">
              {/* Nombor Badan — disorok bila kejohanan tidak pakai BIB (nombor dalaman automatik) */}
              {pakaiBib && (() => {
                const maxBibNum = Math.pow(10, bibFormat) - 1
                const contoh    = bibPrefix
                  ? `${bibPrefix}${String(sekolahData?.bibMula || 1).padStart(bibFormat, '0')}`
                  : 'PP001'
                const hintText  = bibPrefix
                  ? `Prefix: ${bibPrefix} | Format: ${bibFormat} digit (cth: ${contoh}) | Julat: 1–${maxBibNum}`
                  : `Masukkan nombor badan (cth: ${contoh})`
                return (
                  <FormField label="Nombor Badan" required hint={hintText}>
                    {bibPrefix ? (
                      <div className="flex">
                        <span className="inline-flex items-center px-3 py-2 rounded-l-lg border border-r-0 border-gray-200 bg-gray-100 text-xs font-mono font-bold text-gray-600 select-none">
                          {bibPrefix}
                        </span>
                        <input type="number" min={1} max={maxBibNum}
                          value={bibNum} onChange={e => setBibNum(e.target.value)}
                          placeholder={String(sekolahData?.bibMula || 1)}
                          className={inputCls + ' rounded-l-none font-mono'} />
                      </div>
                    ) : (
                      <input value={fullNoBib} onChange={e => setBibNum(e.target.value.toUpperCase())}
                        placeholder={contoh} className={inputCls + ' font-mono'} />
                    )}
                    {fullNoBib && (
                      <p className="text-[10px] text-[#003399] font-mono font-bold mt-1">
                        Nombor Badan: <span className="text-sm">{fullNoBib}</span>
                      </p>
                    )}
                  </FormField>
                )
              })()}

              {tanpaKP ? (
                <FormField label="ID Murid" hint={isEdit ? undefined : 'No. KP tidak diperlukan — ID diberi automatik selepas simpan.'}>
                  <input value={isEdit ? idAtlet(initial) : ''} placeholder={`Automatik (cth: ${String(kodSekolah || 'SKA').toUpperCase()}-0001)`}
                    disabled className={inputCls + ' font-mono tracking-wider'} />
                </FormField>
              ) : (
                <FormField label="No. Kad Pengenalan" required hint="Taip 12 digit — sempang & tarikh lahir auto diisi.">
                  <input value={form.noKP} onChange={e => handleNoKPChange(e.target.value)}
                    placeholder="020101145678" className={inputCls + ' font-mono tracking-wider'}
                    disabled={isEdit} maxLength={14} />
                </FormField>
              )}

              <FormField label="Nama Penuh" required>
                <input value={form.nama} onChange={e => set('nama', e.target.value)}
                  placeholder="Nama seperti dalam kad pengenalan" className={inputCls} />
                {namaSama.length > 0 && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1.5">
                    Sudah ada {namaSama.map(a => `${a.nama}${a.kelas ? ` (${a.kelas})` : ''}`).join(', ')}. Pastikan ini murid lain{modRumah ? ' — kelas membezakan mereka' : ''}.
                  </p>
                )}
              </FormField>
              </fieldset>

              {modRumah && (
                <FormField label="Kelas" required hint="Cth: 4 Intel. Memudahkan cikgu kenal murid (nama sama).">
                  {kelasStandard.length > 0 ? (
                    <>
                      <select value={kelasSah(form.kelas, kelasStandard) ? kemasKelas(form.kelas) : ''}
                        onChange={e => set('kelas', e.target.value)} className={inputCls}>
                        <option value="">— Pilih kelas —</option>
                        {kelasStandard.map(k => <option key={k} value={k}>{k}</option>)}
                      </select>
                      {form.kelas && !kelasSah(form.kelas, kelasStandard) && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1.5">
                          ⚠ {mesejKelasTiada(form.kelas, kelasStandard)} Sila pilih semula.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <input value={form.kelas} onChange={e => set('kelas', e.target.value)} list="senarai-kelas"
                        onBlur={e => set('kelas', kemasKelas(e.target.value))}
                        placeholder="4 Intel" className={inputCls} />
                      <datalist id="senarai-kelas">
                        {senaraiKelas.map(k => <option key={k} value={k} />)}
                      </datalist>
                    </>
                  )}
                  {amaranKelas && (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1.5">⚠ {amaranKelas}</p>
                  )}
                </FormField>
              )}

              <fieldset disabled={kunciMurid} className="contents">
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Jantina" required>
                  <div className="flex gap-2 h-[38px]">
                    {[{v:'L',l:'Lelaki'},{v:'P',l:'Perempuan'}].map(o => (
                      <button key={o.v} type="button" onClick={() => set('jantina', o.v)}
                        className={`flex-1 rounded-lg text-xs font-bold border transition-colors ${
                          form.jantina===o.v
                            ? o.v==='L'?'bg-blue-600 text-white border-blue-600':'bg-pink-500 text-white border-pink-500'
                            : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'
                        }`}>{o.l}</button>
                    ))}
                  </div>
                  {isEdit && form.jantina !== initial?.jantina && (
                    <p className="text-[10px] text-amber-600 mt-1">⚠ Perubahan ini akan padam pendaftaran atlet.</p>
                  )}
                </FormField>
                <FormField label={tanpaKP ? 'Tahun Lahir' : 'Tarikh Lahir'} required
                  hint={!tanpaKP && !isEdit && form.tarikhLahir && form.noKP.replace(/-/g,'').length >= 6 ? 'Auto dari No. KP' : undefined}>
                  {tanpaKP ? (
                    <select value={form.tahunLahir} className={inputCls}
                      onChange={e => setForm(f => ({ ...f, tahunLahir: e.target.value, tarikhLahir: tarikhDariTahun(e.target.value) }))}>
                      <option value="">— Pilih —</option>
                      {Array.from({ length: 17 }, (_, i) => (Number(tahunKej) || new Date().getFullYear()) - 4 - i).map(t => (
                        <option key={t} value={t}>{t} (umur {(Number(tahunKej) || new Date().getFullYear()) - t})</option>
                      ))}
                    </select>
                  ) : (
                    <input type="date" value={form.tarikhLahir}
                      readOnly={!isEdit}
                      onChange={isEdit ? e => set('tarikhLahir', e.target.value) : undefined}
                      className={inputCls + (!isEdit ? ' cursor-default' : '')} />
                  )}
                  {isEdit && form.tarikhLahir !== initial?.tarikhLahir && (
                    <p className="text-[10px] text-amber-600 mt-1">⚠ Perubahan ini akan padam pendaftaran atlet.</p>
                  )}
                </FormField>
              </div>
              </fieldset>

              {form.tarikhLahir && (
                <div className="px-3 py-2 bg-gray-50 rounded-lg border border-gray-100">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-gray-500">Kategori MSSM:</span>
                    {kategoriCalon.length > 0
                      ? kategoriCalon.map(k => <KategoriBadge key={k.kod} kat={k.kod} kategoriList={kategoriList} />)
                      : <span className="text-[10px] text-red-500 font-semibold">Di luar julat kategori</span>}
                  </div>
                  {kategoriCalon.length > 1 && (
                    <p className="text-[10px] text-amber-600 mt-1">
                      Atlet layak beberapa kategori — kategori sebenar ikut acara yang didaftar.
                    </p>
                  )}
                </div>
              )}

              {err && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg">{err}</div>
              )}
            </>
          )}
        </div>
        {!warnPending && (
          <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2 shrink-0">
            <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
            <button onClick={handleSave} disabled={saving}
              className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
              {saving ? 'Menyimpan…' : isEdit ? 'Kemaskini' : 'Tambah Atlet'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Modal: Padam Atlet ───────────────────────────────────────────────────────

function PadamAtletModal({ atlet, schoolId, myPendaftaran, kejohananId, onClose, onSaved }) {
  const atletPend  = (myPendaftaran || []).filter(p => samaIdAtlet(p, atlet))
  const acaraCount = atletPend.flatMap(p => p.acaraIds || []).length
  const [saving, setSaving] = useState(false)
  const [err, setErr]       = useState('')

  const berkunci = atletDikunci(atlet) || atletPend.some(p => (p.acaraKunci || []).length > 0)

  async function handleDelete() {
    if (berkunci) return setErr('Murid ini sudah dalam start list — hanya pentadbir boleh memadamnya.')
    setSaving(true)
    try {
      const batch = writeBatch(db)
      if (kejohananId) {
        atletPend.forEach(p => batch.delete(
          doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', p.id || p.noKP)
        ))
      }
      batch.delete(doc(db, 'tenants', schoolId, 'atlet', atlet.id || idAtlet(atlet)))
      await batch.commit()
      onSaved(); onClose()
    } catch (e) { setErr(e.message); setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-5">
        <h2 className="text-sm font-bold text-gray-800 mb-3">Padam Atlet</h2>
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4">
          <p className="text-xs font-bold text-red-800">{atlet.nama}</p>
          <p className="text-[10px] font-mono text-red-600">{atlet.noKP || idAtlet(atlet)}</p>
          {acaraCount > 0 ? (
            <p className="text-xs text-red-700 mt-2">
              ⚠ Atlet ini mempunyai <strong>{acaraCount} pendaftaran acara</strong>. Semua pendaftaran akan dipadam bersama.
            </p>
          ) : (
            <p className="text-xs text-red-700 mt-2">Atlet ini belum mendaftar mana-mana acara.</p>
          )}
        </div>
        {berkunci && (
          <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 mb-3">
            🔒 Murid ini sudah dalam start list — hanya pentadbir boleh memadamnya.
          </p>
        )}
        {err && <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg mb-3">{err}</div>}
        <div className="flex gap-2">
          <button onClick={onClose} disabled={saving}
            className="flex-1 px-3 py-2 text-xs font-semibold border border-gray-200 rounded-lg hover:bg-gray-50">Batal</button>
          <button onClick={handleDelete} disabled={saving || berkunci}
            className="flex-1 px-3 py-2 text-xs font-bold bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50">
            {saving ? 'Memproses…' : 'Padam Atlet'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Import Atlet dari Excel ──────────────────────────────────────────

const COL_ALIAS = {
  noKP:  ['nokp','no kp','no. kp','no kad pengenalan','ic','icno','no. k/p','nokp (12 digit)'],
  nama:  ['nama','name','nama penuh','full name'],
  noBib: ['nobib','no bib','no. bib','bib','nombor bib','bib number','no badan','no. badan'],
}
function findCol(headers, field) {
  const aliases = COL_ALIAS[field]
  return headers.find(h => aliases.includes(h.toLowerCase().trim().replace(/\s+/g,' ')))
}

function ImportAtletModal({ schoolId, kodSekolah, sekolahData, existingBibs, onClose, onSaved, pakaiBib = true, kelasStandard = [] }) {
  const [rows,     setRows]     = useState([])
  const [saving,   setSaving]   = useState(false)
  const [fileErr,  setFileErr]  = useState('')
  const [done,     setDone]     = useState(false)
  const [saveInfo, setSaveInfo] = useState({ ok: 0, skip: 0, conflict: 0 })

  const bibPrefix = (sekolahData?.bibPrefix || '').toUpperCase()
  const bibFormat = Number(sekolahData?.bibFormat) || 3

  function parseFile(file) {
    setFileErr('')
    setRows([])
    setDone(false)
    const reader = new FileReader()
    reader.onload = async (e) => {
      try {
        const XLSX = await import('xlsx')
        const wb  = XLSX.read(new Uint8Array(e.target.result), { type: 'array' })
        const ws  = wb.Sheets[wb.SheetNames[0]]
        const raw = XLSX.utils.sheet_to_json(ws, { defval: '' })
        if (raw.length === 0) { setFileErr('Fail kosong atau tiada data.'); return }

        const hdrs     = Object.keys(raw[0])
        const colNoKP  = findCol(hdrs, 'noKP')
        const colNama  = findCol(hdrs, 'nama')
        const colNoBib = findCol(hdrs, 'noBib')
        const colKelas = hdrs.find(h => ['kelas', 'class'].includes(h.toLowerCase().trim()))

        if (!colNoKP || !colNama) {
          setFileErr('Kolum wajib tidak dijumpai. Pastikan header ada: noKP, nama, noBib.')
          return
        }
        if (!colNoBib && pakaiBib) {
          setFileErr('Kolum "noBib" tidak dijumpai. Sila gunakan templat yang disediakan.')
          return
        }
        // Tidak pakai BIB: kolum noBib pilihan — kosong = nombor automatik berturutan
        const bibJana = [...(existingBibs || [])]
        const pfxJana = prefixBib(sekolahData, kodSekolah)
        const fmtJana = Number(sekolahData?.bibFormat) || 3

        const bibSet  = new Set(existingBibs || [])
        const seenKP  = new Set()
        const seenBib = new Set()

        const parsed = raw.map((r, i) => {
          const errs = []
          const noKPRaw = String(r[colNoKP] || '').trim()
          const digits  = noKPRaw.replace(/\D/g, '')
          const noKP    = formatNoKP(noKPRaw)

          if (!noKPRaw) errs.push('No. K/P kosong')
          else if (digits.length < 12) errs.push(`No. K/P kurang digit — ada ${digits.length}, perlu 12`)
          else if (!noKP) errs.push('No. K/P tidak sah')
          else if (seenKP.has(noKP)) errs.push('No. K/P berganda dalam fail ini')
          if (noKP) seenKP.add(noKP)

          const nama = String(r[colNama] || '').trim()
          if (!nama) errs.push('Nama kosong')

          let noBib = String((colNoBib && r[colNoBib]) || '').trim().toUpperCase()
          let bibAuto = false   // pratonton sahaja — nombor sebenar ditempah semasa simpan
          if (!noBib && !pakaiBib) {
            noBib = bibSeterusnya(bibJana, pfxJana, fmtJana, sekolahData?.bibMula || 1)
            bibJana.push(noBib)
            bibAuto = true
          }
          if (!noBib) errs.push('No. BIB kosong — wajib diisi')
          else if (bibSet.has(noBib)) errs.push(`No. BIB "${noBib}" sudah digunakan`)
          else if (seenBib.has(noBib)) errs.push(`No. BIB "${noBib}" berganda dalam fail`)
          if (noBib && !bibSet.has(noBib)) seenBib.add(noBib)

          const jantina    = noKP ? autoJantina(noKP.replace(/-/g,'')) : ''
          const tarikhLahir = noKP ? (autoTarikhLahir(noKP.replace(/-/g,'')) || '') : ''
          if (noKP && !tarikhLahir) errs.push('Tarikh lahir tidak dapat dikesan dari No. K/P')

          const kelas = colKelas ? kemasKelas(r[colKelas]) : ''
          if (kelas && !kelasSah(kelas, kelasStandard)) errs.push(mesejKelasTiada(kelas, kelasStandard))
          return { row: i + 2, noKP, noKPRaw, nama, jantina, tarikhLahir, noBib, bibAuto, kelas, errs }
        })

        setRows(parsed)
      } catch (ex) {
        setFileErr(`Gagal baca fail: ${ex.message}`)
      }
    }
    reader.readAsArrayBuffer(file)
  }

  async function handleSave() {
    const valid = rows.filter(r => r.errs.length === 0).map(r => ({ ...r }))
    if (valid.length === 0) return
    setSaving(true)
    try {
      // BIB disemak seluruh tenant (pelayan): manual dulu, baru tempah automatik (atomik) —
      // import yang dibatalkan tidak membazir nombor kaunter
      const auto = valid.filter(r => r.bibAuto)
      const idSendiri = valid.map(r => r.noKP)
      let tindih = await semakBibBertindih(schoolId, valid.filter(r => !r.bibAuto).map(r => r.noBib), idSendiri)
      if (tindih.length === 0 && auto.length > 0) {
        const bibs = await tempahBib(schoolId, kodSekolah, sekolahData, auto.length, existingBibs)
        auto.forEach((r, i) => { r.noBib = bibs[i] })
        tindih = await semakBibBertindih(schoolId, bibs, idSendiri)
      }
      if (tindih.length > 0) { setFileErr(`Import dibatalkan — ${mesejBibBertindih(tindih)}`); return }

      // Semak mana yang dah exist — satu batch parallel read
      const snapshots = await Promise.all(
        valid.map(r => getDoc(doc(db, 'tenants', schoolId, 'atlet', r.noKP)))
      )
      let ok = 0, skip = 0, conflict = 0
      const batch = writeBatch(db)
      valid.forEach((r, i) => {
        const snap = snapshots[i]
        const ref = doc(db, 'tenants', schoolId, 'atlet', r.noKP)
        if (snap.exists()) {
          const existingKod = snap.data().kodSekolah || ''
          if (existingKod && existingKod !== kodSekolah) {
            // noKP dimiliki sekolah lain — skip, jangan overwrite
            conflict++
            return
          }
          // Sekolah sama — update
          skip++
          batch.update(ref, {
            nama: r.nama, jantina: r.jantina, tarikhLahir: r.tarikhLahir,
            ...(r.kelas ? { kelas: r.kelas } : {}),
            noBib: r.noBib, kodSekolah: kodSekolah || '',
            kategoriSekolah: sekolahData?.kategori || '',
            negeri: sekolahData?.negeri || '', daerah: sekolahData?.daerah || '',
            isAktif: true, updatedAt: serverTimestamp(),
          })
        } else {
          ok++
          batch.set(ref, {
            noKP: r.noKP, nama: r.nama, jantina: r.jantina, tarikhLahir: r.tarikhLahir,
            ...(r.kelas ? { kelas: r.kelas } : {}),
            warganegara: 'MY', noBib: r.noBib, kodSekolah: kodSekolah || '',
            kategoriSekolah: sekolahData?.kategori || '',
            negeri: sekolahData?.negeri || '', daerah: sekolahData?.daerah || '',
            isAktif: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
          })
        }
      })
      await batch.commit()
      setSaveInfo({ ok, skip, conflict })
      setDone(true)
      setTimeout(() => { onSaved(); onClose() }, 2000)
    } catch (e) {
      setFileErr(`Gagal simpan: ${e.message}`)
    } finally {
      setSaving(false)
    }
  }

  const validCount   = rows.filter(r => r.errs.length === 0).length
  const invalidCount = rows.filter(r => r.errs.length  > 0).length

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">Import Atlet dari Excel / CSV</h2>
            <p className="text-[10px] text-gray-400 mt-0.5">Muat naik fail Excel (.xlsx) atau CSV (.csv).</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
          {/* Langkah 1 */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-blue-800">Langkah 1 — Muat turun templat</p>
              <p className="text-[10px] text-blue-600 mt-1">
                {pakaiBib
                  ? <><strong>3 kolum wajib</strong>: <strong>noKP</strong>, <strong>nama</strong>, <strong>noBib</strong><br/></>
                  : <><strong>2 kolum wajib</strong>: <strong>noKP</strong>, <strong>nama</strong> (noBib tidak perlu — nombor automatik)<br/></>}
                Jantina &amp; tarikh lahir <strong>auto-detect</strong> dari No. K/P
              </p>
            </div>
            <button onClick={() => downloadTemplateAtlet(bibPrefix, bibFormat)}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Muat Turun Templat
            </button>
          </div>

          {/* Langkah 2 */}
          <div>
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-2">Langkah 2 — Muat naik fail</p>
            <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors">
              <svg className="w-7 h-7 text-gray-400 mb-1" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <span className="text-xs text-gray-500">Klik atau seret fail <strong>.xlsx</strong> / <strong>.csv</strong> ke sini</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden"
                onChange={e => e.target.files?.[0] && parseFile(e.target.files[0])} />
            </label>
            {fileErr && (
              <div className="mt-2 flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <p className="text-xs text-red-700 font-semibold">{fileErr}</p>
              </div>
            )}
          </div>

          {/* Langkah 3 */}
          {rows.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Langkah 3 — Semak sebelum simpan</p>
                <div className="flex gap-2">
                  {validCount > 0 && <span className="text-[10px] font-bold px-2.5 py-1 bg-green-100 text-green-700 rounded-full">{validCount} sah</span>}
                  {invalidCount > 0 && <span className="text-[10px] font-bold px-2.5 py-1 bg-red-100 text-red-700 rounded-full">{invalidCount} ada ralat</span>}
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-xs min-w-[640px]">
                    <thead className="sticky top-0 bg-gray-50 z-10 border-b border-gray-200">
                      <tr>
                        <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide w-8">Baris</th>
                        <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">No. Kad Pengenalan</th>
                        <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Nama Penuh</th>
                        <th className="px-3 py-2.5 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide w-20">Jantina</th>
                        <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Tarikh Lahir</th>
                        {PAKAI_BIB && <th className="px-3 py-2.5 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide">No. BIB</th>}
                        <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => {
                        const isOk = r.errs.length === 0
                        return (
                          <tr key={i} className={`border-b border-gray-50 ${!isOk ? 'bg-red-50' : 'hover:bg-gray-50/50'}`}>
                            <td className="px-3 py-2 text-[9px] font-mono text-gray-400">{r.row}</td>
                            <td className="px-3 py-2 font-mono text-[10px] text-gray-700">{r.noKP || <span className="text-red-400 italic text-[9px]">{r.noKPRaw || '(kosong)'}</span>}</td>
                            <td className="px-3 py-2 font-semibold text-gray-800 max-w-[180px] truncate">{r.nama || <span className="text-red-400 italic text-[9px]">(kosong)</span>}</td>
                            <td className="px-3 py-2 text-center">
                              {r.jantina === 'L' ? <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">Lelaki</span>
                               : r.jantina === 'P' ? <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-pink-100 text-pink-700">Perempuan</span>
                               : <span className="text-[9px] text-red-400 font-semibold">—</span>}
                            </td>
                            <td className="px-3 py-2 font-mono text-[10px] text-gray-600">{r.tarikhLahir || <span className="text-red-400 italic text-[9px]">—</span>}</td>
                            {PAKAI_BIB && (
                              <td className="px-3 py-2 text-center">
                                {r.noBib
                                  ? <span className="text-[10px] font-black text-[#003399] bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">{r.noBib}</span>
                                  : <span className="text-[9px] text-gray-300">—</span>}
                              </td>
                            )}
                            <td className="px-3 py-2">
                              {isOk
                                ? <span className="text-[9px] font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full border border-green-200">Sah</span>
                                : <div className="space-y-0.5">{r.errs.map((e, j) => <p key={j} className="text-[9px] text-red-600 font-semibold">{e}</p>)}</div>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {invalidCount > 0 && (
                <div className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  <p className="text-[10px] text-amber-800">
                    <strong>{invalidCount} baris ada ralat</strong> dan akan dilangkau.
                    Hanya <strong>{validCount} baris sah</strong> yang akan disimpan.
                  </p>
                </div>
              )}
            </div>
          )}

          {done && (
            <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
              <svg className="w-5 h-5 text-green-600 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              <div>
                <p className="text-xs font-bold text-green-800">Import berjaya!</p>
                <p className="text-[10px] text-green-700 mt-0.5">
                  {saveInfo.ok} atlet disimpan{saveInfo.skip > 0 ? `, ${saveInfo.skip} dikemas kini` : ''}{saveInfo.conflict > 0 ? `, ${saveInfo.conflict} dilangkau (noKP milik sekolah lain)` : ''}.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between shrink-0">
          <p className="text-[10px] text-gray-400">
            {bibPrefix ? `Prefix BIB: ${bibPrefix}` : 'Tiada bibPrefix — tetapkan dalam Tetapan Sekolah'}
          </p>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
            <button onClick={handleSave} disabled={saving || validCount === 0 || done}
              className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50 flex items-center gap-2">
              {saving ? (
                <><svg className="w-3.5 h-3.5 animate-spin" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>Menyimpan…</>
              ) : `Simpan ${validCount} Atlet`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Import Murid TANPA No KP ─────────────────────────────────────────
// Tenant `pakaiNoKP:false` (tetapanMurid.js). Lajur: id · nama · jantina · tahunLahir · kelas · noBib.
// Templat mengandungi murid sedia ada BESERTA id → import semula = kemas kini, bukan pendua.
// id kosong = murid baharu (ID dari kaunter). Jantina/tahun murid sedia ada TIDAK diubah di
// sini (boleh memadam pendaftaran) — guna butang Edit.

const COL_ALIAS_MURID = {
  id:      ['id', 'id murid', 'idmurid', 'atletid'],
  nama:    ['nama', 'name', 'nama penuh', 'full name'],
  jantina: ['jantina', 'j', 'gender', 'sex'],
  tahun:   ['tahunlahir', 'tahun lahir', 'tahun', 'thn lahir'],
  kelas:   ['kelas', 'class'],
  noBib:   ['nobib', 'no bib', 'no. bib', 'bib', 'nombor bib', 'no badan', 'no. badan'],
}
function findColMurid(headers, field) {
  return headers.find(h => COL_ALIAS_MURID[field].includes(h.toLowerCase().trim().replace(/\s+/g, ' ')))
}
function kemasJantina(v) {
  const s = String(v || '').trim().toUpperCase()
  if (['L', 'LELAKI', 'M', 'MALE'].includes(s)) return 'L'
  if (['P', 'PEREMPUAN', 'F', 'FEMALE'].includes(s)) return 'P'
  return ''
}
const kunciNama = (nama, jantina, tahun) => `${String(nama || '').trim().toUpperCase()}|${jantina}|${tahun}`

async function downloadTemplateMurid(senaraiAtlet = [], pakaiBib = true) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const headers = ['id', 'nama', 'jantina', 'tahunLahir', 'kelas', 'noBib']
  const sedia = senaraiAtlet.map(a => [
    idAtlet(a), a.nama || '', a.jantina || '', Number(a.tahunLahir || String(a.tarikhLahir || '').slice(0, 4)) || '',
    a.kelas || '', a.noBib || '',
  ])
  const contoh = sedia.length > 0 ? [] : [
    ['', 'Ahmad bin Ali',    'L', 2014, '6 INTEL',   ''],
    ['', 'Siti binti Bakar', 'P', 2015, '5 BESTARI', ''],
  ]
  const ws = XLSX.utils.aoa_to_sheet([headers, ...sedia, ...contoh])
  ws['!cols'] = [{ wch: 14 }, { wch: 35 }, { wch: 9 }, { wch: 11 }, { wch: 14 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, ws, 'MURID')
  const panduan = [
    ['PANDUAN TEMPLAT MURID — GOLD PODIUM (tanpa No. KP)'],
    [''],
    ['Kolum', 'Wajib', 'Penerangan'],
    ['id',         'Tidak', 'KOSONGKAN untuk murid baharu — ID diberi automatik. Murid sedia ada: JANGAN ubah id.'],
    ['nama',       'Ya',    'Nama penuh murid'],
    ['jantina',    'Ya',    'L atau P (Lelaki / Perempuan)'],
    ['tahunLahir', 'Ya',    'Tahun lahir 4 digit — contoh: 2014'],
    ['kelas',      'Pilihan', 'Contoh: 4 INTEL (wajib untuk Sukan Tahunan rumah sukan)'],
    ['noBib',      pakaiBib ? 'Pilihan' : 'Tidak', 'No. Badan — kosong = nombor automatik'],
    [''],
    ['NOTA:', 'Baris pertama ialah HEADER — jangan ubah.', ''],
    ['', 'Murid sedia ada sudah tersenarai — tambah baris baharu di bawahnya.', ''],
    ['', 'Jantina / tahun lahir murid sedia ada diubah melalui butang Edit (bukan import).', ''],
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(panduan)
  ws2['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 80 }]
  XLSX.utils.book_append_sheet(wb, ws2, 'PANDUAN')
  XLSX.writeFile(wb, 'template_murid_gp.xlsx')
}

function ImportMuridTanpaKPModal({ schoolId, kodSekolah, sekolahData, existingBibs, senaraiAtlet = [], tahunKej, onClose, onSaved, pakaiBib = true, kelasStandard = [] }) {
  const [rows,     setRows]     = useState([])
  const [saving,   setSaving]   = useState(false)
  const [fileErr,  setFileErr]  = useState('')
  const [done,     setDone]     = useState(false)
  const [saveInfo, setSaveInfo] = useState({ baru: 0, kemas: 0 })
  const tKej = Number(tahunKej) || new Date().getFullYear()

  function parseFile(file) {
    setFileErr(''); setRows([]); setDone(false)
    const reader = new FileReader()
    reader.onload = async (e) => {
      try {
        const XLSX = await import('xlsx')
        const wb  = XLSX.read(new Uint8Array(e.target.result), { type: 'array' })
        const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })
        if (raw.length === 0) { setFileErr('Fail kosong atau tiada data.'); return }
        const hdrs = Object.keys(raw[0])
        const col  = Object.fromEntries(Object.keys(COL_ALIAS_MURID).map(k => [k, findColMurid(hdrs, k)]))
        if (!col.nama || !col.jantina || !col.tahun) {
          setFileErr('Kolum wajib tidak dijumpai. Pastikan header ada: nama, jantina, tahunLahir (guna templat).')
          return
        }

        const byId    = Object.fromEntries(senaraiAtlet.map(a => [idAtlet(a), a]))
        const byNama  = Object.fromEntries(senaraiAtlet.map(a =>
          [kunciNama(a.nama, a.jantina, a.tahunLahir || String(a.tarikhLahir || '').slice(0, 4)), a]))
        const bibSet  = new Set(existingBibs || [])
        const bibJana = [...(existingBibs || [])]
        const pfxJana = prefixBib(sekolahData, kodSekolah)
        const fmtJana = Number(sekolahData?.bibFormat) || 3
        const seenId = new Set(), seenNama = new Set(), seenBib = new Set()

        const parsed = raw.map((r, i) => {
          const errs = []
          const id      = String((col.id && r[col.id]) || '').trim().toUpperCase()
          const nama    = String(r[col.nama] || '').trim()
          const jantina = kemasJantina(r[col.jantina])
          const tahun   = Number(String(r[col.tahun] || '').trim())
          const kelas   = col.kelas ? kemasKelas(r[col.kelas]) : ''
          const sedia   = id ? byId[id] : null

          if (!nama) errs.push('Nama kosong')
          if (!jantina) errs.push('Jantina mesti L atau P')
          if (!Number.isInteger(tahun) || tahun < tKej - 25 || tahun > tKej - 3) errs.push('Tahun lahir tidak sah (4 digit, cth 2014)')

          if (id) {
            if (!sedia) errs.push(`ID "${id}" tiada dalam senarai murid sekolah ini`)
            else if (seenId.has(id)) errs.push('ID berganda dalam fail')
            else if (jantina && tahun && (sedia.jantina !== jantina
              || String(sedia.tahunLahir || String(sedia.tarikhLahir || '').slice(0, 4)) !== String(tahun)))
              errs.push('Jantina/tahun berbeza dari rekod — ubah melalui butang Edit')
            seenId.add(id)
          } else if (nama && jantina && tahun) {
            const k = kunciNama(nama, jantina, tahun)
            if (byNama[k]) errs.push(`Sudah wujud (${idAtlet(byNama[k])}) — isi lajur id untuk kemas kini`)
            else if (seenNama.has(k)) errs.push('Nama + jantina + tahun berganda dalam fail')
            seenNama.add(k)
          }

          // BIB: murid sedia ada boleh kekal BIB sendiri; kosong = kekal (sedia) / automatik (baharu)
          let noBib = String((col.noBib && r[col.noBib]) || '').trim().toUpperCase()
          if (!noBib && sedia) noBib = sedia.noBib || ''
          let bibAuto = false   // pratonton sahaja — nombor sebenar ditempah semasa simpan
          if (!noBib && !sedia) { noBib = bibSeterusnya(bibJana, pfxJana, fmtJana, sekolahData?.bibMula || 1); bibJana.push(noBib); bibAuto = true }
          const bibMilikSendiri = sedia && noBib === sedia.noBib
          if (noBib && !bibMilikSendiri) {
            if (bibSet.has(noBib)) errs.push(`No. BIB "${noBib}" sudah digunakan`)
            else if (seenBib.has(noBib)) errs.push(`No. BIB "${noBib}" berganda dalam fail`)
          }
          if (noBib) seenBib.add(noBib)

          if (kelas && !kelasSah(kelas, kelasStandard)) errs.push(mesejKelasTiada(kelas, kelasStandard))
          return { row: i + 2, id, sedia: !!sedia, nama, jantina, tahun, kelas, noBib, bibAuto, errs }
        })
        setRows(parsed)
      } catch (ex) {
        setFileErr(`Gagal baca fail: ${ex.message}`)
      }
    }
    reader.readAsArrayBuffer(file)
  }

  async function handleSave() {
    const valid = rows.filter(r => r.errs.length === 0).map(r => ({ ...r }))
    if (valid.length === 0) return
    setSaving(true)
    try {
      // BIB disemak seluruh tenant (pelayan): manual dulu, baru tempah automatik (atomik) —
      // import yang dibatalkan tidak membazir nombor kaunter
      const auto = valid.filter(r => r.bibAuto)
      const idSendiri = valid.filter(r => r.sedia).map(r => r.id)
      let tindih = await semakBibBertindih(schoolId, valid.filter(r => !r.bibAuto).map(r => r.noBib), idSendiri)
      if (tindih.length === 0 && auto.length > 0) {
        const bibs = await tempahBib(schoolId, kodSekolah, sekolahData, auto.length, existingBibs)
        auto.forEach((r, i) => { r.noBib = bibs[i] })
        tindih = await semakBibBertindih(schoolId, bibs, idSendiri)
      }
      if (tindih.length > 0) { setFileErr(`Import dibatalkan — ${mesejBibBertindih(tindih)}`); return }

      const baru  = valid.filter(r => !r.sedia)
      const kemas = valid.filter(r => r.sedia)
      const ids   = baru.length > 0 ? await tempahIdMurid(schoolId, kodSekolah, baru.length) : []
      const sekolah = {
        kodSekolah: kodSekolah || '', kategoriSekolah: sekolahData?.kategori || '',
        negeri: sekolahData?.negeri || '', daerah: sekolahData?.daerah || '',
      }
      const ops = [
        ...baru.map((r, i) => ({ jenis: 'set', ref: doc(db, 'tenants', schoolId, 'atlet', ids[i]), data: {
          atletId: ids[i], nama: r.nama, jantina: r.jantina,
          tahunLahir: r.tahun, tarikhLahir: tarikhDariTahun(r.tahun), tarikhLahirAnggaran: true,
          ...(r.kelas ? { kelas: r.kelas } : {}), noBib: r.noBib, ...sekolah,
          warganegara: 'MY', isAktif: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        } })),
        ...kemas.map(r => ({ jenis: 'update', ref: doc(db, 'tenants', schoolId, 'atlet', r.id), data: {
          nama: r.nama, ...(r.kelas ? { kelas: r.kelas } : {}), ...(r.noBib ? { noBib: r.noBib } : {}),
          isAktif: true, updatedAt: serverTimestamp(),
        } })),
      ]
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db)
        ops.slice(i, i + 450).forEach(o => o.jenis === 'set' ? batch.set(o.ref, o.data) : batch.update(o.ref, o.data))
        await batch.commit()
      }
      setSaveInfo({ baru: baru.length, kemas: kemas.length })
      setDone(true)
      setTimeout(() => { onSaved(); onClose() }, 2000)
    } catch (e) {
      setFileErr(`Gagal simpan: ${e.message}`)
    } finally {
      setSaving(false)
    }
  }

  const validCount   = rows.filter(r => r.errs.length === 0).length
  const invalidCount = rows.length - validCount
  const th = 'px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-bold text-gray-800">Import Murid dari Excel / CSV</h2>
            <p className="text-[10px] text-gray-400 mt-0.5">Tanpa No. KP — Nama, Jantina & Tahun Lahir. ID murid diberi automatik.</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-blue-800">Langkah 1 — Muat turun templat</p>
              <p className="text-[10px] text-blue-600 mt-1">
                Kolum wajib: <strong>nama</strong>, <strong>jantina</strong> (L/P), <strong>tahunLahir</strong>.<br/>
                {senaraiAtlet.length > 0
                  ? <>Templat sudah mengandungi <strong>{senaraiAtlet.length} murid sedia ada</strong> — tambah murid baharu di bawah (lajur id kosong).</>
                  : <>Lajur <strong>id</strong> dibiarkan kosong — sistem beri ID automatik.</>}
              </p>
            </div>
            <button onClick={() => downloadTemplateMurid(senaraiAtlet, pakaiBib)}
              className="shrink-0 px-3 py-2 text-xs font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              Muat Turun Templat
            </button>
          </div>

          <div>
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-2">Langkah 2 — Muat naik fail</p>
            <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors">
              <span className="text-xs text-gray-500">Klik atau seret fail <strong>.xlsx</strong> / <strong>.csv</strong> ke sini</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden"
                onChange={e => e.target.files?.[0] && parseFile(e.target.files[0])} />
            </label>
            {fileErr && (
              <div className="mt-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <p className="text-xs text-red-700 font-semibold">{fileErr}</p>
              </div>
            )}
          </div>

          {rows.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Langkah 3 — Semak sebelum simpan</p>
                <div className="flex gap-2">
                  {validCount > 0 && <span className="text-[10px] font-bold px-2.5 py-1 bg-green-100 text-green-700 rounded-full">{validCount} sah</span>}
                  {invalidCount > 0 && <span className="text-[10px] font-bold px-2.5 py-1 bg-red-100 text-red-700 rounded-full">{invalidCount} ada ralat</span>}
                </div>
              </div>
              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-xs min-w-[600px]">
                    <thead className="sticky top-0 bg-gray-50 z-10 border-b border-gray-200">
                      <tr>
                        <th className={th + ' w-8'}>Baris</th>
                        <th className={th}>ID</th>
                        <th className={th}>Nama</th>
                        <th className={th + ' text-center'}>J</th>
                        <th className={th}>Tahun</th>
                        {PAKAI_BIB && <th className={th}>No. BIB</th>}
                        <th className={th}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => {
                        const isOk = r.errs.length === 0
                        return (
                          <tr key={i} className={`border-b border-gray-50 ${!isOk ? 'bg-red-50' : 'hover:bg-gray-50/50'}`}>
                            <td className="px-3 py-2 text-[9px] font-mono text-gray-400">{r.row}</td>
                            <td className="px-3 py-2 font-mono text-[10px] text-gray-600">{r.id || <span className="text-green-700 font-sans font-semibold">Baharu</span>}</td>
                            <td className="px-3 py-2 font-semibold text-gray-800 max-w-[180px] truncate">{r.nama || <span className="text-red-400 italic text-[9px]">(kosong)</span>}</td>
                            <td className="px-3 py-2 text-center text-[10px] font-bold">{r.jantina || <span className="text-red-400">—</span>}</td>
                            <td className="px-3 py-2 font-mono text-[10px] text-gray-600">{r.tahun || '—'}</td>
                            {PAKAI_BIB && <td className="px-3 py-2 font-mono text-[10px] text-[#003399]">{r.noBib || '—'}</td>}
                            <td className="px-3 py-2">
                              {isOk
                                ? <span className="text-[9px] font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full border border-green-200">{r.sedia ? 'Kemas kini' : 'Sah'}</span>
                                : <div className="space-y-0.5">{r.errs.map((e, j) => <p key={j} className="text-[9px] text-red-600 font-semibold">{e}</p>)}</div>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              {invalidCount > 0 && (
                <p className="mt-2 text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  <strong>{invalidCount} baris ada ralat</strong> dan akan dilangkau. Hanya <strong>{validCount} baris sah</strong> disimpan.
                </p>
              )}
            </div>
          )}

          {done && (
            <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3">
              <p className="text-xs font-bold text-green-800">Import berjaya!</p>
              <p className="text-[10px] text-green-700 mt-0.5">
                {saveInfo.baru} murid baharu{saveInfo.kemas > 0 ? `, ${saveInfo.kemas} dikemas kini` : ''}.
              </p>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
          <button onClick={handleSave} disabled={saving || validCount === 0 || done}
            className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
            {saving ? 'Menyimpan…' : `Simpan ${validCount} Murid`}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Daftar Atlet ke Acara ─────────────────────────────────────────────

const PASUKAN_LABELS = ['A','B','C','D','E','F']

function DaftarModal({ acara, schoolId, kejohanan, atletSekolah, pendaftaranList, kategoriList, onClose, onSaved }) {
  const [selected,      setSelected]      = useState([])
  const [pasukanPilih,  setPasukanPilih]  = useState('A')
  const [saving,        setSaving]        = useState(false)
  const [validating,    setValidating]    = useState(false)
  const [err, setErr]                     = useState('')
  const [errGate, setErrGate]       = useState('')
  const [warn, setWarn]             = useState('')

  const tahunKej = kejohanan?.tarikhMula
    ? new Date(kejohanan.tarikhMula?.toDate?.() || kejohanan.tarikhMula).getFullYear()
    : new Date().getFullYear()

  const sudahDaftar = pendaftaranList
    .filter(p => p.acaraIds?.includes(acara.aceraId || acara.id))
    .map(p => idAtlet(p))

  const isAcaraTerbuka = acara.isTerbuka || acara.kategoriKod === 'TERBUKA'
  const isRelayAcara   = acara.jenisAcara === 'relay'

  const atletLayak = atletSekolah.filter(a => {
    if (a.isAktif === false) return false
    if (sudahDaftar.includes(idAtlet(a))) return false
    if (!['C','Campuran'].includes(acara.jantina) && a.jantina !== acara.jantina) return false
    const pRecAtlet   = pendaftaranList.find(p => samaIdAtlet(p, a))
    const overrideKat = pRecAtlet?.kategoriOverride || null
    // Atlet mungkin layak >1 kategori seumur (cth. PPKI: BDP12/BLP12/BPP12)
    const katLayak = overrideKat
      ? [overrideKat]
      : senaraiKategoriLayak(a.tarikhLahir, a.jantina, tahunKej, kategoriList).map(k => k.kod)
    if (isAcaraTerbuka) {
      const katTerbuka = acara.kategoriTerbuka || []
      if (katTerbuka.length === 0) return true  // terbuka semua kat
      return katLayak.some(kod => katTerbuka.includes(kod))
    }
    return katLayak.includes(acara.kategoriKod)
  })

  const relayInfo   = isRelayAcara ? hadRelayInfo(acara, kategoriList) : null
  const hadAcara    = isRelayAcara ? relayInfo.total : (acara.hadAtletPerSekolah || 2)

  const aceraId      = acara.aceraId || acara.id
  const sekolahSudah = pendaftaranList.filter(p => p.acaraIds?.includes(aceraId)).length

  // Pasukan yang sudah ada untuk acara relay ini (dari sekolah ini)
  const pasukanSedia = isRelayAcara
    ? [...new Set(pendaftaranList.filter(p => p.acaraIds?.includes(aceraId)).map(p => p.pasukanRelay || 'A'))]
    : []

  // Relay: slotBaki kira berdasarkan pasukan, bukan atlet
  const slotBaki = isRelayAcara
    ? (relayInfo.had - pasukanSedia.length)
    : (hadAcara - sekolahSudah)
  const pasukanAvail = PASUKAN_LABELS.filter(l => !pasukanSedia.includes(l))

  function toggleSelect(id) {
    setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])
  }

  async function handleSave() {
    setErr(''); setErrGate(''); setWarn('')
    if (isRelayAcara && pasukanAvail.length === 0) {
      return setErr(`Had ${PASUKAN_LABELS.length} pasukan sudah penuh.`)
    }
    if (isRelayAcara && !sahSaizPasukan(selected.length, relayInfo)) {
      return setErr(`Relay perlu ${teksSaizPasukan(relayInfo)} atlet. Pilih ${teksSaizPasukan(relayInfo)} atlet untuk Pasukan ${pasukanPilih}.`)
    }
    if (selected.length === 0) return setErr('Pilih sekurang-kurangnya seorang atlet.')

    // Kuota L/P acara campuran — semak SEMUA pilihan serentak (validasi per atlet tak nampak pilihan lain)
    const jantinaOf = id => atletSekolah.find(a => idAtlet(a) === id)?.jantina
    const mesejKuota = semakKuotaJantina(acara, {
      sediaAda: pendaftaranList.filter(p => p.acaraIds?.includes(aceraId)).map(p => p.jantina || jantinaOf(idAtlet(p))),
      dipilih: selected.map(jantinaOf),
    })
    if (mesejKuota) return setErr(mesejKuota)

    const kejohananId = kejohanan.id

    setValidating(true)
    let jadualWarning = ''
    try {
      for (const id of selected) {
        const atlet = atletSekolah.find(a => idAtlet(a) === id)
        if (!atlet) continue
        const hasil = await validasiPendaftaran({
          schoolId,
          noKP:           atlet.noKP,
          atletId:        id,
          tarikhLahir:    atlet.tarikhLahir,
          jantina:        atlet.jantina,
          kodSekolah:     atlet.kodSekolah,
          kejohananId,
          aceraId,
          kategoriId:     acara.kategoriKod,
          jenisAcara:     acara.jenisAcara,
          tahunKejohanan: tahunKej,
          bypassHeat:     false,
        })
        if (!hasil.valid) {
          setErr(`${atlet.nama || id} — ${hasil.mesej}`)
          setErrGate(hasil.gate)
          return
        }
        if (hasil.warning && !jadualWarning) jadualWarning = `${atlet.nama || id} — ${hasil.warning}`
      }
    } catch (e) {
      setErr('Ralat semasa validasi: ' + e.message)
      return
    } finally {
      setValidating(false)
    }
    if (jadualWarning) setWarn(jadualWarning)

    setSaving(true)
    try {
      const sekolahSnap = await getDoc(doc(db, 'tenants', schoolId, 'sekolah', atletSekolah[0]?.kodSekolah || ''))
      const sekolahDataLive = sekolahSnap.exists() ? sekolahSnap.data() : {}
      const bibPfx = sekolahDataLive.bibPrefix || atletSekolah[0]?.kodSekolah || 'BIB'
      const bibFmt = Number(sekolahDataLive.bibFormat) || 3

      const pendSnap = await getDocsPelayan(
        collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran')
      )
      const noBibSedia  = pendSnap.docs.map(d => d.data().noBib).filter(Boolean)
      const noBibAtlet  = atletSekolah.map(a => a.noBib).filter(Boolean)
      const senaraiNoBib = [...new Set([...noBibSedia, ...noBibAtlet])]

      const pendLiveById = {}
      pendSnap.docs.forEach(d => {
        const p = { id: d.id, ...d.data() }
        if (idAtlet(p)) pendLiveById[idAtlet(p)] = p
      })

      const toUpdate = []
      const toCreate = []
      for (const id of selected) {
        const atlet = atletSekolah.find(a => idAtlet(a) === id)
        if (!atlet) continue
        const pRec = pendLiveById[id]
        if (pRec) toUpdate.push({ id, pRec })
        else       toCreate.push({ atlet })
      }

      for (const { pRec } of toUpdate) {
        const acaraIds = [...new Set([...(pRec.acaraIds || []), aceraId])]
        const updateData = { acaraIds, updatedAt: serverTimestamp() }
        if (isRelayAcara) { updateData.pasukanRelay = pasukanPilih; updateData.isRelay = true }
        await updateDoc(
          doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', pRec.id),
          updateData
        )
      }

      if (toCreate.length > 0) {
        const kodSekolahCounter = atletSekolah[0]?.kodSekolah || bibPfx
        const counterRef = doc(db, 'tenants', schoolId, 'pendaftaran_counter', `${kejohananId}_${kodSekolahCounter}`)
        await runTransaction(db, async (transaction) => {
          const counterSnap = await transaction.get(counterRef)
          let lastNum = counterSnap.exists() ? (counterSnap.data().lastBibNum || 0) : 0
          senaraiNoBib.forEach(nb => {
            if (nb.startsWith(bibPfx)) {
              const n = parseInt(nb.slice(bibPfx.length), 10)
              if (!isNaN(n) && n > lastNum) lastNum = n
            }
          })

          for (const { atlet } of toCreate) {
            lastNum++
            const noBib = bibPfx + String(lastNum).padStart(bibFmt, '0')
            transaction.set(
              doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', idAtlet(atlet)),
              {
                noBib,
                ...medanIdAtlet(atlet),
                namaAtlet:   atlet.nama,
                ...(atlet.kelas ? { kelas: atlet.kelas } : {}),
                jantina:     atlet.jantina,
                tarikhLahir: atlet.tarikhLahir,
                kodSekolah:  atlet.kodSekolah,
                namaSekolah: sekolahDataLive.namaSekolah || atlet.kodSekolah,
                kategoriKod: (() => {
                  // Ikut kategori acara yang didaftar jika atlet memang layak untuknya
                  const layak = senaraiKategoriLayak(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList).map(k => k.kod)
                  if (!isAcaraTerbuka && layak.includes(acara.kategoriKod)) return acara.kategoriKod
                  return layak[0] || null
                })(),
                acaraIds:    [aceraId],
                isAktif:     true,
                isRelay:     isRelayAcara,
                ...(isRelayAcara ? { pasukanRelay: pasukanPilih } : {}),
                createdAt:   serverTimestamp(),
                updatedAt:   serverTimestamp(),
              }
            )
          }

          transaction.set(counterRef, {
            lastBibNum:  lastNum,
            bibPrefix:   bibPfx,
            kodSekolah:  kodSekolahCounter,
            kejohananId,
            updatedAt:   serverTimestamp(),
          })
        })
      }

      onSaved(); onClose()
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 shrink-0">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-bold text-gray-800">Daftar ke Acara</h2>
              <p className="text-xs text-gray-500 mt-0.5 font-semibold">
                {acara.namaAcara} — Kat {acara.kategoriKod} {acara.jantina==='L'?'Lelaki':acara.jantina==='P'?'Perempuan':'Campuran'}
                {acara.kuotaJantina && ` · Kuota ${teksKuotaJantina(acara)}`}
              </p>
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
          </div>
          <div className="flex gap-2 mt-2 flex-wrap items-center">
            <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${
              slotBaki > 0 ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'
            }`}>
              {isRelayAcara
                ? slotBaki > 0
                  ? `${pasukanSedia.length}/${relayInfo.had} pasukan · ${sekolahSudah}/${hadAcara} atlet`
                  : `PENUH — ${relayInfo.had} pasukan`
                : slotBaki > 0
                  ? `${sekolahSudah}/${hadAcara} slot`
                  : `${sekolahSudah}/${hadAcara} PENUH`
              }
            </span>
            {isRelayAcara && slotBaki > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-gray-500 font-medium">Daftar sebagai:</span>
                <div className="flex gap-1">
                  {pasukanAvail.slice(0, relayInfo.had).map(l => (
                    <button key={l} onClick={() => { setPasukanPilih(l); setSelected([]) }}
                      className={`text-[10px] font-black px-2 py-0.5 rounded border transition-colors ${pasukanPilih === l ? 'bg-[#003399] text-white border-[#003399]' : 'bg-white text-gray-600 border-gray-300 hover:border-[#003399]'}`}>
                      Pasukan {l}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-3">
          {slotBaki <= 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-red-600 font-semibold">Had pendaftaran sekolah ini penuh.</p>
              <p className="text-xs text-gray-400 mt-1">Maks {hadAcara} atlet dari sekolah ini untuk acara ini.</p>
            </div>
          ) : atletLayak.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-gray-500">Tiada atlet yang layak.</p>
              <p className="text-xs text-gray-400 mt-1">Semak: jantina, kategori (umur), dan sama ada sudah didaftarkan.</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="text-[10px] text-gray-400 uppercase tracking-widest font-bold mb-2">
                {isRelayAcara ? `Pilih ${teksSaizPasukan(relayInfo)} Atlet — Pasukan ${pasukanPilih} (${selected.length}/${relayInfo.saiz + relayInfo.simpanan})` : `Pilih Atlet (${atletLayak.length} layak)`}
              </p>
              {atletLayak.map(a => {
                const katKira = isAcaraTerbuka ? null : (kiraKategori(a.tarikhLahir, a.jantina, tahunKej, kategoriList) || a.kategoriKod)
                const isSelected  = selected.includes(idAtlet(a))
                const maxPilih    = isRelayAcara ? relayInfo.saiz + relayInfo.simpanan : slotBaki
                const willExceed  = !isSelected && selected.length >= maxPilih
                return (
                  <button key={idAtlet(a)} type="button"
                    onClick={() => !willExceed && toggleSelect(idAtlet(a))}
                    disabled={willExceed}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border transition-all ${
                      isSelected ? 'border-[#003399] bg-blue-50'
                      : willExceed ? 'border-gray-100 bg-gray-50 opacity-40 cursor-not-allowed'
                      : 'border-gray-200 hover:border-gray-300'
                    }`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center transition-colors ${isSelected?'border-[#003399] bg-[#003399]':'border-gray-300'}`}>
                        {isSelected && <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                      </div>
                      <div className="min-w-0 text-left">
                        <p className="text-xs font-bold text-gray-800 truncate">{a.nama || <span className="text-gray-400 italic">Tiada nama</span>}</p>
                        <p className="text-[9px] text-gray-400 font-mono">{a.kelas ? <span className="font-sans font-semibold text-gray-600">{a.kelas} · </span> : null}{a.noKP || a.atletId}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {katKira && <KategoriBadge kat={katKira} kategoriList={kategoriList} />}
                      <JantinaBadge j={a.jantina} />
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {selected.length > 0 && (
          <div className="px-5 py-2 bg-blue-50 border-t border-blue-100 shrink-0">
            <p className="text-xs font-semibold text-[#003399]">{selected.length} atlet dipilih</p>
          </div>
        )}

        {err && (
          <div className="mx-5 mb-2 bg-red-50 border border-red-200 rounded-lg overflow-hidden">
            {errGate && (
              <div className="px-3 py-1 bg-red-100 border-b border-red-200 flex items-center gap-1.5">
                <span className="text-[9px] font-black text-red-600 font-mono">{errGate}</span>
                <span className="text-[9px] text-red-500">Gagal</span>
              </div>
            )}
            <p className="text-red-700 text-xs px-3 py-2">{err}</p>
          </div>
        )}

        {warn && !err && (
          <div className="mx-5 mb-2 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
            <p className="text-amber-800 text-xs">{warn}</p>
          </div>
        )}

        <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
          <button onClick={handleSave}
            disabled={saving || validating || selected.length === 0 || slotBaki <= 0}
            className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50 flex items-center gap-2">
            {validating ? (
              <><svg className="w-3.5 h-3.5 animate-spin" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>Menyemak…</>
            ) : saving ? 'Mendaftar…' : `Daftar ${selected.length} Atlet`}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: Tukar Kategori Atlet ─────────────────────────────────────────────

function TukarKategoriModal({ atlet, schoolId, kejohananId, tahunKej, kategoriList, myPendaftaran, onClose, onSaved }) {
  const pRec = myPendaftaran.find(p => samaIdAtlet(p, atlet))
  const katSemasa = pRec?.kategoriOverride || kiraKategori(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList)
  const acaraCount = (pRec?.acaraIds || []).length

  // Kategori sama umur (cth. PPKI: BDP12/BLP12/BPP12) atau lebih tinggi — ikut jantina
  const katSemasakObj = kategoriList.find(k => (k.kod || k.id) === katSemasa)
  const umurHadSemasa = Number(katSemasakObj?.umurHad || 0)
  const katAtas = kategoriList.filter(k => {
    if (!k.kod || !k.umurHad) return false
    if (k.kod === katSemasa) return false
    const lbl = (k.label || k.nama || k.kod || '').toUpperCase()
    if (lbl.includes('OPEN')) return false
    if (!padanJantina(k, atlet.jantina)) return false
    return Number(k.umurHad) >= umurHadSemasa
  }).sort((a, b) => Number(a.umurHad) - Number(b.umurHad))

  const [pilihan, setPilihan] = useState('')
  const [warnPadam, setWarnPadam] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  async function doSimpan() {
    if (!pilihan) return setErr('Pilih kategori baru.')
    if ((pRec?.acaraKunci || []).length > 0 || atletDikunci(atlet))
      return setErr('🔒 Murid ini sudah dalam start list — hanya pentadbir boleh menukar kategori.')
    setSaving(true)
    try {
      const pendRef = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', pRec?.id || idAtlet(atlet))

      if (pRec) {
        // Padam semua pendaftaran acara lama, set override
        await updateDoc(pendRef, {
          kategoriOverride: pilihan,
          kategoriKod: pilihan,
          acaraIds: [],
          updatedAt: serverTimestamp(),
        })
      } else {
        // Belum ada rekod pendaftaran — cipta baru dengan override
        await setDoc(pendRef, {
          ...medanIdAtlet(atlet),
          namaAtlet: atlet.nama,
          jantina: atlet.jantina,
          tarikhLahir: atlet.tarikhLahir,
          kodSekolah: atlet.kodSekolah,
          kategoriKod: pilihan,
          kategoriOverride: pilihan,
          acaraIds: [],
          isAktif: true,
          isRelay: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      }
      onSaved(); onClose()
    } catch (e) { setErr(e.message) }
    finally { setSaving(false) }
  }

  async function doRemoveOverride() {
    setSaving(true)
    try {
      const pendRef = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', pRec?.id || idAtlet(atlet))
      if (pRec) {
        const katAsal = kiraKategori(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList)
        await updateDoc(pendRef, {
          kategoriOverride: null,
          kategoriKod: katAsal || null,
          acaraIds: [],
          updatedAt: serverTimestamp(),
        })
      }
      onSaved(); onClose()
    } catch (e) { setErr(e.message) }
    finally { setSaving(false) }
  }

  function handleSimpan() {
    if (acaraCount > 0) setWarnPadam(true)
    else doSimpan()
  }

  const katAsal = kiraKategori(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList)
  const adaOverride = !!pRec?.kategoriOverride

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-800">Tukar Kategori Atlet</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-2xl leading-none">×</button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div className="bg-gray-50 rounded-xl px-4 py-3">
            <p className="text-xs font-bold text-gray-800">{atlet.nama}</p>
            <p className="text-[10px] font-mono text-gray-400">{atlet.noKP || atlet.atletId}</p>
            <div className="flex items-center gap-2 mt-2">
              <span className="text-[10px] text-gray-500">Kategori asal:</span>
              <KategoriBadge kat={katAsal} kategoriList={kategoriList} />
              {adaOverride && (
                <>
                  <span className="text-[10px] text-gray-400">→</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-300">
                    Override: {pRec.kategoriOverride}
                  </span>
                </>
              )}
            </div>
          </div>

          {warnPadam ? (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
              <p className="text-xs font-bold text-amber-800">Amaran — Pendaftaran Akan Dipadam</p>
              <p className="text-xs text-amber-700 leading-relaxed">
                Atlet ini mempunyai <strong>{acaraCount} pendaftaran acara</strong> sedia ada.
                Tukar kategori akan <strong>memadamkan semua pendaftaran</strong> tersebut.
              </p>
              <div className="flex gap-2">
                <button onClick={() => setWarnPadam(false)} disabled={saving}
                  className="flex-1 px-3 py-2 text-xs font-bold border border-amber-300 text-amber-700 rounded-lg hover:bg-amber-100">
                  Batal
                </button>
                <button onClick={doSimpan} disabled={saving}
                  className="flex-1 px-3 py-2 text-xs font-bold bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50">
                  {saving ? 'Memproses…' : 'Teruskan & Padam'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {katAtas.length === 0 ? (
                <div className="bg-gray-50 rounded-xl px-4 py-3 text-center">
                  <p className="text-xs text-gray-500">Tiada kategori lebih tinggi tersedia.</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Pilih Kategori Baru (ke atas sahaja)</p>
                  {katAtas.map(k => {
                    const kod = k.kod || k.id
                    const label = k.label || k.nama || kod
                    return (
                      <button key={kod} type="button" onClick={() => setPilihan(kod)}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border transition-all ${
                          pilihan === kod ? 'border-[#003399] bg-blue-50' : 'border-gray-200 hover:border-gray-300'
                        }`}>
                        <div className="flex items-center gap-2">
                          <div className={`w-4 h-4 rounded-full border-2 shrink-0 transition-colors ${pilihan === kod ? 'border-[#003399] bg-[#003399]' : 'border-gray-300'}`}>
                            {pilihan === kod && <svg className="w-full h-full text-white p-0.5" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                          </div>
                          <span className="text-xs font-bold text-gray-800">{label}</span>
                        </div>
                        <span className="text-[10px] text-gray-400">Bwh {k.umurHad} tahun</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {adaOverride && (
                <button onClick={() => { if (acaraCount > 0) setWarnPadam(true); else doRemoveOverride() }}
                  disabled={saving}
                  className="w-full px-3 py-2 text-xs font-bold border border-red-200 text-red-600 rounded-lg hover:bg-red-50 disabled:opacity-50">
                  Buang Override — Kembali ke {katAsal}
                </button>
              )}

              {err && <p className="text-xs text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">{err}</p>}
            </>
          )}
        </div>
        {!warnPadam && (
          <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2">
            <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">Batal</button>
            {katAtas.length > 0 && (
              <button onClick={handleSimpan} disabled={saving || !pilihan}
                className="px-5 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
                {saving ? 'Menyimpan…' : 'Simpan Kategori'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Modal: Buang Atlet dari Acara ────────────────────────────────────────────

function BuangDaftarModal({ atlet, acara, pRec, schoolId, kejohananId, onClose, onSaved, semuaPasukan = [] }) {
  const [saving, setSaving] = useState(false)
  const isRelay   = acara.jenisAcara === 'relay'
  const pasukan   = atlet?.pasukanRelay || pRec?.pasukanRelay || null
  // semuaPasukan = semua ahli pasukan yang sama (untuk buang keseluruhan pasukan)
  const ahliSamaPasukan = semuaPasukan.filter(p => p.pasukanRelay === pasukan)

  const aceraIdBuang = acara.aceraId || acara.id
  const berkunci = isRelay
    ? ahliSamaPasukan.some(a => acaraDikunci(a, aceraIdBuang)) || acaraDikunci(pRec, aceraIdBuang)
    : acaraDikunci(pRec, aceraIdBuang)

  async function buangSeorang() {
    if (berkunci) return alert('Start list acara ini sudah dijana — murid tidak boleh dikeluarkan. Hubungi pentadbir.')
    setSaving(true)
    try {
      const docId   = pRec.id || pRec.noKP
      const aceraId = acara.aceraId || acara.id
      const acaraBaru = (pRec.acaraIds || []).filter(id => id !== aceraId)
      const ref = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', docId)
      if (acaraBaru.length === 0) {
        await deleteDoc(ref)
      } else {
        await updateDoc(ref, { acaraIds: acaraBaru, pasukanRelay: null, updatedAt: serverTimestamp() })
      }
      onSaved(); onClose()
    } catch (e) { alert(e.message); setSaving(false) }
  }

  async function buangPasukan() {
    if (berkunci) return alert('Start list acara ini sudah dijana — pasukan tidak boleh dikeluarkan. Hubungi pentadbir.')
    setSaving(true)
    try {
      const aceraId = acara.aceraId || acara.id
      const batch = writeBatch(db)
      for (const ahli of ahliSamaPasukan) {
        const docId = ahli.id || ahli.noKP
        const acaraBaru = (ahli.acaraIds || []).filter(id => id !== aceraId)
        const ref = doc(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran', docId)
        if (acaraBaru.length === 0) {
          batch.delete(ref)
        } else {
          batch.update(ref, { acaraIds: acaraBaru, pasukanRelay: null, updatedAt: serverTimestamp() })
        }
      }
      await batch.commit()
      onSaved(); onClose()
    } catch (e) { alert(e.message); setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-5 text-center">
        <div className="w-11 h-11 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-3">
          <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6" />
          </svg>
        </div>
        <h3 className="text-sm font-bold text-gray-800 mb-1">Buang Pendaftaran?</h3>
        {berkunci ? (
          <>
            <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 mb-4">
              🔒 Start list <strong>{acara.namaAcara}</strong> sudah dijana — murid tidak boleh dikeluarkan.
              Hubungi pentadbir jika perlu.
            </p>
            <button onClick={onClose} className="w-full py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Tutup</button>
          </>
        ) : isRelay && pasukan ? (
          <>
            <p className="text-xs text-gray-500 mb-1">
              <strong>{atlet?.namaAtlet || atlet?.nama}</strong> — Pasukan <strong>{pasukan}</strong>
            </p>
            <p className="text-xs text-gray-400 mb-4">Buang atlet ini sahaja, atau buang keseluruhan Pasukan {pasukan} ({ahliSamaPasukan.length} atlet)?</p>
            <div className="flex flex-col gap-2">
              <button onClick={buangSeorang} disabled={saving}
                className="w-full py-2 text-xs font-bold bg-orange-500 text-white rounded-lg hover:bg-orange-600 disabled:opacity-50">
                {saving ? 'Membuang…' : `Buang Atlet Ini Sahaja`}
              </button>
              <button onClick={buangPasukan} disabled={saving}
                className="w-full py-2 text-xs font-bold bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-50">
                {saving ? 'Membuang…' : `Buang Keseluruhan Pasukan ${pasukan} (${ahliSamaPasukan.length} atlet)`}
              </button>
              <button onClick={onClose} className="w-full py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Batal</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-xs text-gray-500 mb-4">
              Buang <strong>{atlet?.namaAtlet || atlet?.nama}</strong> dari <strong>{acara.namaAcara}</strong>?
            </p>
            <div className="flex gap-2">
              <button onClick={onClose} className="flex-1 py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Batal</button>
              <button onClick={buangSeorang} disabled={saving}
                className="flex-1 py-2 text-xs font-bold bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-50">
                {saving ? 'Membuang…' : 'Buang'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ─── Modal: Pilih Acara untuk SATU atlet (aliran murid → acara) ───────────────
// Untuk pengguna baru: hanya acara yang atlet LAYAK (jantina + kategori umur)
// dipapar. Tanda = daftar, buang tanda = keluarkan. Setiap acara baharu disemak
// melalui validasiPendaftaran (8 gate) satu demi satu sebelum ditulis.
// Relay/kumpulan kekal di tab Daftar Acara (perlu pilih ahli pasukan serentak).

function labelKategori(kod, kategoriList) {
  const k = kategoriList.find(x => (x.kod || x.id) === kod)
  const t = String(k?.label || k?.nama || kod || '')
  return t.replace(/^[LP]-THN(\d+)$/i, 'Tahun $1').replace(/^[LP]-T(\d+)$/i, 'Tingkatan $1')
}

function PilihAcaraAtletModal({ atlet, schoolId, kejohanan, tahunKej, kategoriList, acaraList, myPendaftaran, onClose, onSaved }) {
  const pRec     = myPendaftaran.find(p => samaIdAtlet(p, atlet)) || null
  const sedia    = useMemo(() => new Set(pRec?.acaraIds || []), [pRec])
  const [pilih, setPilih]   = useState(() => new Set(pRec?.acaraIds || []))
  const [saving, setSaving] = useState(false)
  const [err, setErr]       = useState('')
  const [warn, setWarn]     = useState('')

  const override = pRec?.kategoriOverride || null
  const katLayak = override
    ? [override]
    : senaraiKategoriLayak(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList).map(k => k.kod)
  const katUtama = katLayak[0] || null
  const katObj   = kategoriList.find(k => (k.kod || k.id) === katUtama)
  const hadIndividu = katObj?.hadAcaraIndividu ?? 3

  const layak = acaraList.filter(a => {
    if (a.parentAcaraId || a.isAktif === false) return false
    if (!['C', 'Campuran'].includes(a.jantina) && a.jantina !== atlet.jantina) return false
    if (a.isTerbuka || a.kategoriKod === 'TERBUKA') {
      const kt = a.kategoriTerbuka || []
      return kt.length === 0 || katLayak.some(k => kt.includes(k))
    }
    return katLayak.includes(a.kategoriKod)
  }).sort((a, b) => (Number(a.noAcara) || 0) - (Number(b.noAcara) || 0))

  const individu = layak.filter(a => !acaraIsKumpulan(a))
  const kumpulan = layak.filter(a => acaraIsKumpulan(a))
  const idOf     = a => a.aceraId || a.id
  const bilDipilih = individu.filter(a => pilih.has(idOf(a))).length

  const bilSekolah = aid => myPendaftaran.filter(p => (p.acaraIds || []).includes(aid)).length

  function togol(aid) {
    setErr('')
    if (acaraDikunci(pRec, aid) && pilih.has(aid)) {
      return setErr('🔒 Start list acara ini sudah dijana — murid tidak boleh dikeluarkan. Hubungi pentadbir.')
    }
    setPilih(s => {
      const n = new Set(s)
      if (n.has(aid)) n.delete(aid)
      else n.add(aid)
      return n
    })
  }

  const tambah = individu.filter(a => pilih.has(idOf(a)) && !sedia.has(idOf(a)))
  const buang  = individu.filter(a => !pilih.has(idOf(a)) && sedia.has(idOf(a)))
  const adaUbah = tambah.length > 0 || buang.length > 0

  async function simpan() {
    setErr(''); setWarn('')
    if (bilDipilih > hadIndividu) return setErr(`Maksimum ${hadIndividu} acara individu bagi setiap murid.`)
    setSaving(true)
    const kejId = kejohanan.id
    const ref   = doc(db, 'tenants', schoolId, 'kejohanan', kejId, 'pendaftaran', pRec?.id || idAtlet(atlet))
    let berjaya = 0
    try {
      // 1) Buang dulu — kosongkan had sebelum tambah acara baharu
      if (buang.length > 0) {
        const buangIds = new Set(buang.map(idOf))
        const baki = (pRec?.acaraIds || []).filter(id => !buangIds.has(id))
        // Kosong + tiada tambahan → padam. Ada tambahan → kekalkan doc (BIB tidak bertukar)
        if (baki.length === 0 && tambah.length === 0) await deleteDoc(ref)
        else await updateDoc(ref, { acaraIds: baki, updatedAt: serverTimestamp() })
      }

      // 2) Tambah satu demi satu — validasi baca data TERKINI selepas setiap tulis
      let adaDoc = !!pRec
      let amaran = ''
      for (const a of tambah) {
        const aid = idOf(a)
        const hasil = await validasiPendaftaran({
          schoolId, noKP: atlet.noKP, atletId: idAtlet(atlet), tarikhLahir: atlet.tarikhLahir, jantina: atlet.jantina,
          kodSekolah: atlet.kodSekolah, kejohananId: kejId, aceraId: aid,
          kategoriId: a.kategoriKod, jenisAcara: a.jenisAcara, tahunKejohanan: tahunKej, bypassHeat: false,
        })
        if (!hasil.valid) {
          throw new Error(`${a.namaAcara} — ${hasil.mesej}`)
        }
        if (hasil.warning && !amaran) amaran = `${a.namaAcara} — ${hasil.warning}`

        if (adaDoc) {
          const snap = await getDoc(ref)
          const ids  = [...new Set([...(snap.data()?.acaraIds || []), aid])]
          await updateDoc(ref, { acaraIds: ids, updatedAt: serverTimestamp() })
        } else {
          // Doc pendaftaran baharu — nombor BIB dalaman ikut kaunter sekolah (sama seperti DaftarModal)
          const sekolahSnap = await getDoc(doc(db, 'tenants', schoolId, 'sekolah', atlet.kodSekolah))
          const skl    = sekolahSnap.exists() ? sekolahSnap.data() : {}
          const bibPfx = skl.bibPrefix || atlet.kodSekolah || 'BIB'
          const bibFmt = Number(skl.bibFormat) || 3
          const pendSnap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'kejohanan', kejId, 'pendaftaran'))
          const senaraiNoBib = pendSnap.docs.map(d => d.data().noBib).filter(Boolean)
          const counterRef = doc(db, 'tenants', schoolId, 'pendaftaran_counter', `${kejId}_${atlet.kodSekolah}`)
          await runTransaction(db, async tx => {
            const c = await tx.get(counterRef)
            let lastNum = c.exists() ? (c.data().lastBibNum || 0) : 0
            senaraiNoBib.forEach(nb => {
              if (nb.startsWith(bibPfx)) {
                const n = parseInt(nb.slice(bibPfx.length), 10)
                if (!isNaN(n) && n > lastNum) lastNum = n
              }
            })
            lastNum++
            const isTerbuka = a.isTerbuka || a.kategoriKod === 'TERBUKA'
            tx.set(ref, {
              noBib:       bibPfx + String(lastNum).padStart(bibFmt, '0'),
              ...medanIdAtlet(atlet),
              namaAtlet:   atlet.nama,
              ...(atlet.kelas ? { kelas: atlet.kelas } : {}),
              jantina:     atlet.jantina,
              tarikhLahir: atlet.tarikhLahir,
              kodSekolah:  atlet.kodSekolah,
              namaSekolah: skl.namaSekolah || atlet.kodSekolah,
              kategoriKod: (!isTerbuka && katLayak.includes(a.kategoriKod)) ? a.kategoriKod : katUtama,
              ...(override ? { kategoriOverride: override } : {}),
              acaraIds:    [aid],
              isAktif:     true,
              isRelay:     false,
              createdAt:   serverTimestamp(),
              updatedAt:   serverTimestamp(),
            })
            tx.set(counterRef, { lastBibNum: lastNum, bibPrefix: bibPfx, kodSekolah: atlet.kodSekolah, kejohananId: kejId, updatedAt: serverTimestamp() })
          })
          adaDoc = true
        }
        berjaya++
      }
      if (amaran) setWarn(amaran)
      onSaved(`${atlet.nama}: ${tambah.length ? `${tambah.length} acara ditambah` : ''}${tambah.length && buang.length ? ', ' : ''}${buang.length ? `${buang.length} dikeluarkan` : ''}.`)
      if (!amaran) onClose()
    } catch (e) {
      // Doc ditinggal tanpa acara (semua ditukar, tambahan gagal) → padam supaya tiada rekod kosong
      const snap = await getDoc(ref).catch(() => null)
      if (snap?.exists() && (snap.data().acaraIds || []).length === 0) await deleteDoc(ref).catch(() => {})
      setErr(berjaya > 0 ? `${berjaya} acara sudah disimpan. Yang gagal: ${e.message}` : e.message)
      if (berjaya > 0 || buang.length > 0) onSaved(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 shrink-0 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900 truncate">{atlet.nama}</h2>
            <p className="text-sm text-gray-600 mt-0.5">
              {atlet.kelas ? `${atlet.kelas} · ` : ''}{atlet.jantina === 'L' ? 'Lelaki' : 'Perempuan'} · {katUtama ? labelKategori(katUtama, kategoriList) : 'Kategori tidak dapat ditentukan'}
            </p>
          </div>
          <button onClick={onClose} aria-label="Tutup" className="text-gray-400 hover:text-gray-700 text-2xl leading-none min-w-[44px] min-h-[44px]">×</button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">
          {!katUtama ? (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              Umur murid ini di luar kategori kejohanan. Semak tarikh lahir (butang Edit).
            </p>
          ) : individu.length === 0 && kumpulan.length === 0 ? (
            <p className="text-sm text-gray-600 bg-gray-50 rounded-xl px-4 py-6 text-center">
              Tiada acara untuk {labelKategori(katUtama, kategoriList)} {atlet.jantina === 'L' ? 'Lelaki' : 'Perempuan'} lagi.
              <br />Hubungi penganjur.
            </p>
          ) : (
            <>
              {individu.length > 0 && (
                <div>
                  <p className="text-sm font-semibold text-gray-800 mb-2">
                    Tanda acara yang murid ini masuk <span className="text-gray-500 font-normal">(maks {hadIndividu})</span>
                  </p>
                  <div className="space-y-2">
                    {individu.map(a => {
                      const aid  = idOf(a)
                      const on   = pilih.has(aid)
                      const had  = Number(a.hadAtletPerSekolah) || 2
                      const isi  = bilSekolah(aid) - (sedia.has(aid) ? 1 : 0) + (on ? 1 : 0)
                      const penuh = !on && (isi >= had || bilDipilih >= hadIndividu)
                      return (
                        <button key={aid} type="button" onClick={() => !penuh && togol(aid)} disabled={penuh}
                          aria-pressed={on}
                          className={`w-full min-h-[52px] flex items-center gap-3 px-3 py-2 rounded-xl border-2 text-left transition-colors ${
                            on ? 'border-[#003399] bg-blue-50' : penuh ? 'border-gray-100 bg-gray-50 opacity-50 cursor-not-allowed' : 'border-gray-200 hover:border-gray-300'
                          }`}>
                          <span className={`w-6 h-6 rounded-md border-2 shrink-0 flex items-center justify-center ${on ? 'border-[#003399] bg-[#003399]' : 'border-gray-300 bg-white'}`}>
                            {on && <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-bold text-gray-900">{a.namaAcara}</span>
                            <span className="block text-xs text-gray-500">#{a.noAcara || aid}{acaraDikunci(pRec, aid) ? ' · 🔒 start list dijana' : sedia.has(aid) ? ' · sudah berdaftar' : ''}</span>
                          </span>
                          <span className={`text-xs font-semibold shrink-0 ${isi >= had ? 'text-red-600' : 'text-gray-500'}`}>
                            {isi}/{had} tempat
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {kumpulan.length > 0 && (
                <div className="bg-gray-50 rounded-xl px-4 py-3">
                  <p className="text-sm font-semibold text-gray-800">Acara pasukan (relay)</p>
                  <ul className="mt-1 text-sm text-gray-700 space-y-0.5">
                    {kumpulan.map(a => (
                      <li key={idOf(a)}>
                        {a.namaAcara}{sedia.has(idOf(a)) ? <b className="text-green-700"> · sudah dalam pasukan</b> : ''}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-gray-500 mt-2">Pasukan didaftar sekali gus di tab <b>Daftar Acara</b> (pilih semua ahli).</p>
                </div>
              )}
            </>
          )}
        </div>

        {err && <p role="alert" className="mx-5 mb-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{err}</p>}
        {warn && !err && <p className="mx-5 mb-2 text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">{warn}</p>}

        <div className="px-5 py-3 border-t border-gray-100 flex justify-end gap-2 shrink-0">
          <button onClick={onClose} className="min-h-[44px] px-4 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-lg">
            {warn && !err ? 'Tutup' : 'Batal'}
          </button>
          <button onClick={simpan} disabled={saving || !adaUbah}
            className="min-h-[44px] px-6 text-sm font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
            {saving ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Tab 1: Urus Atlet ────────────────────────────────────────────────────────

function TabAtlet({ schoolId, kodSekolah, sekolahData, tahunKej, kategoriList, kejohananId, myPendaftaran, onRefreshPend, onRefreshAtlet, pakaiBib = true,
                   kejohanan = null, acaraList = [], isDikunci = false, modRumah = false, pakaiNoKP = true }) {
  const [atletList,      setAtletList]      = useState([])
  const [loading,        setLoading]        = useState(false)
  const [filterJ,        setFilterJ]        = useState('semua')
  const [search,         setSearch]         = useState('')
  const [modal,          setModal]          = useState(null) // null | { type: 'add'|'edit', data? }
  const [showImport,     setShowImport]     = useState(false)
  const [toast,          setToast]          = useState('')
  const [confirmDel,     setConfirmDel]     = useState(null)
  const [tukarKatAtlet,  setTukarKatAtlet]  = useState(null)
  const [pilihAcara,     setPilihAcara]     = useState(null)
  // Senarai Kelas Standard (tetapan/kelas) — kosong = taip bebas
  const [kelasStandard,  setKelasStandard]  = useState([])
  useEffect(() => {
    if (schoolId && modRumah) bacaKelasStandard(schoolId).then(cfg => setKelasStandard(senaraiStandard(cfg)))
  }, [schoolId, modRumah])

  // Pendaftaran tutup: tarikh tamat lepas (kecuali admin Buka Daftar) atau sudah disahkan
  const tamatDaftar = kejohanan?.tarikhTamatDaftar && new Date() > new Date(kejohanan.tarikhTamatDaftar)
  const bolehPilihAcara = !!kejohanan && !isDikunci && !(tamatDaftar && !sekolahData?.bypassDeadline)
  const namaAcaraMap = useMemo(
    () => Object.fromEntries(acaraList.map(a => [a.aceraId || a.id, a.namaAcara || a.id])),
    [acaraList])
  const [confirmResetAll, setConfirmResetAll] = useState(false)
  const [resetAllSaving,  setResetAllSaving]  = useState(false)

  function showToast(msg) {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const fetchAtlet = useCallback(async () => {
    if (!schoolId || !kodSekolah) return
    setLoading(true)
    try {
      const snap = await getDocs(
        query(collection(db, 'tenants', schoolId, 'atlet'), where('kodSekolah', '==', kodSekolah))
      )
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      data.sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'ms'))
      setAtletList(data)
    } catch (e) { console.error('fetchAtlet:', e) }
    finally { setLoading(false) }
  }, [schoolId, kodSekolah])

  useEffect(() => { fetchAtlet() }, [fetchAtlet])

  async function padamSemuaAtlet() {
    if (!schoolId || !kodSekolah || !kejohananId) return
    setResetAllSaving(true)
    try {
      // Load atlet + pendaftaran sekolah ini
      const [atletSnap, pendSnap] = await Promise.all([
        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'atlet'), where('kodSekolah', '==', kodSekolah))),
        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohananId, 'pendaftaran'), where('kodSekolah', '==', kodSekolah))),
      ])
      // Murid dalam start list (Kunci Murid) DILANGKAU — hanya pentadbir boleh padam
      const idKunci = new Set(pendSnap.docs.filter(d => (d.data().acaraKunci || []).length > 0).map(d => idAtlet(d.data())))
      const atletPadam = atletSnap.docs.filter(d => d.data().dikunci !== true && !idKunci.has(d.id))
      const pendPadam  = pendSnap.docs.filter(d => !idKunci.has(idAtlet(d.data())))
      const dilangkau  = atletSnap.size - atletPadam.length
      // Batch delete — max 500 per batch
      const allRefs = [
        ...atletPadam.map(d => d.ref),
        ...pendPadam.map(d => d.ref),
      ]
      for (let i = 0; i < allRefs.length; i += 490) {
        const batch = writeBatch(db)
        allRefs.slice(i, i + 490).forEach(ref => batch.delete(ref))
        await batch.commit()
      }
      // Padam counter
      const counterRef = doc(db, 'tenants', schoolId, 'pendaftaran_counter', `${kejohananId}_${kodSekolah}`)
      await deleteDoc(counterRef).catch(() => {})
      showToast(`${atletPadam.length} atlet + ${pendPadam.length} pendaftaran dipadam.` +
        (dilangkau ? ` ${dilangkau} murid dalam start list dikekalkan (🔒).` : ''))
      setConfirmResetAll(false)
      fetchAtlet()
      onRefreshPend()
    } catch (e) {
      showToast('Gagal padam: ' + e.message)
    } finally {
      setResetAllSaving(false)
    }
  }

  const filtered = atletList.filter(a => {
    if (filterJ !== 'semua' && a.jantina !== filterJ) return false
    if (search) {
      const q = search.toLowerCase()
      return a.nama?.toLowerCase().includes(q) || a.noKP?.includes(q) || a.atletId?.toLowerCase().includes(q) || a.noBib?.toLowerCase().includes(q) || a.kelas?.toLowerCase().includes(q)
    }
    return true
  })

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex flex-wrap gap-2 items-center">
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Cari nama / kelas / No. KP / BIB…"
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#003399]/25" />
          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-[10px] bg-white">
            {['semua','L','P'].map(f => (
              <button key={f} onClick={() => setFilterJ(f)}
                className={`px-2.5 py-1.5 font-semibold transition-colors ${filterJ===f?'bg-[#003399] text-white':'text-gray-500 hover:bg-gray-50'}`}>
                {f === 'semua' ? 'L+P' : f}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setConfirmResetAll(true)}
            className="flex items-center gap-2 px-3 py-2 border border-red-300 text-red-600 text-xs font-bold rounded-lg hover:bg-red-50">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
            Padam Semua
          </button>
          <button onClick={() => setShowImport(true)}
            className="flex items-center gap-2 px-4 py-2 border border-[#003399] text-[#003399] text-xs font-bold rounded-lg hover:bg-blue-50">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            Import Excel
          </button>
          <button onClick={() => setModal({ type: 'add' })}
            className="flex items-center gap-2 px-4 py-2 bg-[#003399] text-white text-xs font-bold rounded-lg hover:bg-[#002288]">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
            Tambah Atlet
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { l:'Jumlah', v:filtered.length, c:'text-[#003399]', bg:'bg-blue-50' },
          { l:'Lelaki',  v:filtered.filter(a=>a.jantina==='L').length, c:'text-blue-700', bg:'bg-blue-50' },
          { l:'Perempuan', v:filtered.filter(a=>a.jantina==='P').length, c:'text-pink-700', bg:'bg-pink-50' },
        ].map(s => (
          <div key={s.l} className={`${s.bg} rounded-xl px-3 py-2 text-center`}>
            <p className={`text-xl font-black ${s.c}`}>{s.v}</p>
            <p className="text-[9px] text-gray-500 uppercase tracking-wide">{s.l}</p>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-10 text-center text-sm text-gray-400">Memuatkan…</div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-gray-400">
            {atletList.length === 0 ? 'Tiada atlet. Tambah atlet baru.' : 'Tiada hasil carian.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  {PAKAI_BIB && <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">BIB</th>}
                  <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Nama</th>
                  <th className="px-3 py-2.5 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide">J</th>
                  <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Tarikh Lahir</th>
                  <th className="px-3 py-2.5 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide">Kategori</th>
                  {kejohanan && <th className="px-3 py-2.5 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Acara</th>}
                  <th className="px-3 py-2.5 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide">Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(a => {
                  const katAuto    = kiraKategori(a.tarikhLahir, a.jantina, tahunKej, kategoriList)
                  const pRec       = myPendaftaran.find(p => samaIdAtlet(p, a))
                  const override   = pRec?.kategoriOverride || null
                  const katVal     = override || katAuto || a.kategoriKod || ''
                  return (
                    <tr key={idAtlet(a)} className={`border-b border-gray-50 hover:bg-gray-50/50 transition-colors ${!a.isAktif?'opacity-50':''}`}>
                      {PAKAI_BIB && (
                        <td className="px-3 py-2.5">
                          <span className="text-[10px] font-black font-mono text-[#003399] bg-blue-50 px-2 py-0.5 rounded">{a.noBib || '—'}</span>
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-gray-800">{a.nama}</p>
                        {a.kelas && (kelasSah(a.kelas, kelasStandard)
                          ? <p className="text-[11px] font-semibold text-gray-600">{a.kelas}</p>
                          : <p className="text-[11px] font-semibold text-amber-700" title={mesejKelasTiada(a.kelas, kelasStandard) + ' Klik Edit untuk pilih semula.'}>⚠ {a.kelas}</p>)}
                        <p className="text-[9px] font-mono text-gray-400">{a.noKP || a.atletId}</p>
                      </td>
                      <td className="px-3 py-2.5 text-center"><JantinaBadge j={a.jantina} /></td>
                      <td className="px-3 py-2.5 text-gray-600">{paparTarikhLahir(a)}</td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex items-center justify-center gap-1 flex-wrap">
                          {katVal ? <KategoriBadge kat={katVal} kategoriList={kategoriList} /> : <span className="text-[9px] text-gray-300">—</span>}
                          {override && (
                            <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-300 leading-none">↑OVR</span>
                          )}
                        </div>
                      </td>
                      {kejohanan && (
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1 max-w-[260px]">
                            {(pRec?.acaraIds || []).map(id => (
                              <span key={id} title={acaraDikunci(pRec, id) ? 'Start list sudah dijana — tidak boleh dikeluarkan' : undefined}
                                className="text-[11px] font-semibold bg-green-50 text-green-800 border border-green-200 rounded-full px-2 py-0.5">
                                {acaraDikunci(pRec, id) ? '🔒 ' : ''}{namaAcaraMap[id] || id}
                              </span>
                            ))}
                            {bolehPilihAcara && (
                              <button onClick={() => setPilihAcara(a)}
                                className={`min-h-[36px] px-3 text-xs font-bold rounded-lg ${
                                  (pRec?.acaraIds || []).length ? 'text-[#003399] hover:bg-blue-50' : 'bg-[#003399] text-white hover:bg-[#002288]'
                                }`}>
                                {(pRec?.acaraIds || []).length ? 'Ubah' : 'Pilih Acara'}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <div className="flex justify-center gap-1">
                          {(atletDikunci(a) || (pRec?.acaraKunci || []).length > 0) ? (
                            <Tip text="Dalam start list — hanya pentadbir boleh tukar kategori / padam">
                              <span className="p-1 text-[11px] leading-none" aria-label="Murid dikunci">🔒</span>
                            </Tip>
                          ) : kejohananId && (
                            <Tip text="Tukar Kategori">
                              <button onClick={() => setTukarKatAtlet(a)}
                                className="p-1 text-gray-400 hover:text-amber-600 hover:bg-amber-50 rounded transition-colors">
                                <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" /></svg>
                              </button>
                            </Tip>
                          )}
                          <Tip text="Edit atlet">
                            <button onClick={() => setModal({ type:'edit', data:a })}
                              className="p-1 text-gray-400 hover:text-[#003399] hover:bg-blue-50 rounded transition-colors">
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                            </button>
                          </Tip>
                          <Tip text="Padam atlet">
                            <button onClick={() => setConfirmDel(a)}
                              className="p-1 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors">
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                            </button>
                          </Tip>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      {modal?.type === 'add' && (
        <AtletModal mode="add" schoolId={schoolId} kodSekolah={kodSekolah}
          sekolahData={sekolahData} pakaiBib={pakaiBib}
          existingBibs={atletList.map(a => a.noBib).filter(Boolean)}
          myPendaftaran={myPendaftaran}
          kejohananId={kejohananId}
          tahunKej={tahunKej}
          kategoriList={kategoriList}
          modRumah={modRumah} senaraiAtlet={atletList} pakaiNoKP={pakaiNoKP} kelasStandard={kelasStandard}
          onClose={() => setModal(null)}
          onSaved={() => { fetchAtlet(); onRefreshPend(); showToast('Atlet berjaya didaftarkan.') }} />
      )}
      {modal?.type === 'edit' && (
        <AtletModal mode="edit" initial={modal.data} schoolId={schoolId} kodSekolah={kodSekolah}
          sekolahData={sekolahData} pakaiBib={pakaiBib}
          existingBibs={atletList.map(a => a.noBib).filter(Boolean)}
          myPendaftaran={myPendaftaran}
          kejohananId={kejohananId}
          tahunKej={tahunKej}
          kategoriList={kategoriList}
          modRumah={modRumah} senaraiAtlet={atletList} pakaiNoKP={pakaiNoKP} kelasStandard={kelasStandard}
          onClose={() => setModal(null)}
          onSaved={() => { fetchAtlet(); onRefreshPend(); showToast('Maklumat atlet dikemas kini.') }} />
      )}
      {showImport && !pakaiNoKP && (
        <ImportMuridTanpaKPModal
          schoolId={schoolId} kodSekolah={kodSekolah}
          sekolahData={sekolahData} pakaiBib={pakaiBib} tahunKej={tahunKej}
          existingBibs={atletList.map(a => a.noBib).filter(Boolean)} senaraiAtlet={atletList} kelasStandard={kelasStandard}
          onClose={() => setShowImport(false)}
          onSaved={() => { fetchAtlet(); onRefreshAtlet?.(); showToast('Import murid berjaya.') }} />
      )}
      {showImport && pakaiNoKP && (
        <ImportAtletModal
          schoolId={schoolId} kodSekolah={kodSekolah}
          sekolahData={sekolahData} pakaiBib={pakaiBib}
          existingBibs={atletList.map(a => a.noBib).filter(Boolean)} kelasStandard={kelasStandard}
          onClose={() => setShowImport(false)}
          onSaved={() => { fetchAtlet(); onRefreshAtlet?.(); showToast('Import atlet berjaya.') }} />
      )}
      {confirmDel && (
        <PadamAtletModal
          atlet={confirmDel} schoolId={schoolId}
          myPendaftaran={myPendaftaran}
          kejohananId={kejohananId}
          onClose={() => setConfirmDel(null)}
          onSaved={() => { fetchAtlet(); onRefreshPend(); showToast('Atlet berjaya dipadam.') }} />
      )}
      {confirmResetAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-sm space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">Padam Semua Atlet?</p>
                <p className="text-xs text-gray-500 mt-0.5">Semua atlet + pendaftaran sekolah ini akan dipadam kekal. Tindakan ini tidak boleh dibatalkan.</p>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button onClick={() => setConfirmResetAll(false)} disabled={resetAllSaving}
                className="flex-1 py-2 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">Batal</button>
              <button onClick={padamSemuaAtlet} disabled={resetAllSaving}
                className="flex-1 py-2 text-xs font-bold bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-50">
                {resetAllSaving ? 'Mempadam…' : 'Ya, Padam Semua'}
              </button>
            </div>
          </div>
        </div>
      )}
      {pilihAcara && kejohanan && (
        <PilihAcaraAtletModal
          atlet={pilihAcara} schoolId={schoolId} kejohanan={kejohanan} tahunKej={tahunKej}
          kategoriList={kategoriList} acaraList={acaraList} myPendaftaran={myPendaftaran}
          onClose={() => setPilihAcara(null)}
          onSaved={msg => { onRefreshPend(); if (msg) showToast(msg) }} />
      )}
      {tukarKatAtlet && kejohananId && (
        <TukarKategoriModal
          atlet={tukarKatAtlet}
          schoolId={schoolId}
          kejohananId={kejohananId}
          tahunKej={tahunKej}
          kategoriList={kategoriList}
          myPendaftaran={myPendaftaran}
          onClose={() => setTukarKatAtlet(null)}
          onSaved={() => { onRefreshPend(); showToast('Kategori atlet berjaya dikemas kini.') }} />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-green-600 text-white text-sm font-semibold px-5 py-3 rounded-xl shadow-lg flex items-center gap-2">
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
          {toast}
        </div>
      )}
    </div>
  )
}

// ─── Tab 2: Daftar Acara ──────────────────────────────────────────────────────

function TabDaftar({ schoolId, kodSekolah, sekolahData, kejohanan, tahunKej, kategoriList,
                     atletSekolah, pendaftaranList, acaraList, loading, fetchErr, onRefresh }) {
  const [selectedAcara, setSelectedAcara] = useState(null)
  const [modal,         setModal]         = useState(null)
  const [filterKat,     setFilterKat]     = useState('semua')
  const [filterJenis,   setFilterJenis]   = useState('semua')

  // Inline daftar state — per acara
  const [inlineSelected, setInlineSelected] = useState({}) // { aceraId: Set(idAtlet) }
  const [inlineSaving,   setInlineSaving]   = useState({}) // { aceraId: bool }
  const [inlineErr,      setInlineErr]      = useState({}) // { aceraId: string }

  const tarikhTamatDaftar = kejohanan?.tarikhTamatDaftar || null
  const [countdownStr, setCountdownStr] = useState('')

  useEffect(() => {
    if (!tarikhTamatDaftar) { setCountdownStr(''); return }
    function tick() {
      const ms = new Date(tarikhTamatDaftar) - new Date()
      if (ms <= 0) { setCountdownStr('TAMAT'); return }
      const s = Math.floor(ms / 1000)
      const m = Math.floor(s / 60)
      const h = Math.floor(m / 60)
      const d = Math.floor(h / 24)
      setCountdownStr(d > 0
        ? `${d} hari ${String(h%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`
        : `${String(h%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [tarikhTamatDaftar])

  const tamatDaftarLepas  = tarikhTamatDaftar && new Date() > new Date(tarikhTamatDaftar)
  // bypassDeadline (di-set admin: Daftar Sekolah → butang "Buka Daftar"):
  // ON → sekolah ini boleh daftar semula walaupun tarikh tamat sudah lepas.
  // OFF → ikut tarikh tutup yang ditetapkan.
  const pendaftaranTutup  = tamatDaftarLepas && !sekolahData?.bypassDeadline

  // Hanya acara saringan (tanpa parentAcaraId)
  const jenisShort = { lorong:'Lorong', mass_start:'Mass', padang_lompat:'Lompat', padang_balin:'Balin', relay:'Relay' }
  const acaraSaringan = acaraList.filter(a => !a.parentAcaraId && a.isAktif !== false)
  const katList = [...new Set(acaraSaringan.map(a => a.kategoriKod))].sort()

  const acaraFiltered = acaraSaringan.filter(a => {
    if (filterKat !== 'semua' && a.kategoriKod !== filterKat) return false
    if (filterJenis !== 'semua' && a.jenisAcara !== filterJenis) return false
    return true
  })

  const pesertaByAcara = useMemo(() => {
    const map = {}
    pendaftaranList.forEach(p => {
      (p.acaraIds || []).forEach(id => {
        if (!map[id]) map[id] = []
        map[id].push(p)
      })
    })
    return map
  }, [pendaftaranList])

  const pesertaSekolahByAcara = useMemo(() => {
    const map = {}
    pendaftaranList.forEach(p => {
      if (p.kodSekolah !== kodSekolah) return
      (p.acaraIds || []).forEach(id => {
        if (!map[id]) map[id] = []
        map[id].push(p)
      })
    })
    return map
  }, [pendaftaranList, kodSekolah])

  // Stats
  const myPend = pendaftaranList.filter(p => p.kodSekolah === kodSekolah)

  return (
    <div className="space-y-4">
      {kejohanan?.namaKejohanan && (
        <p className="text-xs font-semibold text-[#003399]">{kejohanan.namaKejohanan}</p>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { l:'Jumlah Acara',   v: acaraList.filter(a=>a.isAktif!==false).length, c:'text-[#003399]', bg:'bg-blue-50' },
          { l:'Atlet Sekolah',  v: myPend.length, c:'text-green-700', bg:'bg-green-50' },
          { l:'Atlet Lelaki',   v: myPend.filter(p=>p.jantina==='L').length, c:'text-blue-700', bg:'bg-blue-50' },
          { l:'Atlet Perempuan',v: myPend.filter(p=>p.jantina==='P').length, c:'text-pink-700', bg:'bg-pink-50' },
        ].map(s => (
          <div key={s.l} className={`${s.bg} rounded-xl px-3 py-2.5 text-center`}>
            <p className={`text-xl font-black ${s.c}`}>{s.v}</p>
            <p className="text-[9px] text-gray-500 uppercase tracking-wide">{s.l}</p>
          </div>
        ))}
      </div>

      {/* Deadline / Countdown */}
      {!tarikhTamatDaftar && (
        <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl">
          <svg className="w-4 h-4 shrink-0 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="text-xs text-gray-500">Tarikh tutup pendaftaran belum ditetapkan. Hubungi pentadbir untuk maklumat lanjut.</p>
        </div>
      )}

      {pendaftaranTutup && (
        <div className="flex items-start gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-xl">
          <svg className="w-4 h-4 shrink-0 text-red-500 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
          <div>
            <p className="text-xs font-bold text-red-800">Tempoh Pendaftaran Telah Tamat — {formatDeadlineMY(tarikhTamatDaftar)}</p>
            <p className="text-[10px] text-red-600 mt-0.5">Senarai peserta boleh dilihat. Pendaftaran baru tidak dibenarkan.</p>
          </div>
        </div>
      )}

      {tamatDaftarLepas && sekolahData?.bypassDeadline && (
        <div className="flex items-start gap-3 px-4 py-3 bg-green-50 border border-green-200 rounded-xl">
          <svg className="w-4 h-4 shrink-0 text-green-600 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 11V7a4 4 0 018 0m-4 6v3m-6 5h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
          </svg>
          <div>
            <p className="text-xs font-bold text-green-800">Pendaftaran Dibuka Semula oleh Pentadbir</p>
            <p className="text-[10px] text-green-600 mt-0.5">Tarikh tutup ({formatDeadlineMY(tarikhTamatDaftar)}) sudah lepas, tetapi pentadbir membenarkan sekolah anda daftar semula. Sila lengkapkan pendaftaran secepat mungkin.</p>
          </div>
        </div>
      )}

      {tarikhTamatDaftar && !tamatDaftarLepas && countdownStr && (
        <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${
          countdownStr === 'TAMAT' || countdownStr.startsWith('00:')
            ? 'bg-red-50 border-red-200 text-red-800'
            : countdownStr.startsWith('1 hari') || countdownStr.startsWith('2 hari') || countdownStr.startsWith('3 hari')
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
        }`}>
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70">Masa Tutup Pendaftaran Acara</p>
            <p className="text-xs font-bold">{formatDeadlineMY(tarikhTamatDaftar)}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70">Masa Tinggal</p>
            <p className="text-sm font-black font-mono tracking-wider">{countdownStr}</p>
          </div>
        </div>
      )}

      {/* Filter */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex flex-wrap rounded-lg border border-gray-200 overflow-hidden text-[10px] bg-white">
          {['semua', ...katList].map(k => (
            <button key={k} onClick={() => setFilterKat(k)}
              className={`px-2.5 py-1.5 font-bold transition-colors ${filterKat===k?'bg-[#003399] text-white':'text-gray-500 hover:bg-gray-50'}`}>
              {k === 'semua' ? 'Semua' : `Kat ${k}`}
            </button>
          ))}
        </div>
        <div className="flex rounded-lg border border-gray-200 overflow-hidden text-[10px] bg-white">
          {['semua', 'lorong', 'mass_start', 'padang_lompat', 'padang_balin', 'relay'].map(j => (
            <button key={j} onClick={() => setFilterJenis(j)}
              className={`px-2.5 py-1.5 font-semibold transition-colors ${filterJenis===j?'bg-[#003399] text-white':'text-gray-500 hover:bg-gray-50'}`}>
              {j === 'semua' ? 'Semua' : jenisShort[j] || j}
            </button>
          ))}
        </div>
      </div>

      {/* Error */}
      {fetchErr && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-4 py-3 rounded-xl">
          <span className="font-bold">Ralat:</span> {fetchErr}
        </div>
      )}

      {/* Senarai Acara */}
      {loading ? (
        <div className="py-12 text-center text-sm text-gray-400">Memuatkan…</div>
      ) : acaraFiltered.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm py-10 text-center">
          <p className="text-sm text-gray-400">Tiada acara. Tambah acara dalam Setup Acara dahulu.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {acaraFiltered.map(acara => {
            const aceraId    = acara.aceraId || acara.id
            const peserta    = pesertaByAcara[aceraId] || []
            const pesertaSek = pesertaSekolahByAcara[aceraId] || []
            const isRelayAcara2 = acara.jenisAcara === 'relay'
            const relayInfo2    = isRelayAcara2 ? hadRelayInfo(acara, kategoriList) : null
            const hadAcara      = isRelayAcara2 ? relayInfo2.total : (acara.hadAtletPerSekolah || 2)
            const pasukanSekSet = isRelayAcara2 ? [...new Set(pesertaSek.map(p => p.pasukanRelay || 'A'))] : []
            const slotBaki      = isRelayAcara2
              ? (relayInfo2.had - pasukanSekSet.length)
              : (hadAcara - pesertaSek.length)
            const isSelected = selectedAcara?.aceraId === aceraId || selectedAcara?.id === aceraId

            return (
              <div key={aceraId} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                <button className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-50/60 transition-colors"
                  onClick={() => setSelectedAcara(isSelected ? null : acara)}>
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-gray-800">{acara.namaAcara}</p>
                        <KategoriBadge kat={acara.kategoriKod} kategoriList={kategoriList} />
                        <JantinaBadge j={acara.jantina} />
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                          {lorong:'bg-blue-50 border-blue-200 text-blue-700',mass_start:'bg-cyan-50 border-cyan-200 text-cyan-700',padang_lompat:'bg-green-50 border-green-200 text-green-700',padang_balin:'bg-orange-50 border-orange-200 text-orange-700',relay:'bg-purple-50 border-purple-200 text-purple-700'}[acara.jenisAcara]||'bg-gray-50 border-gray-200 text-gray-600'
                        }`}>{jenisShort[acara.jenisAcara] || acara.jenisAcara}</span>
                      </div>
                      <p className="text-[9px] font-mono text-gray-400 mt-0.5">
                        {aceraId}
                        {acara.kuotaJantina && <span className="ml-1.5 font-sans font-bold text-purple-700">Kuota {teksKuotaJantina(acara)}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="text-xs font-black text-gray-700">{peserta.length}</p>
                      <p className="text-[9px] text-gray-400">peserta</p>
                    </div>
                    <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${
                      slotBaki > 0 ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'
                    }`}>
                      {isRelayAcara2
                        ? slotBaki > 0
                          ? `${[...new Set(pesertaSek.map(p=>p.pasukanRelay||'A'))].length}/${relayInfo2.had} pskmn`
                          : 'PENUH'
                        : slotBaki > 0 ? `${pesertaSek.length}/${hadAcara}` : 'PENUH'
                      }
                    </span>
                    <svg className={`w-4 h-4 text-gray-400 transition-transform ${isSelected?'rotate-180':''}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                {isSelected && (() => {
                  const _katObj2  = kategoriList.find(k => (k.kod || k.id) === acara.kategoriKod)
                  const pasukanSediaInline = [...new Set(pesertaSek.map(p => p.pasukanRelay || 'A'))]
                  const pasukanSediaTambah = PASUKAN_LABELS.find(l => !pasukanSediaInline.includes(l)) || null
                  const sudahDaftar = pesertaSek.map(p => idAtlet(p))
                  const isAcaraTerbuka2 = acara.isTerbuka || acara.kategoriKod === 'TERBUKA'
                  const atletLayak  = atletSekolah.filter(a => {
                    if (a.isAktif === false) return false
                    if (sudahDaftar.includes(idAtlet(a))) return false
                    if (!['C','Campuran'].includes(acara.jantina) && a.jantina !== acara.jantina) return false
                    const pRecAtlet   = pendaftaranList.find(p => samaIdAtlet(p, a))
                    const overrideKat = pRecAtlet?.kategoriOverride || null
                    // Atlet mungkin layak >1 kategori seumur (cth. PPKI: BDP12/BLP12/BPP12)
                    const katLayak = overrideKat
                      ? [overrideKat]
                      : senaraiKategoriLayak(a.tarikhLahir, a.jantina, tahunKej, kategoriList).map(k => k.kod)
                    if (isAcaraTerbuka2) {
                      const katTerbuka = acara.kategoriTerbuka || []
                      if (katTerbuka.length === 0) return true  // terbuka semua kat
                      return katLayak.some(kod => katTerbuka.includes(kod))
                    }
                    return katLayak.includes(acara.kategoriKod)
                  })
                  const selSet   = inlineSelected[aceraId] || new Set()
                  const isSaving = inlineSaving[aceraId] || false
                  const errMsg   = inlineErr[aceraId] || ''
                  const slotBaki2 = isRelayAcara2
                    ? (relayInfo2.had - pasukanSekSet.length)
                    : (hadAcara - pesertaSek.length)
                  // Relay: max pilih = saiz + simpanan satu pasukan (bukan total)
                  const maxPilihInline = isRelayAcara2 ? relayInfo2.saiz + relayInfo2.simpanan : slotBaki2

                  function toggleAtlet(id) {
                    setInlineSelected(prev => {
                      const s = new Set(prev[aceraId] || [])
                      s.has(id) ? s.delete(id) : s.add(id)
                      return { ...prev, [aceraId]: s }
                    })
                  }

                  async function handleDaftar() {
                    if (selSet.size === 0) return
                    if (isRelayAcara2 && !sahSaizPasukan(selSet.size, relayInfo2)) {
                      setInlineErr(p => ({ ...p, [aceraId]: `Relay perlu ${teksSaizPasukan(relayInfo2)} atlet untuk satu pasukan.` }))
                      return
                    }
                    setInlineSaving(p => ({ ...p, [aceraId]: true }))
                    setInlineErr(p => ({ ...p, [aceraId]: '' }))
                    try {
                      // ── Preload SEMUA data sekali — tiada Firestore reads dalam loop ──
                      const [sekolahSnap, pendSnap, counterSnap, heatSnap] = await Promise.all([
                        getDoc(doc(db, 'tenants', schoolId, 'sekolah', atletSekolah[0]?.kodSekolah || '')),
                        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohanan.id, 'pendaftaran'), where('kodSekolah', '==', kodSekolah))),
                        getDoc(doc(db, 'tenants', schoolId, 'pendaftaran_counter', `${kejohanan.id}_${atletSekolah[0]?.kodSekolah || ''}`)),
                        getDocsPelayan(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohanan.id, 'heat'), where('aceraId', '==', aceraId))),
                      ])

                      // GATE 8 — heat sudah dijana?
                      // bypassDeadline (admin: Daftar Sekolah → "Buka Daftar") membenarkan
                      // sekolah ini add/edit/buang atlet walaupun heat sudah dijana.
                      // Admin WAJIB jana heat semula di StartList selepas PP siap ubah.
                      const bypassAktif = sekolahSnap.exists() && sekolahSnap.data().bypassDeadline
                      if (heatSnap.size > 0 && !bypassAktif) {
                        setInlineErr(p => ({ ...p, [aceraId]: 'Pendaftaran ditutup — heat sudah dijana untuk acara ini.' }))
                        setInlineSaving(p => ({ ...p, [aceraId]: false }))
                        return
                      }

                      const sklData = sekolahSnap.exists() ? sekolahSnap.data() : {}
                      const bibPfx = sklData.bibPrefix || atletSekolah[0]?.kodSekolah || 'BIB'
                      const bibFmt = Number(sklData.bibFormat) || 3

                      // Build in-memory pendaftaran map — kemas kini setiap kali simpan
                      const pendLiveById = {}
                      pendSnap.docs.forEach(d => { const p = { id: d.id, ...d.data() }; if (idAtlet(p)) pendLiveById[idAtlet(p)] = p })

                      // Kira lastNum dari counter + existing bibs
                      const noBibSedia = pendSnap.docs.map(d => d.data().noBib).filter(Boolean)
                      const noBibAtlet = atletSekolah.map(a => a.noBib).filter(Boolean)
                      let lastNum = counterSnap.exists() ? (counterSnap.data().lastBibNum || 0) : 0
                      ;[...noBibSedia, ...noBibAtlet].forEach(nb => {
                        if (nb.startsWith(bibPfx)) {
                          const n = parseInt(nb.slice(bibPfx.length), 10)
                          if (!isNaN(n) && n > lastNum) lastNum = n
                        }
                      })

                      const counterRef = doc(db, 'tenants', schoolId, 'pendaftaran_counter', `${kejohanan.id}_${atletSekolah[0]?.kodSekolah || bibPfx}`)

                      // Kira had acara (Gate 2) — relay: pasukan × (saiz + simpanan), sama seperti validasi
                      const hadPasukan = acara.hadAtletPerSekolah ?? 2
                      const hadAcara = isRelayAcara2 ? relayInfo2.total : hadPasukan
                      let bilanganAcara = pendSnap.docs.filter(d => (d.data().acaraIds || []).includes(aceraId) && d.data().kodSekolah === kodSekolah).length
                      const acaraBaruIsIndividu = !acaraIsKumpulan(acara)

                      // Untuk relay: kira pasukan sedia dari pendSnap (fresh), bukan pesertaSek (stale)
                      const pasukanSediaFresh = isRelayAcara2
                        ? [...new Set(pendSnap.docs.filter(d => (d.data().acaraIds || []).includes(aceraId)).map(d => d.data().pasukanRelay || 'A'))]
                        : []
                      const pasukanUntukBatch = isRelayAcara2
                        ? PASUKAN_LABELS.find(l => !pasukanSediaFresh.includes(l))
                        : null

                      if (isRelayAcara2 && !pasukanUntukBatch) {
                        setInlineErr(p => ({ ...p, [aceraId]: `Had pasukan relay sudah penuh (maks ${PASUKAN_LABELS.length} pasukan).` }))
                        setInlineSaving(p => ({ ...p, [aceraId]: false }))
                        return
                      }

                      // Kuota L/P acara campuran (data pendaftaran TERKINI dari pendSnap)
                      const jantinaOf = id => atletSekolah.find(a => idAtlet(a) === id)?.jantina
                      const mesejKuota = semakKuotaJantina(acara, {
                        sediaAda: pendSnap.docs.map(d => d.data())
                          .filter(p => (p.acaraIds || []).includes(aceraId) && p.kodSekolah === kodSekolah)
                          .map(p => p.jantina || jantinaOf(idAtlet(p))),
                        dipilih: [...selSet].map(jantinaOf),
                      })
                      if (mesejKuota) {
                        setInlineErr(p => ({ ...p, [aceraId]: mesejKuota }))
                        setInlineSaving(p => ({ ...p, [aceraId]: false }))
                        return
                      }

                      // ── Validate semua dulu (in-memory) — baru batch write ──
                      const batchOps = [] // { type: 'update'|'set', ref, data }

                      for (const id of selSet) {
                        const atlet = atletSekolah.find(a => idAtlet(a) === id)
                        if (!atlet) continue

                        // GATE 4 — jantina (semak semula, bukan hanya harap filter checkbox awal)
                        if (!['C', 'Campuran'].includes(acara.jantina) && atlet.jantina !== acara.jantina) {
                          setInlineErr(p => ({ ...p, [aceraId]: `${atlet.nama || id} — jantina tidak sepadan dengan acara ini.` }))
                          setInlineSaving(p => ({ ...p, [aceraId]: false }))
                          return
                        }

                        // GATE 3 — kelayakan umur (semak semula, bukan hanya harap filter checkbox awal)
                        const pSediaKat = pendLiveById[id]
                        const overrideKatCheck = pSediaKat?.kategoriOverride || null
                        if (!overrideKatCheck) {
                          const katLayakCheck = senaraiKategoriLayak(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList).map(k => k.kod)
                          const layakUntukAcaraIni = isAcaraTerbuka2
                            ? (acara.kategoriTerbuka || []).length === 0 || katLayakCheck.some(kod => (acara.kategoriTerbuka || []).includes(kod))
                            : katLayakCheck.includes(acara.kategoriKod)
                          if (!layakUntukAcaraIni) {
                            setInlineErr(p => ({ ...p, [aceraId]: `${atlet.nama || id} — tidak layak umur/kategori untuk acara ini.` }))
                            setInlineSaving(p => ({ ...p, [aceraId]: false }))
                            return
                          }
                        }

                        // GATE 6 — duplikasi
                        const pSedia = pendLiveById[id]
                        if (pSedia && (pSedia.acaraIds || []).includes(aceraId)) {
                          setInlineErr(p => ({ ...p, [aceraId]: `${atlet.nama || id} — sudah berdaftar untuk acara ini.` }))
                          setInlineSaving(p => ({ ...p, [aceraId]: false }))
                          return
                        }

                        // GATE 2 — had atlet sekolah per acara
                        if (bilanganAcara >= hadAcara) {
                          setInlineErr(p => ({ ...p, [aceraId]: `Had atlet sekolah untuk acara ini sudah penuh (maks ${hadAcara}).` }))
                          setInlineSaving(p => ({ ...p, [aceraId]: false }))
                          return
                        }

                        // GATE 1 — had acara per atlet (guna kategoriList dari props)
                        // Ikut kategori acara didaftar jika atlet layak untuknya (kes PPKI >1 calon)
                        const katLayakAtlet = senaraiKategoriLayak(atlet.tarikhLahir, atlet.jantina, tahunKej, kategoriList).map(k => k.kod)
                        const katAtlet = (!isAcaraTerbuka2 && katLayakAtlet.includes(acara.kategoriKod))
                          ? acara.kategoriKod
                          : katLayakAtlet[0] || null
                        if (!katAtlet) {
                          setInlineErr(p => ({ ...p, [aceraId]: `${atlet.nama || id} — kategori tidak dapat ditentukan. Semak tarikh lahir.` }))
                          setInlineSaving(p => ({ ...p, [aceraId]: false }))
                          return
                        }
                        const katObj = kategoriList.find(k => (k.kod || k.id) === katAtlet)
                        const hadIndividu = katObj?.hadAcaraIndividu ?? 3
                        const hadBeregu   = katObj?.hadAcaraBeregu   ?? 2
                        const had1 = acaraBaruIsIndividu ? hadIndividu : hadBeregu
                        const semuaAcaraIds = (pendLiveById[id]?.acaraIds || [])
                        let bilanganIndividu = 0, bilanganBeregu = 0
                        semuaAcaraIds.forEach(id => {
                          const aDoc = acaraList.find(a => a.id === id)
                          if (!aDoc) return
                          if (acaraIsKumpulan(aDoc)) bilanganBeregu++
                          else bilanganIndividu++
                        })
                        const semasa1 = acaraBaruIsIndividu ? bilanganIndividu : bilanganBeregu
                        if (semasa1 >= had1) {
                          const jenis = acaraBaruIsIndividu ? 'individu' : 'berkumpulan'
                          setInlineErr(p => ({ ...p, [aceraId]: `${atlet.nama || id} — had ${had1} acara ${jenis} sudah penuh (Kat ${katAtlet}).` }))
                          setInlineSaving(p => ({ ...p, [aceraId]: false }))
                          return
                        }

                        // Queue batch op
                        const overrideKat = pSedia?.kategoriOverride || null
                        const katEfektif = overrideKat || katAtlet
                        const pendRef = doc(db, 'tenants', schoolId, 'kejohanan', kejohanan.id, 'pendaftaran', pSedia?.id || id)
                        if (pSedia) {
                          const acaraIds = [...new Set([...(pSedia.acaraIds || []), aceraId])]
                          const updateData = { acaraIds, updatedAt: serverTimestamp() }
                          if (isRelayAcara2) { updateData.pasukanRelay = pasukanUntukBatch; updateData.isRelay = true }
                          batchOps.push({ type: 'update', ref: pendRef, data: updateData })
                          pendLiveById[id] = { ...pSedia, acaraIds, ...(isRelayAcara2 ? { pasukanRelay: pasukanUntukBatch } : {}) }
                        } else {
                          lastNum++
                          const noBib = bibPfx + String(lastNum).padStart(bibFmt, '0')
                          batchOps.push({ type: 'set', ref: pendRef, data: {
                            noBib, ...medanIdAtlet(atlet), namaAtlet: atlet.nama,
                            ...(atlet.kelas ? { kelas: atlet.kelas } : {}),
                            jantina: atlet.jantina, tarikhLahir: atlet.tarikhLahir,
                            kodSekolah: atlet.kodSekolah,
                            namaSekolah: sklData.namaSekolah || atlet.kodSekolah,
                            kategoriKod: katEfektif,
                            ...(overrideKat ? { kategoriOverride: overrideKat } : {}),
                            acaraIds: [aceraId], isAktif: true, isRelay: isRelayAcara2,
                            ...(isRelayAcara2 ? { pasukanRelay: pasukanUntukBatch } : {}),
                            createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
                          }})
                          pendLiveById[id] = { id, acaraIds: [aceraId] }
                        }
                        bilanganAcara++
                      }

                      // ── Satu batch write — semua atlet serentak ──
                      if (batchOps.length > 0) {
                        const batch = writeBatch(db)
                        batchOps.forEach(op => {
                          if (op.type === 'update') batch.update(op.ref, op.data)
                          else batch.set(op.ref, op.data)
                        })
                        batch.set(counterRef, { lastBibNum: lastNum, bibPrefix: bibPfx, kodSekolah: atletSekolah[0]?.kodSekolah || bibPfx, kejohananId: kejohanan.id, updatedAt: serverTimestamp() })
                        await batch.commit()
                      }

                      setInlineSelected(p => ({ ...p, [aceraId]: new Set() }))
                      onRefresh()
                    } catch (e) {
                      setInlineErr(p => ({ ...p, [aceraId]: e.message }))
                    } finally {
                      setInlineSaving(p => ({ ...p, [aceraId]: false }))
                    }
                  }

                  return (
                    <div className="border-t border-gray-100 bg-white px-4 py-3 space-y-3">

                      {/* Peserta sudah daftar */}
                      {pesertaSek.length > 0 && (
                        <div>
                          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">Sudah Daftar</p>
                          {isRelayAcara2 ? (
                            // Relay — group by pasukan
                            PASUKAN_LABELS.filter(l => pesertaSek.some(p => (p.pasukanRelay || 'A') === l)).map(label => (
                              <div key={label} className="mb-2">
                                <p className="text-[9px] font-black text-purple-700 uppercase tracking-widest mb-1 px-1">Pasukan {label}</p>
                                <div className="space-y-1">
                                  {pesertaSek.filter(p => (p.pasukanRelay || 'A') === label).map(p => {
                                    const kat = isRelayAcara2 || isAcaraTerbuka2 ? null : kiraKategori(p.tarikhLahir, p.jantina, tahunKej, kategoriList)
                                    return (
                                      <div key={p.noBib || p.noKP} className="flex items-center justify-between px-3 py-2 bg-purple-50 border border-purple-100 rounded-lg">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                                          {PAKAI_BIB && <span className="text-[9px] font-black font-mono text-[#003399] bg-blue-50 px-1.5 py-0.5 rounded">{p.noBib}</span>}
                                          <p className="text-xs font-semibold text-gray-800 truncate">{p.namaAtlet}</p>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          {kat && <KategoriBadge kat={kat} kategoriList={kategoriList} />}
                                          <JantinaBadge j={p.jantina} />
                                          {!pendaftaranTutup && (
                                            <button onClick={() => setModal({ type:'buang', atlet:p, acara, semuaPasukan: pesertaSek })}
                                              className="flex items-center gap-1 px-2 py-1 text-[9px] font-bold text-red-500 bg-red-50 border border-red-200 hover:bg-red-100 rounded transition-colors">
                                              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                              Buang
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              </div>
                            ))
                          ) : (
                            <div className="space-y-1">
                              {pesertaSek.map(p => {
                                const kat = isAcaraTerbuka2 ? null : kiraKategori(p.tarikhLahir, p.jantina, tahunKej, kategoriList)
                                return (
                                  <div key={p.noBib || p.noKP} className="flex items-center justify-between px-3 py-2 bg-green-50 border border-green-100 rounded-lg">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <svg className="w-3.5 h-3.5 text-green-500 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                                      {PAKAI_BIB && <span className="text-[9px] font-black font-mono text-[#003399] bg-blue-50 px-1.5 py-0.5 rounded">{p.noBib}</span>}
                                      <p className="text-xs font-semibold text-gray-800 truncate">{p.namaAtlet}</p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {kat && <KategoriBadge kat={kat} kategoriList={kategoriList} />}
                                      <JantinaBadge j={p.jantina} />
                                      {!pendaftaranTutup && (
                                        <button onClick={() => setModal({ type:'buang', atlet:p, acara })}
                                          className="flex items-center gap-1 px-2 py-1 text-[9px] font-bold text-red-500 bg-red-50 border border-red-200 hover:bg-red-100 rounded transition-colors">
                                          <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                          Buang
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Atlet layak untuk dipilih */}
                      {!pendaftaranTutup && slotBaki2 > 0 && (
                        <div>
                          {atletLayak.length === 0 ? (
                            <p className="text-xs text-gray-400 text-center py-2">
                              {pesertaSek.length === 0 ? 'Tiada atlet layak untuk acara ini.' : 'Semua atlet layak sudah didaftar.'}
                            </p>
                          ) : (
                            <>
                              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">
                                {isRelayAcara2
                                  ? pasukanSediaTambah
                                    ? `Daftar Pasukan ${pasukanSediaTambah} — Pilih ${teksSaizPasukan(relayInfo2)} Atlet (${selSet.size}/${relayInfo2.saiz + relayInfo2.simpanan})`
                                    : `Had ${PASUKAN_LABELS.length} pasukan sudah penuh`
                                  : 'Pilih Atlet'}
                              </p>
                              <div className="space-y-1">
                                {atletLayak.map(a => {
                                  const kat = isAcaraTerbuka2 ? null : kiraKategori(a.tarikhLahir, a.jantina, tahunKej, kategoriList)
                                  const isChosen   = selSet.has(idAtlet(a))
                                  const willExceed = !isChosen && selSet.size >= maxPilihInline
                                  const isAcaraBaruIndividu = !acaraIsKumpulan(acara)
                                  const kuota = kiraKuotaAtletLocal(idAtlet(a), isAcaraBaruIndividu, a.tarikhLahir, a.jantina, tahunKej, pendaftaranList, acaraList, kategoriList)
                                  const kuotaPenuh = kuota.penuh && !isChosen
                                  const isDisabled = willExceed || kuotaPenuh
                                  return (
                                    <div key={idAtlet(a)}>
                                      <button type="button"
                                        onClick={() => !isDisabled && toggleAtlet(idAtlet(a))}
                                        disabled={isDisabled}
                                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border transition-all ${
                                          isChosen    ? 'border-[#003399] bg-blue-50'
                                          : kuotaPenuh ? 'border-orange-200 bg-orange-50/60 cursor-not-allowed'
                                          : willExceed ? 'border-gray-100 bg-gray-50 opacity-40 cursor-not-allowed'
                                          : 'border-gray-200 hover:border-[#003399]/40 hover:bg-blue-50/30'
                                        }`}>
                                        <div className="flex items-center gap-2 min-w-0">
                                          <div className={`w-4 h-4 rounded border-2 shrink-0 flex items-center justify-center transition-colors ${isChosen ? 'border-[#003399] bg-[#003399]' : kuotaPenuh ? 'border-orange-300' : 'border-gray-300'}`}>
                                            {isChosen && <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                                            {kuotaPenuh && !isChosen && <svg className="w-2.5 h-2.5 text-orange-400" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M18 12H6" /></svg>}
                                          </div>
                                          {PAKAI_BIB && <span className={`text-[9px] font-black font-mono px-1.5 py-0.5 rounded shrink-0 ${kuotaPenuh ? 'text-orange-500 bg-orange-50' : 'text-[#003399] bg-blue-50'}`}>{a.noBib || '—'}</span>}
                                          <p className={`text-xs font-semibold truncate ${kuotaPenuh ? 'text-gray-400' : 'text-gray-800'}`}>{a.nama || <span className="italic text-gray-400">Tiada nama</span>}{a.kelas && <span className="font-normal text-gray-500"> · {a.kelas}</span>}</p>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          {kuotaPenuh && (
                                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-600 border border-orange-200 whitespace-nowrap">
                                              Kuota Penuh {kuota.semasa}/{kuota.had}
                                            </span>
                                          )}
                                          {kat && <KategoriBadge kat={kat} kategoriList={kategoriList} />}
                                          <JantinaBadge j={a.jantina} />
                                        </div>
                                      </button>
                                      {kuotaPenuh && kuota.namaAcara.length > 0 && (
                                        <p className="text-[9px] text-orange-500 px-3 pt-0.5 pb-1 truncate">
                                          Sudah daftar: {kuota.namaAcara.slice(0, 3).join(', ')}{kuota.namaAcara.length > 3 ? ` +${kuota.namaAcara.length - 3} lagi` : ''}
                                        </p>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>

                              {errMsg && (
                                <div className="mt-2 flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                                  <svg className="w-4 h-4 text-red-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                                  <p className="text-xs text-red-700 font-semibold">{errMsg}</p>
                                </div>
                              )}
                              {selSet.size > 0 && (
                                <div className="mt-2 flex items-center justify-end">
                                  <button onClick={handleDaftar} disabled={isSaving || (isRelayAcara2 && !pasukanSediaTambah)}
                                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50">
                                    {isSaving
                                      ? <><svg className="w-3.5 h-3.5 animate-spin" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>Mendaftar…</>
                                      : isRelayAcara2
                                        ? pasukanSediaTambah
                                          ? `Daftar Pasukan ${pasukanSediaTambah} (${selSet.size} atlet)`
                                          : `Had ${PASUKAN_LABELS.length} pasukan sudah penuh`
                                        : `Daftar ${selSet.size} Atlet`
                                    }
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {pendaftaranTutup && pesertaSek.length === 0 && (
                        <p className="text-xs text-gray-400 text-center py-2">Tiada peserta. Pendaftaran telah ditutup.</p>
                      )}
                    </div>
                  )
                })()}
              </div>
            )
          })}
        </div>
      )}

      {/* Modals */}
      {modal?.type === 'buang' && kejohanan && (
        <BuangDaftarModal
          atlet={modal.atlet}
          acara={modal.acara}
          pRec={modal.atlet}
          schoolId={schoolId}
          kejohananId={kejohanan.id}
          onClose={() => setModal(null)}
          onSaved={onRefresh}
          semuaPasukan={modal.semuaPasukan || []}
        />
      )}
    </div>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const PP_TABS = [
  { k: 'atlet',     l: 'Atlet Saya',             icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg> },
  { k: 'daftar',    l: 'Daftar Acara',            icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg> },
  { k: 'analisa',   l: 'Analisa',                 icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg> },
  { k: 'status',    l: 'Status',                  icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg> },
  { k: 'cetak',     l: 'Cetak',                   icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg> },
  { k: 'startlist', l: 'Pengesahan Pendaftaran',  icon: <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg> },
]

// ─── Data Panduan (DEPRECATED — dipindah ke PanduanPP.jsx) ──────────────────

const PANDUAN_STEPS = [
  {
    id: 'mulakan',
    tajuk: 'Langkah 1 — Sebelum Bermula',
    warna: 'blue',
    langkah: [
      { n: 1, teks: 'Pastikan anda telah log masuk dengan akaun Pengurus Pasukan (PP) yang betul.' },
      { n: 2, teks: 'Semak nama sekolah anda di bahagian atas kiri panel — pastikan ia betul.' },
      { n: 3, teks: 'Hubungi pentadbir jika tiada kejohanan aktif dipaparkan.' },
    ],
  },
  {
    id: 'tambah-atlet',
    tajuk: 'Langkah 2 — Daftar Atlet Sekolah',
    warna: 'indigo',
    langkah: [
      { n: 1, teks: 'Pergi ke tab "Atlet Saya".' },
      { n: 2, teks: 'Klik butang "Tambah Atlet" untuk tambah seorang atlet. Isikan No. Kad Pengenalan — tarikh lahir dan jantina akan diisi secara automatik.' },
      { n: 3, teks: 'Atau klik "Import Excel" untuk import ramai atlet sekaligus. Muat turun templat yang disediakan, isikan maklumat atlet, kemudian muat naik semula.' },
      { n: 4, teks: 'Setiap atlet mesti mempunyai Nombor Badan (BIB) yang unik.' },
      { n: 5, teks: 'Kategori atlet (contoh: L15, P12) akan dikira secara automatik berdasarkan tarikh lahir dan tahun kejohanan.' },
    ],
    nota: 'Tip: Import Excel lebih cepat jika atlet melebihi 10 orang.',
  },
  {
    id: 'daftar-acara',
    tajuk: 'Langkah 3 — Daftar Atlet ke Acara',
    warna: 'green',
    langkah: [
      { n: 1, teks: 'Pergi ke tab "Daftar Acara".' },
      { n: 2, teks: 'Senarai acara dipaparkan mengikut kategori. Klik pada mana-mana acara untuk kembangkan senarai peserta.' },
      { n: 3, teks: 'Atlet yang layak (mengikut jantina dan kategori umur) akan dipaparkan di bawah. Pilih atlet dan klik "Daftar".' },
      { n: 4, teks: 'Badge "PENUH" bermaksud had atlet sekolah ini untuk acara berkenaan telah dipenuhi.' },
      { n: 5, teks: 'Untuk buang atlet dari acara, klik butang "Buang" pada nama atlet dalam senarai "Sudah Daftar".' },
    ],
    nota: 'Pendaftaran akan ditutup secara automatik apabila tarikh tutup tiba atau heat sudah dijana.',
  },
  {
    id: 'tukar-kategori',
    tajuk: 'Langkah 4 — Tukar Kategori Atlet (Naik Kategori)',
    warna: 'amber',
    langkah: [
      { n: 1, teks: 'Pergi ke tab "Atlet Saya".' },
      { n: 2, teks: 'Klik ikon ↕ (Tukar Kategori) pada baris atlet yang ingin dinaikkan kategori.' },
      { n: 3, teks: 'Pilih kategori yang lebih tinggi sahaja (contoh: L15 → L17). Kategori asal tidak boleh dipilih semula.' },
      { n: 4, teks: 'Jika atlet sudah ada pendaftaran acara, semua pendaftaran akan dipadam — anda perlu daftar semula ke acara kategori baru.' },
      { n: 5, teks: 'Selepas override aktif, atlet hanya akan nampak dalam senarai layak untuk acara kategori baru sahaja.' },
      { n: 6, teks: 'Untuk batalkan override, klik semula ↕ dan pilih "Buang Override — Kembali ke kategori asal".' },
    ],
    nota: 'Override kategori hanya berkuat kuasa untuk kejohanan semasa sahaja.',
  },
  {
    id: 'semak-status',
    tajuk: 'Langkah 5 — Semak & Analisa Pendaftaran',
    warna: 'purple',
    langkah: [
      { n: 1, teks: 'Tab "Status" — semak senarai setiap atlet dan acara yang telah didaftarkan.' },
      { n: 2, teks: 'Tab "Analisa" — paparan ringkasan mengikut kategori: acara mana yang sudah daftar dan mana yang belum.' },
      { n: 3, teks: 'Pastikan semua acara yang dikehendaki sudah berstatus "Daftar" sebelum tarikh tutup pendaftaran.' },
    ],
  },
  {
    id: 'cetak',
    tajuk: 'Langkah 6 — Cetak Senarai Pendaftaran',
    warna: 'rose',
    langkah: [
      { n: 1, teks: 'Pergi ke tab "Cetak".' },
      { n: 2, teks: '"Cetak Mengikut Atlet" — satu baris per atlet dengan semua acara yang didaftarkan.' },
      { n: 3, teks: '"Cetak Mengikut Acara" — satu blok per acara dengan nama peserta.' },
      { n: 4, teks: 'Fail PDF akan dimuat turun secara automatik ke peranti anda.' },
    ],
    nota: 'Sila serah salinan bercetak kepada Setiausaha Kejohanan sebelum tarikh tutup.',
  },
  {
    id: 'pengesahan',
    tajuk: 'Langkah 7 — Pengesahan Pendaftaran',
    warna: 'teal',
    langkah: [
      { n: 1, teks: 'Tab "Pengesahan Pendaftaran" akan aktif setelah pentadbir menjana heat untuk acara anda.' },
      { n: 2, teks: 'Semak nombor lorong atau urutan atlet anda dalam setiap heat.' },
      { n: 3, teks: 'Klik "Sahkan Penyertaan" apabila semua maklumat telah disemak dan disahkan.' },
      { n: 4, teks: 'Setelah disahkan, tiada perubahan boleh dibuat. Hubungi pentadbir jika ada ralat.' },
    ],
  },
]

const WARNA_MAP = {
  blue:   { bg: 'bg-blue-50',   border: 'border-blue-200',  badge: 'bg-blue-600',   num: 'bg-blue-100 text-blue-700',   title: 'text-blue-900' },
  indigo: { bg: 'bg-indigo-50', border: 'border-indigo-200',badge: 'bg-indigo-600', num: 'bg-indigo-100 text-indigo-700',title: 'text-indigo-900' },
  green:  { bg: 'bg-green-50',  border: 'border-green-200', badge: 'bg-green-600',  num: 'bg-green-100 text-green-700', title: 'text-green-900' },
  amber:  { bg: 'bg-amber-50',  border: 'border-amber-200', badge: 'bg-amber-500',  num: 'bg-amber-100 text-amber-700', title: 'text-amber-900' },
  purple: { bg: 'bg-purple-50', border: 'border-purple-200',badge: 'bg-purple-600', num: 'bg-purple-100 text-purple-700',title: 'text-purple-900' },
  rose:   { bg: 'bg-rose-50',   border: 'border-rose-200',  badge: 'bg-rose-600',   num: 'bg-rose-100 text-rose-700',   title: 'text-rose-900' },
  teal:   { bg: 'bg-teal-50',   border: 'border-teal-200',  badge: 'bg-teal-600',   num: 'bg-teal-100 text-teal-700',   title: 'text-teal-900' },
}

// ─── Tab: Panduan ─────────────────────────────────────────────────────────────

function TabPanduan({ onGoTab }) {
  const [buka, setBuka] = useState(PANDUAN_STEPS[0].id)
  const TAB_MAP = {
    'tambah-atlet':   'atlet',
    'daftar-acara':   'daftar',
    'tukar-kategori': 'atlet',
    'cetak':          'cetak',
    'pengesahan':     'startlist',
  }

  return (
    <div className="space-y-3 w-full max-w-3xl">
      <div className="bg-[#003399] rounded-xl px-5 py-4 text-white">
        <p className="text-sm font-black">Panduan Pengurus Pasukan</p>
        <p className="text-[11px] text-blue-200 mt-0.5">Ikut langkah-langkah berikut untuk mendaftarkan atlet sekolah anda.</p>
      </div>

      {PANDUAN_STEPS.map((step, idx) => {
        const w      = WARNA_MAP[step.warna] || WARNA_MAP.blue
        const isOpen = buka === step.id
        const dest   = TAB_MAP[step.id] || null
        return (
          <div key={step.id} className={`rounded-xl border overflow-hidden ${w.border}`}>
            <button
              onClick={() => setBuka(isOpen ? '' : step.id)}
              className={`w-full flex items-center justify-between px-4 py-3 transition-colors ${isOpen ? w.bg : 'bg-white hover:bg-gray-50/60'}`}>
              <div className="flex items-center gap-3">
                <span className={`w-6 h-6 rounded-full text-[10px] font-black text-white flex items-center justify-center shrink-0 ${w.badge}`}>
                  {idx + 1}
                </span>
                <span className={`text-xs font-bold ${isOpen ? w.title : 'text-gray-700'}`}>{step.tajuk}</span>
              </div>
              <svg className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {isOpen && (
              <div className={`px-4 pb-4 pt-2 ${w.bg} border-t ${w.border}`}>
                <ol className="space-y-2.5 mt-1">
                  {step.langkah.map(l => (
                    <li key={l.n} className="flex items-start gap-2.5">
                      <span className={`w-5 h-5 rounded-full text-[9px] font-black flex items-center justify-center shrink-0 mt-0.5 ${w.num}`}>
                        {l.n}
                      </span>
                      <p className="text-xs text-gray-700 leading-relaxed">{l.teks}</p>
                    </li>
                  ))}
                </ol>
                {step.nota && (
                  <div className="mt-3 flex items-start gap-2 bg-white/70 border border-white rounded-lg px-3 py-2">
                    <svg className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <p className="text-[10px] text-gray-500 leading-relaxed">{step.nota}</p>
                  </div>
                )}
                {dest && (
                  <button onClick={() => onGoTab(dest)}
                    className={`mt-3 flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold text-white rounded-lg ${w.badge} hover:opacity-90 transition-opacity`}>
                    Pergi ke tab berkaitan
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}

      <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 flex items-start gap-2">
        <svg className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
        </svg>
        <p className="text-[10px] text-gray-500 leading-relaxed">
          Untuk sebarang pertanyaan atau bantuan teknikal, sila hubungi <strong>Setiausaha Kejohanan</strong> atau pentadbir sistem.
        </p>
      </div>
    </div>
  )
}

export default function PengurusDashboard() {
  const { userData: authData } = useAuth()
  const userData = withPortalView(authData)

  const schoolId   = userData?.schoolId   || ''
  const kodSekolah = userData?.kodSekolah || ''
  const namaSekolah = userData?.namaSekolah || kodSekolah || ''

  const location = useLocation()
  const [activeTab, setActiveTab] = useState(location.state?.tab || 'atlet')

  // Butang "Pergi ke Dashboard" dari PanduanPP hantar state.tab
  useEffect(() => {
    if (location.state?.tab) setActiveTab(location.state.tab)
  }, [location.state])

  // Shared state
  const [kejohanan,       setKejohanan]       = useState(null)
  PAKAI_BIB = kejohanan?.pakaiBib !== false
  const [acaraList,       setAcaraList]       = useState([])
  const [pendaftaranList, setPendaftaranList] = useState([])
  const [kategoriList,    setKategoriList]    = useState([])
  const [modRumah,        setModRumah]        = useState(false)
  useEffect(() => {
    if (schoolId) bacaModTenant(schoolId).then(m => setModRumah(m === MOD_RUMAH))
  }, [schoolId])
  const [pakaiNoKP,       setPakaiNoKP]       = useState(true)
  useEffect(() => {
    if (schoolId) bacaPakaiNoKP(schoolId).then(setPakaiNoKP)
  }, [schoolId])
  const [atletSekolah,    setAtletSekolah]    = useState([])
  const [sekolahData,     setSekolahData]     = useState(null)
  const [loading,         setLoading]         = useState(false)
  const [fetchErr,        setFetchErr]        = useState('')

  // Tab: Pengesahan Pendaftaran (startlist)
  const [pengesahan,     setPengesahan]     = useState(null)
  const [mengesah,       setMengesah]       = useState(false)
  const [slFilterKat,    setSlFilterKat]    = useState('semua')
  const [slSearch,       setSlSearch]       = useState('')
  const [slHeatData,     setSlHeatData]     = useState({})
  const [slHeatLoading,  setSlHeatLoading]  = useState(false)
  const [heatDijanaMap,  setHeatDijanaMap]  = useState({})
  const [heatMapLoading, setHeatMapLoading] = useState(false)

  // Tab: Cetak — logos dari tetapan/home
  const [logos,          setLogos]          = useState({ kiri: null, kanan: null, kej: null })
  const [logosLoaded,    setLogosLoaded]    = useState(false)

  // Pautan Kumpulan + Dokumen dari tetapan/home
  const [linkWasap,         setLinkWasap]         = useState('')
  const [tajukWasap,        setTajukWasap]        = useState('')
  const [arahanWasap,       setArahanWasap]       = useState('')
  const [linkTelegram,      setLinkTelegram]       = useState('')
  const [tajukTelegram,     setTajukTelegram]     = useState('')
  const [arahanTelegram,    setArahanTelegram]    = useState('')
  const [dokumenMuatTurun,  setDokumenMuatTurun]  = useState([])

  const tahunKej = kejohanan?.tarikhMula
    ? new Date(kejohanan.tarikhMula?.toDate?.() || kejohanan.tarikhMula).getFullYear()
    : new Date().getFullYear()

  const fetchAll = useCallback(async () => {
    if (!schoolId || !kodSekolah) return
    setLoading(true)
    setFetchErr('')
    try {
      const sklSnap = await getDoc(doc(db, 'tenants', schoolId, 'sekolah', kodSekolah))
      if (sklSnap.exists()) setSekolahData({ id: sklSnap.id, ...sklSnap.data() })

      // pastiPelayan: luar talian → ralat + Cuba Lagi, bukan "tiada kejohanan" / senarai kosong palsu
      const kejSnap = pastiPelayan(await getDocs(
        query(
          collection(db, 'tenants', schoolId, 'kejohanan'),
          where('statusKejohanan', 'in', ['aktif', 'persediaan'])
        )
      ))
      if (kejSnap.empty) {
        setKejohanan(null); setAcaraList([]); setPendaftaranList([])
        setKategoriList([]); setAtletSekolah([])
        setLoading(false); return
      }
      const kejDoc = kejSnap.docs[0]
      const kej    = { id: kejDoc.id, ...kejDoc.data() }
      setKejohanan(kej)

      const [acaraSnap, pendSnap, katSnap, atletSnap] = (await Promise.all([
        getDocs(collection(db, 'tenants', schoolId, 'kejohanan', kej.id, 'acara')),
        getDocs(query(collection(db, 'tenants', schoolId, 'kejohanan', kej.id, 'pendaftaran'), where('kodSekolah', '==', kodSekolah))),
        getDocs(collection(db, 'tenants', schoolId, 'kejohanan', kej.id, 'kategori')),
        getDocs(query(collection(db, 'tenants', schoolId, 'atlet'), where('kodSekolah', '==', kodSekolah))),
      ])).map(pastiPelayan)

      setAcaraList(acaraSnap.docs.map(d => ({ id: d.id, aceraId: d.id, ...d.data() })))
      setPendaftaranList(pendSnap.docs.map(d => ({ id: d.id, ...d.data() })))
      setKategoriList(katSnap.docs.map(d => ({ id: d.id, kod: d.id, ...d.data() })))
      const atletData = atletSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      atletData.sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'ms'))
      setAtletSekolah(atletData)

      // Fetch heatDijanaMap — semak acara mana sudah ada heat
      setHeatMapLoading(true)
      try {
        const heatSnap = await getDocs(collection(db, 'tenants', schoolId, 'kejohanan', kej.id, 'heat'))
        const map = {}
        heatSnap.docs.forEach(hd => { map[hd.data().aceraId || hd.data().acaraId] = true })
        setHeatDijanaMap(map)
      } catch { /* abaikan */ }
      finally { setHeatMapLoading(false) }

      // Fetch pengesahan untuk sekolah ini
      try {
        const pgSnap = await getDoc(doc(db, 'tenants', schoolId, 'kejohanan', kej.id, 'pengesahan', kodSekolah))
        setPengesahan(pgSnap.exists() ? pgSnap.data() : null)
      } catch { /* abaikan */ }

      // Fetch logos + pautan + dokumen dari tetapan/home
      try {
        const homeSnap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
        if (homeSnap.exists()) {
          const hd = homeSnap.data()
          setLogos({
            kiri:  hd.logoKiriBase64       || null,
            kanan: hd.logoKananBase64      || null,
            kej:   hd.logoKejohananBase64  || null,
          })
          setLinkWasap(hd.linkWasap || '')
          setTajukWasap(hd.tajukWasap || '')
          setArahanWasap(hd.arahanWasap || '')
          setLinkTelegram(hd.linkTelegram || '')
          setTajukTelegram(hd.tajukTelegram || '')
          setArahanTelegram(hd.arahanTelegram || '')
          setDokumenMuatTurun((hd.dokumenMuatTurun || []).filter(x => x.nama && x.url))
        }
      } catch { /* abaikan */ }
      finally { setLogosLoaded(true) }

    } catch (e) {
      console.error('fetchAll:', e)
      setFetchErr(e.message || 'Ralat memuatkan data.')
    } finally {
      setLoading(false)
    }
  }, [schoolId, kodSekolah])

  useEffect(() => { fetchAll() }, [fetchAll])

  // Fetch heat data untuk tab startlist apabila tab aktif
  useEffect(() => {
    if (activeTab !== 'startlist' || !kejohanan?.id || !schoolId) return
    const myAcaraIds = new Set(myPendaftaran.flatMap(p => p.acaraIds || []))
    const acaraDenganHeat = acaraList.filter(a => {
      const aid = a.aceraId || a.id
      return heatDijanaMap[aid] === true && myAcaraIds.has(aid)
    })
    if (acaraDenganHeat.length === 0) return

    setSlHeatLoading(true)
    Promise.all(
      acaraDenganHeat.map(async a => {
        const aid = a.aceraId || a.id
        if (slHeatData[aid] !== undefined) return
        const snap = await getDocs(
          query(collection(db, 'tenants', schoolId, 'kejohanan', kejohanan.id, 'heat'),
            where('aceraId', '==', aid))
        ).catch(() => null)
        const heats = snap ? snap.docs.map(d => ({ id: d.id, ...d.data() })) : []
        setSlHeatData(prev => ({ ...prev, [aid]: heats }))
      })
    ).finally(() => setSlHeatLoading(false))
  }, [activeTab, kejohanan, schoolId, heatDijanaMap]) // eslint-disable-line

  const refreshPend = useCallback(async () => {
    if (!schoolId || !kejohanan?.id) return
    try {
      const snap = pastiPelayan(await getDocs(query(collection(db, 'tenants', schoolId, 'kejohanan', kejohanan.id, 'pendaftaran'), where('kodSekolah', '==', kodSekolah))))
      setPendaftaranList(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    } catch (e) { console.error('refreshPend:', e) }
  }, [schoolId, kejohanan])

  const refreshAtlet = useCallback(async () => {
    if (!schoolId || !kodSekolah) return
    try {
      const snap = pastiPelayan(await getDocs(query(collection(db, 'tenants', schoolId, 'atlet'), where('kodSekolah', '==', kodSekolah))))
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      data.sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'ms'))
      setAtletSekolah(data)
    } catch (e) { console.error('refreshAtlet:', e) }
  }, [schoolId, kodSekolah])

  const myPendaftaran = pendaftaranList.filter(p => p.kodSekolah === kodSekolah)

  // Acara berkaitan sekolah ini (mengikut kategori sekolah)
  const kategoriSekolah = sekolahData?.kategori || ''
  const acaraIkutSekolah = useMemo(() => {
    return acaraList.filter(a => !a.parentAcaraId)
  }, [acaraList])

  // Peserta sekolah ini per acara
  const pesertaSekolahByAcara = useMemo(() => {
    const map = {}
    acaraIkutSekolah.forEach(a => {
      const aid = a.aceraId || a.id
      map[aid] = myPendaftaran
        .filter(p => (p.acaraIds || []).includes(aid))
        .map(p => {
          const atlet = atletSekolah.find(x => samaIdAtlet(x, p))
          return { ...p, namaAtlet: atlet?.nama || p.namaAtlet || idAtlet(p), noBib: atlet?.noBib || p.noBib || '—' }
        })
    })
    return map
  }, [acaraIkutSekolah, myPendaftaran, atletSekolah])

  const pengesahanReady = useMemo(() => {
    const myAcaraIds = new Set(myPendaftaran.flatMap(p => p.acaraIds || []))
    return acaraList.some(a => {
      const aid = a.aceraId || a.id
      return heatDijanaMap[aid] === true && myAcaraIds.has(aid) && a.isAktif !== false
    })
  }, [myPendaftaran, acaraList, heatDijanaMap])

  const isDikunci = pengesahan?.disahkan === true && !sekolahData?.bypassPengesahan

  // ── Tab: Analisa ─────────────────────────────────────────────────────────────
  function renderTabAnalisa() {
    const acaraAktif = acaraIkutSekolah
      .filter(a => a.isAktif !== false)
      .sort((a, b) => (a.noAcara || 0) - (b.noAcara || 0))

    const byKat = {}
    acaraAktif.forEach(a => {
      const k = a.kategoriKod || '?'
      if (!byKat[k]) byKat[k] = []
      byKat[k].push(a)
    })
    const katKeys = Object.keys(byKat).sort((a, b) => {
      const ua = kategoriList.find(k => (k.kod || k.id) === a)?.urutan ?? 99
      const ub = kategoriList.find(k => (k.kod || k.id) === b)?.urutan ?? 99
      return ua - ub || a.localeCompare(b)
    })
    const totalAcara  = acaraAktif.length
    const totalDaftar = acaraAktif.filter(a => (pesertaSekolahByAcara[a.aceraId || a.id] || []).length > 0).length
    const totalBelum  = totalAcara - totalDaftar

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {[
            { l: 'Jumlah Acara', v: totalAcara,  c: 'text-[#003399]', bg: 'bg-blue-50' },
            { l: 'Sudah Daftar', v: totalDaftar, c: 'text-green-700', bg: 'bg-green-50' },
            { l: 'Belum Daftar', v: totalBelum,  c: 'text-red-600',   bg: 'bg-red-50' },
          ].map(s => (
            <div key={s.l} className={`${s.bg} rounded-xl px-3 py-3 text-center`}>
              <p className={`text-2xl font-black ${s.c}`}>{s.v}</p>
              <p className="text-[9px] text-gray-500 uppercase tracking-wide mt-0.5">{s.l}</p>
            </div>
          ))}
        </div>

        {acaraAktif.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-100 py-12 text-center">
            <p className="text-xs text-gray-400">Tiada acara untuk kategori sekolah ini.</p>
          </div>
        ) : (
          katKeys.map(katKod => {
            const acaraKat = byKat[katKod]
            const katObj   = kategoriList.find(k => (k.kod || k.id) === katKod)
            const katNama  = katObj?.nama || katObj?.label || katKod
            return (
              <div key={katKod} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100 flex items-center gap-2">
                  <KategoriBadge kat={katKod} kategoriList={kategoriList} />
                  <span className="text-xs font-bold text-gray-700">{katNama}</span>
                  <span className="ml-auto text-[10px] text-gray-400">{acaraKat.length} acara</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Acara</th>
                        <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide w-24">Status</th>
                        <th className="px-3 py-2 text-center text-[9px] font-bold text-gray-400 uppercase tracking-wide w-16">Atlet</th>
                        <th className="px-3 py-2 text-left text-[9px] font-bold text-gray-400 uppercase tracking-wide">Catatan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {acaraKat.map(a => {
                        const aid     = a.aceraId || a.id
                        const peserta = pesertaSekolahByAcara[aid] || []
                        const ada     = peserta.length > 0
                        const isRelay = a.jenisAcara === 'relay' || a.isRelay === true
                        const had     = !isRelay ? (a.hadAtletPerSekolah ?? a.hadAtlet ?? null) : null
                        const lebih   = !isRelay && had !== null && peserta.length > had
                        const kurang  = !isRelay && ada && had !== null && peserta.length < had
                        const penuh   = !isRelay && ada && had !== null && peserta.length === had
                        const catatan = !ada ? '' : lebih ? 'Melebihi had' : kurang ? 'Tak cukup kuota' : penuh ? 'Kuota penuh' : 'Daftar'
                        return (
                          <tr key={aid} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/50">
                            <td className="px-3 py-2.5">
                              <span className="text-[9px] font-mono text-gray-400 mr-1.5">[{a.noAcara || '—'}]</span>
                              <span className="font-medium text-gray-800">{a.namaAcara}</span>
                              <span className={`ml-1.5 text-[9px] font-black px-1.5 py-0.5 rounded-full ${a.jantina === 'L' ? 'bg-blue-100 text-blue-700' : 'bg-pink-100 text-pink-700'}`}>
                                {a.jantina}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {!ada ? (
                                <span className="inline-flex items-center gap-1 text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                  Belum
                                </span>
                              ) : kurang ? (
                                <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
                                  Daftar
                                </span>
                              ) : (
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${lebih ? 'text-red-600 bg-red-50 border border-red-200' : 'text-green-700 bg-green-50 border border-green-200'}`}>
                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                                  Daftar
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono text-gray-700">
                              {isRelay ? (
                                <span className={ada ? 'text-green-700 font-bold' : 'text-gray-400'}>
                                  {peserta.length > 0 ? `${peserta.length} ahli` : '—'}
                                </span>
                              ) : (
                                <>
                                  <span className={!ada ? 'text-gray-400' : kurang ? 'text-amber-600 font-bold' : lebih ? 'text-red-600 font-bold' : 'text-green-700 font-bold'}>{peserta.length}</span>
                                  {had !== null && <span className="text-gray-400">/{had}</span>}
                                </>
                              )}
                            </td>
                            <td className={`px-3 py-2.5 text-[10px] font-medium ${lebih ? 'text-red-600 font-bold' : kurang ? 'text-amber-600 font-bold' : ada ? 'text-green-700' : 'text-gray-300'}`}>
                              {catatan}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })
        )}
      </div>
    )
  }

  // ── Tab: Status ──────────────────────────────────────────────────────────────
  function renderTabStatus() {
    const totalDaftar = myPendaftaran.flatMap(p => p.acaraIds || []).length
    const acaraMap    = Object.fromEntries(acaraList.map(a => [a.aceraId || a.id, a]))
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {[
            { l: 'Jumlah Atlet',    v: atletSekolah.length,  c: 'text-[#003399]',  bg: 'bg-blue-50' },
            { l: 'Atlet Berdaftar', v: myPendaftaran.length, c: 'text-green-700',  bg: 'bg-green-50' },
            { l: 'Jumlah Daftar',   v: totalDaftar,          c: 'text-indigo-700', bg: 'bg-indigo-50' },
          ].map(s => (
            <div key={s.l} className={`${s.bg} rounded-xl px-3 py-2.5 text-center`}>
              <p className={`text-xl font-black ${s.c}`}>{s.v}</p>
              <p className="text-[9px] text-gray-500 uppercase tracking-wide">{s.l}</p>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          {atletSekolah.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-100 py-10 text-center">
              <p className="text-sm text-gray-400">{loading ? 'Memuatkan…' : 'Tiada atlet.'}</p>
            </div>
          ) : (
            atletSekolah.map(a => {
              const kat      = kiraKategori(a.tarikhLahir, a.jantina, tahunKej, kategoriList)
              const pRec     = myPendaftaran.find(p => samaIdAtlet(p, a))
              const acaraIds = pRec?.acaraIds || []
              return (
                <div key={idAtlet(a)} className="bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      {PAKAI_BIB && <span className="text-[9px] font-black font-mono text-[#003399] bg-blue-50 px-1.5 py-0.5 rounded shrink-0">{a.noBib || '—'}</span>}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-800 truncate">{a.nama}</p>
                        <p className="text-[9px] font-mono text-gray-400">{a.noKP || a.atletId}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {kat && <KategoriBadge kat={kat} kategoriList={kategoriList} jantina={a.jantina} />}
                      <JantinaBadge j={a.jantina} />
                      {acaraIds.length > 0
                        ? <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">{acaraIds.length} acara</span>
                        : <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-400">Belum Daftar</span>
                      }
                    </div>
                  </div>
                  {acaraIds.length > 0 && (
                    <div className="mt-2 pl-2 border-l-2 border-[#003399]/20 space-y-0.5">
                      {acaraIds.map(id => {
                        const ac = acaraMap[id]
                        return (
                          <div key={id} className="flex items-center gap-2 text-[10px] text-gray-600">
                            <span className="font-mono text-gray-400 text-[9px]">{id}</span>
                            <span className="font-semibold">{ac?.namaAcara || id}</span>
                            {ac && <KategoriBadge kat={ac.kategoriKod} kategoriList={kategoriList} jantina={ac.jantina} />}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    )
  }

  // ── Tab: Cetak ───────────────────────────────────────────────────────────────
  function renderTabCetak() {
    const acaraMap    = Object.fromEntries(acaraList.map(a => [a.aceraId || a.id, a]))
    const namaKej     = kejohanan?.namaKejohanan || ''
    const tarikhCetak = new Date().toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    const totalDaftar = myPendaftaran.flatMap(p => p.acaraIds || []).length

    function imgFmt(b64) {
      if (!b64) return 'PNG'
      if (b64.startsWith('data:image/jpeg') || b64.startsWith('data:image/jpg')) return 'JPEG'
      return 'PNG'
    }

    function buatHeaderMSSM(pdf) {
      const pageW = pdf.internal.pageSize.getWidth()
      const y = 15
      if (logos.kiri)  { try { pdf.addImage(logos.kiri,  imgFmt(logos.kiri),  12, y - 5, 22, 22) } catch {} }
      if (logos.kanan) { try { pdf.addImage(logos.kanan, imgFmt(logos.kanan), pageW - 34, y - 5, 22, 22) } catch {} }
      if (logos.kej)   { try { pdf.addImage(logos.kej,   imgFmt(logos.kej),   (pageW - 18) / 2, y - 6, 18, 18) } catch {} }
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11)
      pdf.text(namaKej || 'Kejohanan Olahraga', pageW / 2, y + 10, { align: 'center' })
      pdf.setFontSize(9); pdf.setFont('helvetica', 'normal')
      pdf.text('SENARAI PENDAFTARAN PESERTA', pageW / 2, y + 16, { align: 'center' })
      pdf.setFontSize(8)
      pdf.text(namaSekolah, pageW / 2, y + 21, { align: 'center' })
      pdf.setDrawColor(0, 51, 153); pdf.setLineWidth(0.8)
      pdf.line(12, y + 25, pageW - 12, y + 25)
      return y + 30
    }

    function cetakByAtlet() {
      const pdf    = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW  = pdf.internal.pageSize.getWidth()
      const startY = buatHeaderMSSM(pdf)
      pdf.setFontSize(9); pdf.setFont('helvetica', 'bold')
      pdf.text('BAHAGIAN A — SENARAI ATLET & ACARA DIDAFTARKAN', 12, startY - 2)
      const rows = []
      let bil = 1
      atletSekolah
        .filter(a => { const p = myPendaftaran.find(x => samaIdAtlet(x, a)); return p && (p.acaraIds || []).length > 0 })
        .forEach(a => {
          const pRec     = myPendaftaran.find(p => samaIdAtlet(p, a))
          const acaraIds = pRec?.acaraIds || []
          const noBib    = a.noBib || pRec?.noBib || '—'
          const kat      = pRec?.kategoriOverride || pRec?.kategoriKod || kiraKategori(a.tarikhLahir, a.jantina, tahunKej, kategoriList) || '—'
          const acNama   = acaraIds.map(id => acaraMap[id]?.namaAcara || id).join(', ') || '—'
          rows.push([bil++, noBib, a.nama, a.noKP || a.atletId || '—', a.jantina, kat, acNama])
        })
      let senaraiHead = [['#', 'Nombor Badan', 'Nama Penuh', pakaiNoKP ? 'No. KP' : 'ID Murid', 'J', 'Kat', 'Acara Didaftarkan']]
      let senaraiBody = rows
      let senaraiGaya = { 0: { halign: 'center', cellWidth: 8 }, 1: { cellWidth: 22, fontStyle: 'bold' }, 3: { cellWidth: 28, font: 'courier' }, 4: { halign: 'center', cellWidth: 8 }, 5: { halign: 'center', cellWidth: 10 } }
      if (!PAKAI_BIB) ({ head: senaraiHead, body: senaraiBody, colStyles: senaraiGaya } = buangLajurBib(senaraiHead, senaraiBody, senaraiGaya))
      autoTable(pdf, {
        startY,
        head: senaraiHead,
        body: senaraiBody,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: { fillColor: [0, 51, 153], textColor: 255, fontStyle: 'bold', fontSize: 8 },
        alternateRowStyles: { fillColor: [245, 247, 255] },
        columnStyles: senaraiGaya,
        margin: { left: 12, right: 12 },
      })
      // Footer — setara KOAM
      const fy = (pdf.lastAutoTable?.finalY || startY + 20) + 15
      pdf.setFontSize(8); pdf.setFont('helvetica', 'normal')
      pdf.text(`Dicetak: ${tarikhCetak}`, 12, fy)
      pdf.text(`Jumlah Atlet: ${atletSekolah.length}   |   Jumlah Pendaftaran: ${totalDaftar}`, 12, fy + 5)
      pdf.setFont('helvetica', 'bold')
      pdf.text('Disediakan oleh:', pageW - 80, fy)
      pdf.text('Tandatangan Guru Pengiring:', pageW - 80, fy + 5)
      pdf.setFont('helvetica', 'normal')
      pdf.text('_________________________', pageW - 80, fy + 18)
      pdf.text('Cop Sekolah:', pageW - 80, fy + 22)
      pdf.text('_________________________', pageW - 80, fy + 32)
      pdf.setDrawColor(0, 51, 153); pdf.setLineWidth(0.3)
      pdf.line(12, fy + 38, pageW - 12, fy + 38)
      pdf.save(`PendaftaranAtlet_${kodSekolah}_${Date.now()}.pdf`)
    }

    function cetakByAcara() {
      const pdf    = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW  = pdf.internal.pageSize.getWidth()
      const startY = buatHeaderMSSM(pdf)
      pdf.setFontSize(9); pdf.setFont('helvetica', 'bold')
      pdf.text('BAHAGIAN B — SENARAI PENDAFTARAN MENGIKUT ACARA', 12, startY - 2)
      const rows = []
      let bil = 1
      acaraIkutSekolah
        .filter(a => a.isAktif !== false)
        .sort((a, b) => (a.kategoriKod || '').localeCompare(b.kategoriKod || ''))
        .forEach(a => {
          const aid      = a.aceraId || a.id
          const peserta  = pesertaSekolahByAcara[aid] || []
          if (peserta.length === 0) return
          const pesertaNama = peserta.map((p, i) => `${i+1}. ${p.namaAtlet}${PAKAI_BIB ? ` (${p.noBib || '—'})` : ''}`).join('\n')
          const katKod  = a.kategoriKod || ''
          const katObj  = kategoriList.find(k => (k.kod || k.id) === katKod)
          const katLabel = katObj?.label || katObj?.nama || katKod || '—'
          rows.push([bil++, aid, a.namaAcara, katLabel, a.jantina === 'L' ? 'Lelaki' : 'Perempuan', pesertaNama])
        })
      if (rows.length === 0) {
        pdf.setFontSize(10); pdf.text('Tiada pendaftaran untuk sekolah ini.', pageW / 2, startY + 10, { align: 'center' })
      } else {
        autoTable(pdf, {
          startY,
          head: [['#', 'Kod Acara', 'Nama Acara', 'Kategori', 'Jantina', 'Peserta Sekolah']],
          body: rows,
          styles: { fontSize: 8, cellPadding: 2 },
          headStyles: { fillColor: [0, 51, 153], textColor: 255, fontStyle: 'bold', fontSize: 8 },
          alternateRowStyles: { fillColor: [245, 247, 255] },
          columnStyles: { 0: { halign: 'center', cellWidth: 8 }, 1: { cellWidth: 22, fontStyle: 'bold' }, 3: { halign: 'center', cellWidth: 16 }, 4: { halign: 'center', cellWidth: 16 } },
          margin: { left: 12, right: 12 },
        })
      }
      // Footer — setara KOAM
      const fy = (pdf.lastAutoTable?.finalY || startY + 20) + 15
      pdf.setFontSize(8); pdf.setFont('helvetica', 'normal')
      pdf.text(`Dicetak: ${tarikhCetak}`, 12, fy)
      pdf.text(`Jumlah Acara Didaftarkan: ${rows.length}`, 12, fy + 5)
      pdf.setFont('helvetica', 'bold')
      pdf.text('Disahkan oleh Guru Pengiring:', pageW - 80, fy)
      pdf.setFont('helvetica', 'normal')
      pdf.text('_________________________', pageW - 80, fy + 12)
      pdf.text('Cop Sekolah:', pageW - 80, fy + 16)
      pdf.text('_________________________', pageW - 80, fy + 26)
      pdf.setDrawColor(0, 51, 153); pdf.setLineWidth(0.3)
      pdf.line(12, fy + 32, pageW - 12, fy + 32)
      pdf.save(`PendaftaranAcara_${kodSekolah}_${Date.now()}.pdf`)
    }

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {[
            { l: 'Sekolah',         v: namaSekolah,           c: 'text-[#003399]',  bg: 'bg-blue-50' },
            { l: 'Jumlah Atlet',    v: atletSekolah.length,   c: 'text-green-700',  bg: 'bg-green-50' },
            { l: 'Atlet Daftar',    v: myPendaftaran.length,  c: 'text-indigo-700', bg: 'bg-indigo-50' },
            { l: 'Jml Pendaftaran', v: totalDaftar,            c: 'text-amber-700',  bg: 'bg-amber-50' },
          ].map(s => (
            <div key={s.l} className={`${s.bg} rounded-xl px-3 py-2.5 text-center`}>
              <p className={`text-sm font-black ${s.c} truncate`}>{s.v}</p>
              <p className="text-[9px] text-gray-500 uppercase tracking-wide">{s.l}</p>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-5 py-4 space-y-3">
          <div>
            <p className="text-sm font-bold text-gray-800">Cetak Senarai Pendaftaran</p>
            <p className="text-xs text-gray-400 mt-0.5">Format MSSM dengan logo, tanda tangan guru pengiring, dan cop sekolah.</p>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <button onClick={cetakByAtlet} disabled={atletSekolah.length === 0}
              className="flex items-center gap-3 px-4 py-3 bg-[#003399] text-white rounded-xl hover:bg-[#002288] disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              <svg className="w-8 h-8 bg-white/20 rounded-lg p-1.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
              <div className="text-left">
                <p className="text-xs font-black">Cetak By Atlet</p>
                <p className="text-[10px] text-white/70">No.Badan | Nama | No.KP | Kat | Acara Didaftarkan</p>
              </div>
            </button>
            <button onClick={cetakByAcara} disabled={totalDaftar === 0}
              className="flex items-center gap-3 px-4 py-3 bg-indigo-700 text-white rounded-xl hover:bg-indigo-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              <svg className="w-8 h-8 bg-white/20 rounded-lg p-1.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
              <div className="text-left">
                <p className="text-xs font-black">Cetak By Acara</p>
                <p className="text-[10px] text-white/70">Kod Acara | Nama Acara | Kat | Peserta Sekolah</p>
              </div>
            </button>
          </div>

          {!logosLoaded ? (
            <p className="text-[10px] text-gray-400">Memuatkan logo…</p>
          ) : (logos.kiri || logos.kanan || logos.kej) ? (
            <div className="px-3 py-2 bg-green-50 border border-green-200 rounded-lg">
              <div className="flex items-center gap-1.5">
                <svg className="w-3 h-3 text-green-600 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                <p className="text-[10px] text-green-700 font-semibold">Logo akan disertakan dalam cetakan</p>
              </div>
              <div className="flex items-center gap-3 mt-1.5">
                {logos.kiri  && <div className="text-center"><img src={logos.kiri}  alt="" className="h-8 w-8 object-contain mx-auto border border-green-200 rounded bg-white p-0.5" /><p className="text-[8px] text-green-600 mt-0.5">Kiri</p></div>}
                {logos.kej   && <div className="text-center"><img src={logos.kej}   alt="" className="h-8 w-8 object-contain mx-auto border border-green-200 rounded bg-white p-0.5" /><p className="text-[8px] text-green-600 mt-0.5">Kejohanan</p></div>}
                {logos.kanan && <div className="text-center"><img src={logos.kanan} alt="" className="h-8 w-8 object-contain mx-auto border border-green-200 rounded bg-white p-0.5" /><p className="text-[8px] text-green-600 mt-0.5">Kanan</p></div>}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2 py-1.5 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-[10px] text-amber-700">Logo belum dikonfigurasi. Sila muat naik logo dalam Tetapan → Home.</p>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── Tab: Pengesahan Pendaftaran (Start List) ──────────────────────────────────
  function renderTabStartList() {
    const myAcaraIds = new Set(myPendaftaran.flatMap(p => p.acaraIds || []))
    const acaraDenganHeat = acaraList.filter(a => {
      const aid = a.aceraId || a.id
      return heatDijanaMap[aid] === true && myAcaraIds.has(aid) && a.isAktif !== false
    })
    const katSLOptions = [...new Set(acaraDenganHeat.map(a => a.kategoriKod))].sort()
    const acaraSLFiltered = acaraDenganHeat
      .filter(a => slFilterKat === 'semua' || a.kategoriKod === slFilterKat)
      .filter(a => !slSearch.trim() || (a.namaAcara || '').toLowerCase().includes(slSearch.trim().toLowerCase()))
      .sort((a, b) => (a.noAcara || 0) - (b.noAcara || 0))

    async function handleSahkan() {
      if (!kejohanan?.id || !kodSekolah) return
      if (!window.confirm('Sahkan pendaftaran? Tindakan ini akan mengunci pendaftaran. Tiada perubahan boleh dibuat melalui sistem selepas ini.')) return
      setMengesah(true)
      try {
        const data = { disahkan: true, tarikhSahkan: serverTimestamp(), namaSekolah, kodSekolah }
        await setDoc(doc(db, 'tenants', schoolId, 'kejohanan', kejohanan.id, 'pengesahan', kodSekolah), data)
        setPengesahan({ ...data, tarikhSahkan: new Date() })
      } catch (e) { alert('Gagal sahkan: ' + e.message) }
      finally { setMengesah(false) }
    }

    const heatLabel = h => {
      if (h.fasa === 'final') return 'Final'
      if (h.fasa === 'saringan_qf') return 'Saringan/QF'
      if (h.fasa === 'saringan_sf') return 'Saringan/SF'
      return `Heat ${h.noHeat}`
    }

    return (
      <div className="space-y-4">

        {/* Banner */}
        {isDikunci ? (
          <div className="flex items-start gap-3 px-4 py-3.5 bg-green-50 border border-green-200 rounded-xl">
            <svg className="w-5 h-5 text-green-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            <div>
              <p className="text-xs font-bold text-green-800">Pendaftaran Dikunci</p>
              <p className="text-[10px] text-green-700 mt-0.5">
                Disahkan pada {pengesahan?.tarikhSahkan
                  ? new Date(pengesahan.tarikhSahkan?.toDate?.() || pengesahan.tarikhSahkan).toLocaleString('ms-MY', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : '—'}. Hubungi penganjur untuk sebarang perubahan.
              </p>
            </div>
          </div>
        ) : acaraDenganHeat.length > 0 ? (
          <div className="flex items-start justify-between gap-3 px-4 py-3.5 bg-amber-50 border border-amber-200 rounded-xl">
            <div className="flex items-start gap-3">
              <svg className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
              <div>
                <p className="text-xs font-bold text-amber-800">Semak Start List Pasukan Anda</p>
                <p className="text-[10px] text-amber-700 mt-0.5">Setelah disahkan, pendaftaran akan dikunci. Tiada perubahan boleh dibuat melalui sistem.</p>
              </div>
            </div>
            <button onClick={handleSahkan} disabled={mengesah}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold bg-[#003399] text-white rounded-lg hover:bg-[#002288] disabled:opacity-50 transition-colors whitespace-nowrap">
              {mengesah ? 'Menyimpan…' : <><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>Sahkan &amp; Kunci</>}
            </button>
          </div>
        ) : null}

        {/* Belum ada heat */}
        {acaraDenganHeat.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-5">
            <div className="text-center space-y-1">
              {heatMapLoading ? (
                <><svg className="w-6 h-6 text-gray-300 mx-auto animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8h4z"/></svg><p className="text-xs text-gray-400">Menyemak start list…</p></>
              ) : (
                <><svg className="w-8 h-8 text-gray-200 mx-auto" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg><p className="text-xs font-bold text-gray-500">Belum Bersedia untuk Pengesahan</p><p className="text-[10px] text-gray-400">Tab akan bertukar apabila start list dijana oleh penganjur.</p></>
              )}
            </div>
            {!heatMapLoading && (
              <div className="space-y-0">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-3">Aliran Pengesahan Pendaftaran</p>
                {[
                  { no: 1, label: 'Daftar semua atlet ke acara',      done: myPendaftaran.length > 0,  sub: myPendaftaran.length > 0 ? `${myPendaftaran.length} atlet sudah didaftarkan` : 'Pergi ke tab "Daftar Acara"' },
                  { no: 2, label: 'Penganjur jana start list (heat)',  done: pengesahanReady,            sub: pengesahanReady ? 'Start list sudah dijana' : 'Menunggu penganjur — tiada tindakan diperlukan', waiting: !pengesahanReady },
                  { no: 3, label: 'Semak Start List pasukan anda',     done: false,                     sub: 'Tab ini akan bertukar apabila start list tersedia' },
                  { no: 4, label: 'Klik "Sahkan & Kunci" pendaftaran', done: false,                     sub: 'Pendaftaran akan dikunci selepas disahkan' },
                ].map(step => (
                  <div key={step.no} className="flex gap-3 py-2.5 border-b border-gray-50 last:border-0">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-black ${step.done ? 'bg-green-500 text-white' : step.waiting ? 'bg-amber-400 text-white animate-pulse' : 'bg-gray-200 text-gray-500'}`}>
                      {step.done ? '✓' : step.no}
                    </div>
                    <div>
                      <p className={`text-xs font-semibold ${step.done ? 'text-green-700' : 'text-gray-600'}`}>{step.label}</p>
                      <p className="text-[10px] text-gray-400 mt-0.5">{step.sub}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 111 11a6 6 0 0116 0z" /></svg>
                <input type="text" placeholder="Cari acara…" value={slSearch} onChange={e => setSlSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-xs border border-gray-200 rounded-lg bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399]" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['semua', ...katSLOptions].map(k => (
                  <button key={k} onClick={() => setSlFilterKat(k)}
                    className={`px-2.5 py-1.5 text-[10px] font-bold rounded-lg border transition-colors ${slFilterKat === k ? 'bg-[#003399] text-white border-[#003399]' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}>
                    {k === 'semua' ? 'Semua' : (kategoriList.find(x => (x.kod || x.id) === k)?.label || k)}
                  </button>
                ))}
              </div>
            </div>

            {/* Senarai acara dengan heat */}
            {slHeatLoading ? (
              <div className="py-10 text-center text-xs text-gray-400">Memuatkan start list…</div>
            ) : acaraSLFiltered.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-400">Tiada acara sepadan.</div>
            ) : (
              <div className="space-y-3">
                {acaraSLFiltered.map(a => {
                  const aid            = a.aceraId || a.id
                  const heatsBelumFetch = slHeatData[aid] === undefined
                  const heats          = slHeatData[aid] || []
                  const isPadang       = ['padang_lompat', 'padang_balin'].includes(a.jenisAcara)
                  const isRelay        = a.jenisAcara === 'relay'
                  const pesertaRows    = heats.flatMap(h =>
                    (h.peserta || []).filter(p => p.kodSekolah === kodSekolah).map(p => ({ ...p, _heat: h }))
                  )
                  return (
                    <div key={aid} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                      <div className="px-4 py-2.5 bg-[#003399] flex items-center gap-2">
                        <span className="text-[10px] font-black text-white">#{a.noAcara || '—'}</span>
                        <span className="text-xs font-bold text-white">{a.namaAcara}</span>
                        <span className={`ml-auto text-[9px] font-black ${a.jantina === 'L' ? 'text-blue-200' : 'text-pink-200'}`}>
                          {a.jantina === 'L' ? 'LELAKI' : 'PEREMPUAN'}
                        </span>
                      </div>
                      {heatsBelumFetch ? (
                        <div className="px-4 py-3 flex items-center gap-2 text-[10px] text-gray-400">
                          <svg className="w-3 h-3 animate-spin shrink-0" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg>
                          Memuatkan…
                        </div>
                      ) : pesertaRows.length === 0 ? (
                        <div className="px-4 py-3 text-[10px] text-gray-400 italic">Tiada atlet pasukan anda dalam acara ini.</div>
                      ) : isRelay ? (
                        <table className="w-full text-xs">
                          <thead><tr className="bg-gray-50 border-b border-gray-100"><th className="px-3 py-2 text-center font-bold text-gray-500 text-[10px] w-16">Lorong</th><th className="px-3 py-2 text-left font-bold text-gray-500 text-[10px]">Sekolah</th><th className="px-3 py-2 text-left font-bold text-gray-500 text-[10px]">Ahli Pasukan</th><th className="px-3 py-2 text-center font-bold text-gray-500 text-[10px] w-20">Heat</th></tr></thead>
                          <tbody className="divide-y divide-gray-50">
                            {pesertaRows.map((p, idx) => (
                              <tr key={idx} className="hover:bg-blue-50/30">
                                <td className="px-3 py-2 text-center"><span className="font-black text-[#003399] text-sm">{p.lorong ?? '—'}</span></td>
                                <td className="px-3 py-2 font-semibold text-gray-800">{p.kodSekolah || '—'}</td>
                                <td className="px-3 py-2 text-gray-600 text-[10px]">{(p.ahliPasukan || []).map(x => x.namaAtlet || x.noBib || '?').join(', ') || '—'}</td>
                                <td className="px-3 py-2 text-center"><span className="text-[9px] font-bold px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded-full">{heatLabel(p._heat)}</span></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <table className="w-full text-xs">
                          <thead><tr className="bg-gray-50 border-b border-gray-100"><th className="px-3 py-2 text-center font-bold text-gray-500 text-[10px] w-16">{isPadang ? '#' : 'Lorong'}</th><th className="px-3 py-2 text-left font-bold text-gray-500 text-[10px]">Nama Atlet</th>{PAKAI_BIB && <th className="px-3 py-2 text-center font-bold text-gray-500 text-[10px] w-20">No. Badan</th>}<th className="px-3 py-2 text-center font-bold text-gray-500 text-[10px] w-20">Heat</th></tr></thead>
                          <tbody className="divide-y divide-gray-50">
                            {pesertaRows.map((p, idx) => (
                              <tr key={idx} className="hover:bg-blue-50/30">
                                <td className="px-3 py-2 text-center"><span className="font-black text-[#003399] text-sm">{isPadang ? (p.giliran ?? '—') : (p.lorong ?? '—')}</span></td>
                                <td className="px-3 py-2 font-semibold text-gray-800">{p.namaAtlet || '—'}</td>
                                {PAKAI_BIB && <td className="px-3 py-2 text-center font-mono text-gray-600">{p.noBib || '—'}</td>}
                                <td className="px-3 py-2 text-center"><span className="text-[9px] font-bold px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded-full">{heatLabel(p._heat)}</span></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  if (!schoolId || !kodSekolah) {
    return (
      <div className="p-6 text-center text-sm text-gray-400">
        Akaun tidak lengkap. Hubungi pentadbir.
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 space-y-4 w-full">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-gray-900">Panel Pengurus Pasukan</h1>
          {sekolahData?.namaSekolah && (
            <p className="text-xs text-gray-500 mt-0.5">{sekolahData.namaSekolah}</p>
          )}
        </div>
        {kejohanan && (
          <div className="text-right">
            <p className="text-[10px] text-gray-400">Kejohanan Aktif</p>
            <p className="text-xs font-bold text-[#003399]">{kejohanan.namaKejohanan}</p>
          </div>
        )}
      </div>

      {fetchErr && !loading && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-xs text-red-700 flex items-center justify-between gap-3">
          <span>{fetchErr}</span>
          <button onClick={fetchAll} className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold hover:bg-red-700">Cuba Lagi</button>
        </div>
      )}

      {!kejohanan && !loading && !fetchErr && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-800">
          Tiada kejohanan aktif. Hubungi pentadbir untuk aktifkan kejohanan.
        </div>
      )}

      {/* Dokumen Muat Turun + Pautan Kumpulan */}
      {(dokumenMuatTurun.length > 0 || (linkWasap && tajukWasap) || (linkTelegram && tajukTelegram)) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {linkWasap && tajukWasap && (
            <a href={linkWasap} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-3 p-4 bg-white border border-green-200 hover:border-green-400 hover:bg-green-50 rounded-xl transition-all shadow-sm group">
              <div className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-gray-800 leading-tight">{tajukWasap}</p>
                {arahanWasap && <p className="text-xs text-gray-500 mt-0.5 leading-snug">{arahanWasap}</p>}
              </div>
              <svg className="w-4 h-4 text-gray-300 group-hover:text-green-500 shrink-0 transition-colors" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </a>
          )}
          {linkTelegram && tajukTelegram && (
            <a href={linkTelegram} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-3 p-4 bg-white border border-sky-200 hover:border-sky-400 hover:bg-sky-50 rounded-xl transition-all shadow-sm group">
              <div className="w-10 h-10 rounded-full bg-sky-500 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-gray-800 leading-tight">{tajukTelegram}</p>
                {arahanTelegram && <p className="text-xs text-gray-500 mt-0.5 leading-snug">{arahanTelegram}</p>}
              </div>
              <svg className="w-4 h-4 text-gray-300 group-hover:text-sky-500 shrink-0 transition-colors" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </a>
          )}
          {dokumenMuatTurun.map((d, i) => (
            <a key={i} href={d.url} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-3 p-4 bg-white border border-gray-200 hover:border-[#003399] hover:bg-blue-50 rounded-xl transition-all shadow-sm group">
              <div className="w-10 h-10 rounded-full bg-[#003399] flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide">Muat Turun</p>
                <p className="text-sm font-bold text-gray-800 leading-tight">{d.nama}</p>
              </div>
              <svg className="w-4 h-4 text-gray-300 group-hover:text-[#003399] shrink-0 transition-colors" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </a>
          ))}
        </div>
      )}

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1 p-1 bg-gray-100 rounded-xl w-full">
        {PP_TABS.map(t => {
          const isActive = activeTab === t.k
          let tabCls = isActive
            ? 'bg-white text-[#003399] shadow-sm'
            : t.k === 'startlist'
              ? isDikunci
                ? 'bg-green-50 text-green-700 hover:bg-green-100'
                : pengesahanReady
                  ? 'bg-blue-50 text-[#003399] hover:bg-blue-100'
                  : 'text-gray-400 hover:text-gray-600'
              : 'text-gray-500 hover:text-gray-700'
          return (
            <button key={t.k} onClick={() => setActiveTab(t.k)}
              className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${tabCls}`}>
              {t.icon}{t.l}
              {t.k === 'startlist' && !isActive && (
                <span className={`w-2 h-2 rounded-full shrink-0 ${isDikunci ? 'bg-green-500' : pengesahanReady ? 'bg-[#003399] animate-pulse' : 'bg-gray-300'}`} />
              )}
            </button>
          )
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'atlet' && (
        <TabAtlet
          schoolId={schoolId}
          kodSekolah={kodSekolah}
          sekolahData={sekolahData}
          tahunKej={tahunKej}
          kategoriList={kategoriList}
          kejohananId={kejohanan?.id || null}
          kejohanan={kejohanan}
          acaraList={acaraList}
          isDikunci={isDikunci}
          modRumah={modRumah}
          pakaiNoKP={pakaiNoKP}
          myPendaftaran={myPendaftaran}
          onRefreshPend={refreshPend}
          onRefreshAtlet={refreshAtlet}
          pakaiBib={kejohanan?.pakaiBib !== false}
        />
      )}
      {activeTab === 'daftar' && (
        <TabDaftar
          schoolId={schoolId}
          kodSekolah={kodSekolah}
          sekolahData={sekolahData}
          kejohanan={kejohanan}
          tahunKej={tahunKej}
          kategoriList={kategoriList}
          atletSekolah={atletSekolah}
          pendaftaranList={pendaftaranList}
          acaraList={acaraList}
          loading={loading}
          fetchErr={fetchErr}
          onRefresh={refreshPend}
        />
      )}
      {activeTab === 'analisa'   && renderTabAnalisa()}
      {activeTab === 'status'    && renderTabStatus()}
      {activeTab === 'cetak'     && renderTabCetak()}
      {activeTab === 'startlist' && renderTabStartList()}
    </div>
  )
}
