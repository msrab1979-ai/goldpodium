/**
 * SekolahSetup — /dashboard/sekolah
 * Pengurusan sekolah: tambah, edit, aktif/nyahaktif, reset PIN, import Excel, export PDF, seed dummy
 */

import { useState, useEffect } from 'react'
import {
  collection, getDoc, doc, setDoc, updateDoc, deleteField,
  serverTimestamp, query, orderBy, writeBatch, where, limit,
} from 'firebase/firestore'
// Firebase Auth tidak digunakan lagi untuk sekolah — login via Firestore PIN check
import { db } from '../../firebase/config'
import { getDocsPelayan } from '../../utils/bacaPelayan'
import { useAuth } from '../../context/AuthContext'
import PasswordInput from '../../components/ui/PasswordInput'
import SenaraiKelasPanel from '../../components/SenaraiKelasPanel'
import { hashPin } from '../../utils/hashPin'
import { refPinPP, dataPinPP, medanPinSekolah } from '../../utils/pinPP'
import { prefixBertindih, ralatPrefixImport } from '../../utils/bibUtils'
import {
  MOD_RUMAH, MOD_SEKOLAH, JENIS_RUMAH, WARNA_RUMAH, istilah, setCacheMod,
  kodDariNama, prefixDariNama,
} from '../../utils/modTenant'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

// ─── Constants ────────────────────────────────────────────────────────────────

const KATEGORI_LIST_FALLBACK = []
const NEGERI_LIST   = ['Terengganu', 'Kelantan', 'Pahang', 'Johor', 'Selangor',
  'Perak', 'Kedah', 'Perlis', 'Pulau Pinang', 'Negeri Sembilan',
  'Melaka', 'Sabah', 'Sarawak', 'W.P. Kuala Lumpur', 'W.P. Labuan', 'W.P. Putrajaya']

const BIB_FORMAT_OPTIONS = [
  { value: 1, label: '1',   example: '1, 2, 3…'     },
  { value: 2, label: '01',  example: '01, 02, 03…'   },
  { value: 3, label: '001', example: '001, 002, 003…' },
]

// Jana contoh BIB: prefix + nombor dengan padding
function previewBib(prefix, mula, format) {
  if (!prefix) return '—'
  const p = (prefix || '').toUpperCase()
  const start = Number(mula) || 1
  const nums = [start, start + 1, start + 2]
  return nums.map(n => p + String(n).padStart(Number(format) || 3, '0')).join(', ') + '…'
}

const EMPTY_FORM = {
  kodSekolah: '', namaSekolah: '', kategori: 'SR', negeri: 'Terengganu',
  daerah: 'Kemaman', email: '', bibPrefix: '', bibMula: 1, bibFormat: 3, pin: '', isAktif: true,
}

const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm ' +
  'focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399] ' +
  'bg-gray-50 transition-colors'

// ─── Import: validate satu baris ─────────────────────────────────────────────

// Normalise semua kunci header — cover case mismatch (pin/PIN/Pin)
function normaliseRow(r) {
  const out = {}
  for (const [k, v] of Object.entries(r)) {
    out[k.trim().toLowerCase()] = v
  }
  // Peta nama alternatif → nama standard
  const MAP = {
    kodsekolah:  'kodSekolah',
    namasekolah: 'namaSekolah',
    bibprefix:   'bibPrefix',
    bibmula:     'bibMula',
    bibformat:   'bibFormat',
  }
  const norm = {}
  for (const [k, v] of Object.entries(out)) {
    norm[MAP[k] || k] = v
  }
  return norm
}

// Normalise pin — cover Excel strip leading zero (012345 → 12345)
function normalisePin(raw) {
  if (raw === null || raw === undefined || raw === '') return ''
  const s = String(raw).trim()
  // Pad balik ke 6 digit jika nombor (Excel strip leading zero)
  if (/^\d{1,6}$/.test(s)) return s.padStart(6, '0')
  return s
}

function validateImportRowSekolah(r) {
  const errors   = []
  const warnings = []

  const kod    = r.kodSekolah?.toString().trim()
  const nama   = r.namaSekolah?.toString().trim()
  const kat    = r.kategori?.toString().trim()
  const prefix = r.bibPrefix?.toString().trim()
  const pin    = normalisePin(r.pin)

  if (!kod)   errors.push('kodSekolah kosong')
  if (!nama)  errors.push('namaSekolah kosong')
  if (!kat)   errors.push('kategori kosong')
  if (!prefix) errors.push('bibPrefix kosong')
  else if (prefix.length > 5) errors.push('bibPrefix mesti ≤ 5 aksara')

  // bibFormat mesti 1, 2, atau 3 — bukan string seperti "001"
  const bf = r.bibFormat !== undefined && r.bibFormat !== ''
    ? Number(r.bibFormat) : null
  if (bf !== null && ![1, 2, 3].includes(bf))
    errors.push('bibFormat mesti 1, 2, atau 3 (bukan "001")')

  if (errors.length === 0) {
    if (!pin || !/^\d{6}$/.test(pin)) warnings.push('pin bukan 6 digit — akan guna 000000')
    if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email?.toString().trim()))
      warnings.push('format email tidak sah')
    if (!r.daerah?.toString().trim()) warnings.push('daerah kosong')
  }

  return {
    errors,
    warnings,
    status: errors.length > 0 ? 'error' : warnings.length > 0 ? 'warn' : 'ok',
    _pin: pin,  // simpan pin yang dah dinormalise untuk guna masa import
  }
}

// ─── Template download ────────────────────────────────────────────────────────

async function downloadTemplateSekolah() {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()

  // Sheet 1: SEKOLAH — headers + 3 contoh
  const headers = [
    'kodSekolah', 'namaSekolah', 'kategori', 'negeri', 'daerah',
    'email', 'bibPrefix', 'bibMula', 'bibFormat', 'pin',
  ]
  const examples = [
    ['KMN-SR-001', 'SK Sultan Ismail', 'SR', 'Terengganu', 'Kemaman', 'sk@moe.edu.my', 'SSI', 1, 3, '123456'],
    ['KMN-SM-001', 'SMK Kemaman', 'SM', 'Terengganu', 'Kemaman', '', 'MKM', 1, 3, '234567'],
    ['KMN-PPKI-001', 'SK (PPKI) Kemaman', 'PPKI', 'Terengganu', 'Kemaman', '', 'PPK', 1, 3, '345678'],
  ]
  const ws1 = XLSX.utils.aoa_to_sheet([headers, ...examples])

  // Format kolum pin sebagai TEXT — elak Excel strip leading zero (012345 → 12345)
  const pinCol = 'J'
  for (let row = 2; row <= examples.length + 1; row++) {
    const cell = `${pinCol}${row}`
    if (ws1[cell]) ws1[cell].t = 's'  // force string type
  }
  // Set lebar kolum + format text pada PIN (kolum index 9)
  ws1['!cols'] = [
    {wch:16},{wch:28},{wch:8},{wch:14},{wch:12},
    {wch:24},{wch:10},{wch:10},{wch:10},{wch:8, z:'@'},
  ]
  XLSX.utils.book_append_sheet(wb, ws1, 'SEKOLAH')

  // Sheet 2: RUJUKAN
  const rujukan = [
    ['KOLUM',      'NILAI SAH',           'NOTA'],
    ['kodSekolah', 'Teks unik',           'Huruf besar, tanpa ruang. Cth: KMN-SR-001'],
    ['namaSekolah','Teks',                'Nama penuh sekolah'],
    ['kategori',   'SR, SM, PPKI',        'SR = Sekolah Rendah, SM = Menengah, PPKI = Pendidikan Khas'],
    ['negeri',     'Nama negeri',         'Cth: Terengganu, Kelantan, Pahang'],
    ['daerah',     'Nama daerah',         'Cth: Kemaman'],
    ['email',      'Format emel atau kosong','Cth: sekolah@moe.edu.my'],
    ['bibPrefix',  'Teks ≤ 5 aksara',    'Huruf besar sahaja. Cth: SSI, MKM, PPK'],
    ['bibMula',    'Nombor (default: 1)', 'Nombor BIB permulaan'],
    ['bibFormat',  '1, 2, atau 3 (NOMBOR)',  '1=tiada pad (1,2,3), 2=2digit (01,02), 3=3digit (001,002). JANGAN isi "001" — isi nombor 1/2/3 sahaja'],
    ['pin',        '6 digit angka (TEXT)',  '⚠ Kolum ini FORMAT TEXT. Jangan tukar ke nombor. PIN bermula 0 contoh: 012345 mesti kekal sebagai teks'],
    ['','',''],
    ['NOTA PENTING','',''],
    ['Kolum wajib: kodSekolah, namaSekolah, kategori, bibPrefix','',''],
    ['pin tidak 6 digit: akan diguna 000000 (boleh reset kemudian via butang Reset PIN)','',''],
    ['kodSekolah duplikasi: rekod akan DIKEMASKINI (createdAt asal kekal)','',''],
    ['Header Excel tidak case-sensitive: PIN / pin / Pin semuanya OK','',''],
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(rujukan)
  ws2['!cols'] = [{wch:16},{wch:22},{wch:52}]
  XLSX.utils.book_append_sheet(wb, ws2, 'RUJUKAN')

  XLSX.writeFile(wb, 'template_sekolah_koam.xlsx')
}

// ─── Modal: Import Sekolah ────────────────────────────────────────────────────

function ImportSekolahModal({ onClose, onDone, schoolId }) {
  const [step,   setStep]   = useState('idle')   // idle | preview | importing | done
  const [rows,   setRows]   = useState([])
  const [result, setResult] = useState(null)
  const [err,    setErr]    = useState('')

  async function handleFile(e) {
    const file = e.target.files[0]
    if (!file) return
    setErr('')
    try {
      const XLSX = await import('xlsx')
      const buffer = await file.arrayBuffer()
      const wb  = XLSX.read(buffer, { type: 'array' })
      const ws  = wb.Sheets[wb.SheetNames[0]]
      const raw = XLSX.utils.sheet_to_json(ws, { defval: '' })
      if (raw.length === 0) { setErr('Fail kosong atau format salah.'); return }

      const parsed = raw.map((r, i) => {
        const norm = normaliseRow(r)
        return { data: norm, idx: i + 2, ...validateImportRowSekolah(norm) }
      })
      // B4: prefix BIB mesti unik seluruh tenant (fail + sekolah sedia ada)
      const sediaSnap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'sekolah'))
      const ralatP = ralatPrefixImport(
        parsed.map(p => ({ kod: p.data.kodSekolah, prefix: p.data.bibPrefix })),
        sediaSnap.docs.map(d => ({ id: d.id, ...d.data() })))
      ralatP.forEach((m, i) => {
        if (!m) return
        parsed[i].errors = [...parsed[i].errors, m]
        parsed[i].status = 'error'
      })
      setRows(parsed)
      setStep('preview')
    } catch (ex) {
      setErr('Gagal baca fail: ' + ex.message)
    }
  }

  async function handleImport(includeWarns) {
    const toImport = rows.filter(r => r.status === 'ok' || (includeWarns && r.status === 'warn'))
    if (toImport.length === 0) { setErr('Tiada rekod untuk diimport.'); return }
    setStep('importing')

    let success = 0, failed = 0
    const CHUNK = 500

    try {
      for (let i = 0; i < toImport.length; i += CHUNK / 2) {
        const chunk = toImport.slice(i, i + CHUNK / 2)   // 2 tulis setiap sekolah (sekolah + pinPP)

        // R7: hash semua PIN dahulu (async) sebelum batch
        const chunkWithHash = await Promise.all(chunk.map(async ({ data: r, _pin }) => {
          const pinSah = _pin && /^\d{6}$/.test(_pin) ? _pin : '000000'
          const ph     = await hashPin(pinSah)
          return { r, pinHash: ph }
        }))

        const batch = writeBatch(db)

        chunkWithHash.forEach(({ r, pinHash: ph }) => {
          const kod = r.kodSekolah.toString().trim().toUpperCase()
          const bf  = [1, 2, 3].includes(Number(r.bibFormat)) ? Number(r.bibFormat) : 3

          batch.set(doc(db, 'tenants', schoolId, 'sekolah', kod), {
            kodSekolah:  kod,
            namaSekolah: r.namaSekolah.toString().trim(),
            kategori:    r.kategori.toString().trim().toUpperCase(),
            negeri:      r.negeri?.toString().trim() || 'Terengganu',
            daerah:      r.daerah?.toString().trim() || '',
            email:       r.email?.toString().trim() || '',
            bibPrefix:   r.bibPrefix.toString().trim().toUpperCase(),
            bibMula:     Number(r.bibMula) || 1,
            bibFormat:   bf,
            ...medanPinSekolah(ph),   // R7: simpan hash, bukan plain text
            isAktif:     true,
            updatedAt:   serverTimestamp(),
            // createdAt TIDAK disertakan — merge kekal nilai asal bagi sekolah sedia ada
          }, { merge: true })
          batch.set(refPinPP(schoolId, kod), dataPinPP(ph))
        })

        try {
          await batch.commit()
          success += chunk.length
        } catch {
          failed += chunk.length
        }
      }

      setResult({ success, failed })
      setStep('done')
    } catch (ex) {
      setErr('Gagal import: ' + ex.message)
      setStep('preview')
    }
  }

  const okCount   = rows.filter(r => r.status === 'ok').length
  const warnCount = rows.filter(r => r.status === 'warn').length
  const errCount  = rows.filter(r => r.status === 'error').length

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 overflow-y-auto py-8 px-4">
      <div className="bg-white w-full max-w-3xl rounded-xl shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="bg-[#003399] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <p className="text-[10px] text-white/50 uppercase tracking-widest">Import Excel / CSV</p>
            <p className="text-sm font-bold">Import Sekolah ke Sistem</p>
          </div>
          <button onClick={onClose} className="text-white/60 hover:text-white text-lg">✕</button>
        </div>

        <div className="p-5 space-y-4">
          {err && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{err}</p>
          )}

          {/* Step: idle */}
          {step === 'idle' && (
            <div className="border-2 border-dashed border-gray-200 rounded-xl p-10 text-center space-y-3">
              <p className="text-3xl">📂</p>
              <p className="text-sm font-semibold text-gray-700">Pilih fail Excel (.xlsx) atau CSV (.csv)</p>
              <p className="text-xs text-gray-400">
                Gunakan template yang disediakan untuk elak ralat format.<br />
                Sheet pertama dalam fail akan dibaca sebagai data sekolah.
              </p>
              <label className="inline-block mt-2 px-6 py-2.5 bg-[#003399] hover:bg-[#002277] text-white text-xs font-bold rounded-lg cursor-pointer transition-colors">
                Pilih Fail
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFile} />
              </label>
            </div>
          )}

          {/* Step: preview */}
          {step === 'preview' && (
            <>
              {/* Summary cards */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-green-50 border border-green-200 rounded-xl px-3 py-3 text-center">
                  <p className="text-2xl font-black text-green-700">{okCount}</p>
                  <p className="text-[10px] text-green-600 font-bold uppercase tracking-wide mt-0.5">OK — Sedia Import</p>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-3 text-center">
                  <p className="text-2xl font-black text-amber-600">{warnCount}</p>
                  <p className="text-[10px] text-amber-600 font-bold uppercase tracking-wide mt-0.5">Amaran (boleh import)</p>
                </div>
                <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-3 text-center">
                  <p className="text-2xl font-black text-red-600">{errCount}</p>
                  <p className="text-[10px] text-red-600 font-bold uppercase tracking-wide mt-0.5">Error — akan skip</p>
                </div>
              </div>

              {/* Preview table */}
              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
                      <tr className="text-[10px] text-gray-400 uppercase tracking-wide">
                        <th className="px-3 py-2 text-left w-12">Baris</th>
                        <th className="px-3 py-2 text-left">Kod</th>
                        <th className="px-3 py-2 text-left">Nama Sekolah</th>
                        <th className="px-2 py-2 text-center w-14">Kat.</th>
                        <th className="px-2 py-2 text-center w-16">Prefix</th>
                        <th className="px-3 py-2 text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(r => (
                        <tr key={r.idx} className={`border-b border-gray-50 ${
                          r.status === 'error' ? 'bg-red-50' :
                          r.status === 'warn'  ? 'bg-amber-50' : ''
                        }`}>
                          <td className="px-3 py-2 text-gray-400 font-mono text-[10px]">{r.idx}</td>
                          <td className="px-3 py-2 font-mono text-gray-700">{r.data.kodSekolah || '—'}</td>
                          <td className="px-3 py-2 font-semibold text-gray-800">{r.data.namaSekolah || '—'}</td>
                          <td className="px-2 py-2 text-center font-mono">{r.data.kategori || '—'}</td>
                          <td className="px-2 py-2 text-center font-mono font-bold text-[#003399]">{r.data.bibPrefix || '—'}</td>
                          <td className="px-3 py-2">
                            {r.status === 'ok' && (
                              <span className="text-green-600 font-semibold text-[10px]">✓ OK</span>
                            )}
                            {r.status === 'warn' && (
                              <span className="text-amber-600 font-semibold text-[10px]" title={r.warnings.join(', ')}>
                                ⚠ {r.warnings[0]}
                              </span>
                            )}
                            {r.status === 'error' && (
                              <span className="text-red-600 font-semibold text-[10px]" title={r.errors.join(', ')}>
                                ✗ {r.errors[0]}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-3 pt-1">
                <button
                  onClick={() => handleImport(true)}
                  disabled={okCount + warnCount === 0}
                  className="flex-1 py-2.5 bg-[#003399] hover:bg-[#002277] disabled:bg-gray-200 disabled:text-gray-400 text-white text-xs font-bold rounded-lg transition-colors"
                >
                  Import Semua ({okCount + warnCount} sekolah)
                </button>
                {errCount > 0 && okCount > 0 && (
                  <button
                    onClick={() => handleImport(false)}
                    className="flex-1 py-2.5 bg-green-600 hover:bg-green-700 text-white text-xs font-bold rounded-lg transition-colors"
                  >
                    Import OK Sahaja ({okCount} sekolah)
                  </button>
                )}
                <button onClick={() => { setStep('idle'); setRows([]) }}
                  className="px-4 py-2.5 border border-gray-200 text-xs text-gray-500 rounded-lg hover:bg-gray-50">
                  Pilih Semula
                </button>
              </div>
            </>
          )}

          {/* Step: importing */}
          {step === 'importing' && (
            <div className="py-14 text-center space-y-3">
              <div className="w-10 h-10 border-2 border-[#003399] border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-sm text-gray-500">Mengimport sekolah ke Firestore…</p>
              <p className="text-xs text-gray-400">Sila tunggu, jangan tutup tetingkap ini.</p>
            </div>
          )}

          {/* Step: done */}
          {step === 'done' && result && (
            <div className="py-10 text-center space-y-4">
              <p className="text-4xl">✅</p>
              <p className="text-sm font-bold text-gray-800">Import Selesai!</p>
              <div className="flex justify-center gap-4">
                <div className="bg-green-50 border border-green-200 rounded-xl px-6 py-3">
                  <p className="text-2xl font-black text-green-700">{result.success}</p>
                  <p className="text-[10px] text-green-600 font-semibold">Sekolah Berjaya</p>
                </div>
                {result.failed > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-xl px-6 py-3">
                    <p className="text-2xl font-black text-red-600">{result.failed}</p>
                    <p className="text-[10px] text-red-600 font-semibold">Gagal</p>
                  </div>
                )}
              </div>
              <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mx-auto max-w-xs">
                Sekolah dengan pin "000000" — sila reset PIN melalui butang Reset PIN.
              </p>
              <button onClick={onDone}
                className="px-8 py-2.5 bg-[#003399] hover:bg-[#002277] text-white text-xs font-bold rounded-lg transition-colors">
                Tutup & Muat Semula
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Badge ────────────────────────────────────────────────────────────────────

const KATEG_CLS = {
  SR:   'bg-blue-100 text-blue-700',
  SM:   'bg-green-100 text-green-700',
  PPKI: 'bg-purple-100 text-purple-700',
}
function KategBadge({ k }) {
  const cls = KATEG_CLS[k] || 'bg-gray-100 text-gray-600'
  return <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${cls}`}>{k}</span>
}

function StatusBadge({ aktif }) {
  return (
    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
      aktif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
    }`}>{aktif ? 'Aktif' : 'Nyahaktif'}</span>
  )
}

// ─── FormField ────────────────────────────────────────────────────────────────

function FormField({ label, required, hint, children }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
      {hint && <p className="text-[10px] text-gray-400 mt-1">{hint}</p>}
    </div>
  )
}

// ─── Modal Tambah / Edit ──────────────────────────────────────────────────────

function SekolahModal({ initial, onClose, onSaved, jenisList = KATEGORI_LIST_FALLBACK, schoolId, modRumah = false }) {
  const isEdit  = !!initial
  const ist     = istilah(modRumah ? MOD_RUMAH : MOD_SEKOLAH)
  const [form,  setForm]  = useState(initial ?? (modRumah
    ? { ...EMPTY_FORM, kategori: JENIS_RUMAH, negeri: '', daerah: '', warna: WARNA_RUMAH[0].hex }
    : EMPTY_FORM))
  const [busy,  setBusy]  = useState(false)
  const [err,   setErr]   = useState('')
  // Mod rumah (tambah): kod + prefix BIB auto dari nama sehingga admin ubah sendiri
  const [autoKod, setAutoKod] = useState(modRumah && !isEdit)
  const [autoBib, setAutoBib] = useState(modRumah && !isEdit)

  function set(k, v) { setForm(f => ({ ...f, [k]: v })) }

  function setNama(v) {
    setForm(f => ({
      ...f,
      namaSekolah: v,
      ...(autoKod ? { kodSekolah: kodDariNama(v) } : {}),
      ...(autoBib ? { bibPrefix: prefixDariNama(v) } : {}),
    }))
  }

  const dataWarna = modRumah ? { warna: form.warna || '' } : {}

  async function handleSubmit(e) {
    e.preventDefault()
    setErr('')

    if (!form.kodSekolah.trim())  return setErr(`${ist.kod} diperlukan.`)
    if (!form.namaSekolah.trim()) return setErr(`${ist.nama} diperlukan.`)
    if (!form.bibPrefix.trim())   return setErr('Bib Prefix diperlukan.')
    if (!isEdit && !/^\d{6}$/.test(form.pin)) return setErr('PIN mesti 6 digit angka.')
    if (isEdit && form.pin && !/^\d{6}$/.test(form.pin)) return setErr('PIN mesti tepat 6 digit angka.')

    const kodBaru    = form.kodSekolah.trim().toUpperCase()
    const kodLama    = initial?.kodSekolah
    const kodBerubah = isEdit && kodBaru !== kodLama

    setBusy(true)
    try {
      // Semak kod baru tidak bertindih
      if (!isEdit || kodBerubah) {
        const snap = await getDoc(doc(db, 'tenants', schoolId, 'sekolah', kodBaru))
        if (snap.exists()) {
          setErr(`Kod "${kodBaru}" sudah digunakan. Sila guna kod lain.`)
          setBusy(false)
          return
        }
      }

      // B4: bibPrefix mesti unik SELURUH tenant — noBib ialah identiti murid dalam heat/
      // keputusan; dulu unik dalam kategori sahaja → sekolah SR & SM boleh dapat BIB kembar
      const prefixBaru   = form.bibPrefix.trim().toUpperCase()
      const prefixBerubah = isEdit ? prefixBaru !== (initial?.bibPrefix || '').toUpperCase() : true
      if (prefixBerubah) {
        const prefixSnap = await getDocsPelayan(query(
          collection(db, 'tenants', schoolId, 'sekolah'),
          where('bibPrefix', '==', prefixBaru)
        ))
        const clash = prefixSnap.docs.find(d => d.id !== kodBaru && d.id !== kodLama)
        if (clash) {
          setErr(`BIB Prefix "${prefixBaru}" sudah digunakan oleh ${clash.data().namaSekolah} (${clash.id}). Prefix mesti unik supaya Nombor Badan tidak bertindih.`)
          setBusy(false)
          return
        }
      }

      // Block perubahan kodSekolah jika ada atlet berdaftar — elak orphan records
      if (kodBerubah) {
        const atletSnap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'atlet'), where('kodSekolah', '==', kodLama), limit(1)))
        if (!atletSnap.empty) {
          setErr(`Kod sekolah tidak boleh diubah — terdapat atlet yang menggunakan kod "${kodLama}". Sila hubungi pentadbir sistem.`)
          setBusy(false)
          return
        }
      }

      if (!isEdit) {
        // ── TAMBAH BARU — hash PIN sebelum simpan ────────────────────────────
        const ph = await hashPin(form.pin)
        const batch = writeBatch(db)
        batch.set(refPinPP(schoolId, kodBaru), dataPinPP(ph))
        batch.set(doc(db, 'tenants', schoolId, 'sekolah', kodBaru), {
          kodSekolah:  kodBaru,
          namaSekolah: form.namaSekolah.trim(),
          kategori:    form.kategori,
          negeri:      form.negeri,
          daerah:      form.daerah.trim(),
          email:       form.email.trim(),
          bibPrefix:   form.bibPrefix.trim().toUpperCase(),
          bibMula:     Number(form.bibMula) || 1,
          bibFormat:   Number(form.bibFormat) || 3,
          ...medanPinSekolah(ph),    // R7: simpan hash sahaja
          ...dataWarna,
          isAktif:     true,
          createdAt:   serverTimestamp(),
        })
        await batch.commit()

      } else if (kodBerubah) {
        // ── EDIT + KOD BERUBAH — pindah dokumen, hash PIN baru jika ada ─────
        const dataLama = (await getDoc(doc(db, 'tenants', schoolId, 'sekolah', kodLama))).data()
        // Guna pinHash baru jika PIN diubah, kekal pinHash lama jika tidak
        const pinHashAktif = form.pin
          ? await hashPin(form.pin)
          : (dataLama?.pinHash || (await getDoc(refPinPP(schoolId, kodLama))).data()?.pinHash || null)

        // buang plain pin lama + pinHash (ditulis semula hanya melalui medanPinSekolah)
        const { pin: _drop, pinHash: _ph, ...dataLamaBersih } = dataLama || {}
        const batch = writeBatch(db)
        batch.set(doc(db, 'tenants', schoolId, 'sekolah', kodBaru), {
          ...dataLamaBersih,
          kodSekolah:  kodBaru,
          namaSekolah: form.namaSekolah.trim(),
          kategori:    form.kategori,
          negeri:      form.negeri || '',
          daerah:      (form.daerah || '').trim(),
          email:       (form.email || '').trim(),
          bibPrefix:   form.bibPrefix.trim().toUpperCase(),
          bibMula:     Number(form.bibMula) || 1,
          bibFormat:   Number(form.bibFormat) || 3,
          ...medanPinSekolah(pinHashAktif),  // R7: hash sahaja
          ...dataWarna,
          updatedAt:   serverTimestamp(),
        })
        batch.delete(doc(db, 'tenants', schoolId, 'sekolah', kodLama))
        if (pinHashAktif) batch.set(refPinPP(schoolId, kodBaru), dataPinPP(pinHashAktif))
        batch.delete(refPinPP(schoolId, kodLama))
        await batch.commit()

      } else {
        // ── EDIT BIASA — kemaskini medan + PIN jika berubah ─────────────────
        const updateData = {
          namaSekolah: form.namaSekolah.trim(),
          kategori:    form.kategori,
          negeri:      form.negeri || '',
          daerah:      (form.daerah || '').trim(),
          email:       (form.email || '').trim(),
          bibPrefix:   form.bibPrefix.trim().toUpperCase(),
          bibMula:     Number(form.bibMula) || 1,
          bibFormat:   Number(form.bibFormat) || 3,
          ...dataWarna,
          updatedAt:   serverTimestamp(),
        }
        // PIN berubah — hash dan simpan, buang plain pin lama
        const batch = writeBatch(db)
        if (form.pin) {
          const ph = await hashPin(form.pin)
          Object.assign(updateData, medanPinSekolah(ph))
          updateData.pin = deleteField()
          batch.set(refPinPP(schoolId, kodLama), dataPinPP(ph))
        }
        batch.update(doc(db, 'tenants', schoolId, 'sekolah', kodLama), updateData)
        await batch.commit()
      }

      onSaved()
      onClose()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-bold text-gray-800">
            {isEdit ? `Edit — ${initial.namaSekolah}` : `Tambah ${ist.unit} Baru`}
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {err && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2.5 rounded-lg">
              {err}
            </div>
          )}

          {modRumah && (
            <FormField label={ist.nama} required>
              <input className={inputCls + ' uppercase'}
                value={form.namaSekolah}
                onChange={e => setNama(e.target.value.toUpperCase())}
                placeholder="cth: MERAH"
                maxLength={40}
                autoFocus
              />
            </FormField>
          )}

          <div className={modRumah ? '' : 'grid grid-cols-2 gap-3'}>
            <FormField label={ist.kod} required
              hint={modRumah
                ? 'Diisi automatik dari nama. Ketua Rumah guna kod ini untuk log masuk.'
                : (isEdit ? 'Tukar kod akan kemaskini rekod sekolah & pengguna.' : undefined)}>
              <input className={inputCls + ' font-mono uppercase'}
                value={form.kodSekolah}
                onChange={e => { setAutoKod(false); set('kodSekolah', e.target.value.toUpperCase().replace(/\s/g, '')) }}
                placeholder={modRumah ? 'MERAH' : 'KMN-SR-001'}
                maxLength={20}
              />
            </FormField>

            {!modRumah && <FormField label="Kategori" required hint={jenisList.length === 0 ? 'Tambah jenis sekolah dalam panel Jenis Sekolah dahulu' : ''}>
              {jenisList.length > 0 ? (
                <select className={inputCls} value={form.kategori} onChange={e => set('kategori', e.target.value)}>
                  <option value="">— Pilih —</option>
                  {jenisList.map(k => <option key={k} value={k}>{k}</option>)}
                </select>
              ) : (
                <input className={inputCls + ' uppercase'} value={form.kategori}
                  onChange={e => set('kategori', e.target.value.toUpperCase())}
                  placeholder="cth: SK" maxLength={10} />
              )}
            </FormField>}
          </div>

          {modRumah && (
            <FormField label="Warna Rumah">
              <div className="flex flex-wrap gap-2">
                {WARNA_RUMAH.map(w => (
                  <button key={w.hex} type="button" onClick={() => set('warna', w.hex)}
                    title={w.nama} aria-label={w.nama}
                    className={`w-8 h-8 rounded-full border border-gray-300 transition-all ${
                      form.warna === w.hex ? 'ring-2 ring-offset-2 ring-gray-800' : ''
                    }`}
                    style={{ background: w.hex }} />
                ))}
              </div>
            </FormField>
          )}

          {!modRumah && <>
          <FormField label="Nama Sekolah" required>
            <input className={inputCls}
              value={form.namaSekolah}
              onChange={e => set('namaSekolah', e.target.value)}
              placeholder="cth: SK Sultan Ismail"
              maxLength={80}
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Negeri" required>
              <select className={inputCls} value={form.negeri} onChange={e => set('negeri', e.target.value)}>
                {NEGERI_LIST.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </FormField>

            <FormField label="Daerah" required>
              <input className={inputCls}
                value={form.daerah}
                onChange={e => set('daerah', e.target.value)}
                placeholder="cth: Kemaman"
                maxLength={40}
              />
            </FormField>
          </div>

          <FormField label="Emel Sekolah">
            <input className={inputCls} type="email"
              value={form.email}
              onChange={e => set('email', e.target.value)}
              placeholder="cth: sk@moe.edu.my"
            />
          </FormField>
          </>}

          {/* ── BIB Settings ── */}
          <div className="border border-gray-200 rounded-lg p-4 space-y-3 bg-gray-50/50">
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Tetapan BIB</p>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Prefix BIB" required hint="cth: SSI, MKT, MCB">
                <input className={inputCls + ' font-mono uppercase bg-white'}
                  value={form.bibPrefix}
                  onChange={e => { setAutoBib(false); set('bibPrefix', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 5)) }}
                  placeholder="SSI"
                  maxLength={5}
                />
              </FormField>

              <FormField label="Nombor Mula" hint="BIB pertama">
                <input className={inputCls + ' font-mono bg-white'} type="number" min={1} max={9999}
                  value={form.bibMula}
                  onChange={e => set('bibMula', e.target.value)}
                />
              </FormField>
            </div>

            <FormField label="Format Nombor BIB">
              <div className="flex gap-2">
                {BIB_FORMAT_OPTIONS.map(opt => (
                  <button key={opt.value} type="button"
                    onClick={() => set('bibFormat', opt.value)}
                    className={`flex-1 py-2 rounded-lg border text-sm font-mono font-bold transition-colors ${
                      Number(form.bibFormat) === opt.value
                        ? 'bg-[#003399] border-[#003399] text-white'
                        : 'bg-white border-gray-200 text-gray-600 hover:border-[#003399]'
                    }`}>
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                Format: &nbsp;<span className="font-mono text-gray-500">{BIB_FORMAT_OPTIONS.find(o => o.value === Number(form.bibFormat))?.example}</span>
              </p>
            </FormField>

            {/* Preview */}
            {form.bibPrefix && (
              <div className="bg-white border border-[#003399]/20 rounded-lg px-3 py-2">
                <p className="text-[10px] text-gray-400 mb-1 uppercase tracking-wide">Pratonton BIB</p>
                <p className="font-mono text-sm font-bold text-[#003399]">
                  {previewBib(form.bibPrefix, form.bibMula, form.bibFormat)}
                </p>
              </div>
            )}
          </div>

          <FormField
            label={isEdit ? 'PIN Login (Tukar PIN)' : 'PIN Login (6 Digit)'}
            required={!isEdit}
            hint={isEdit ? 'Kosongkan jika tidak mahu tukar PIN.' : (modRumah ? 'Ketua Rumah guna PIN ini untuk log masuk.' : 'Pengurus pasukan guna PIN ini untuk log masuk.')}>
            <div className="flex gap-2">
              <div className="flex-1">
                <PasswordInput
                  isPin
                  inputMode="numeric"
                  value={form.pin}
                  onChange={e => set('pin', e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={isEdit ? '(kosong = kekal sama)' : '••••••'}
                  maxLength={6}
                />
              </div>
              <button
                type="button"
                onClick={() => set('pin', String(Math.floor(100000 + Math.random() * 900000)))}
                className="shrink-0 px-3 py-2 text-[10px] font-bold border border-[#003399]/30 text-[#003399] bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
                title="Jana PIN rawak 6 digit">
                <svg className="w-3.5 h-3.5 inline mr-1" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                Jana PIN
              </button>
            </div>
          </FormField>

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors">
              Batal
            </button>
            <button type="submit" disabled={busy}
              className="flex-1 px-4 py-2.5 bg-[#003399] hover:bg-[#002277] disabled:bg-gray-300 text-white text-sm font-semibold rounded-lg transition-colors">
              {busy ? 'Menyimpan…' : (isEdit ? 'Simpan Perubahan' : `Tambah ${ist.unit}`)}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Modal Reset PIN ──────────────────────────────────────────────────────────

function ResetPinModal({ sekolah, onClose, onSaved, schoolId }) {
  const [pin,  setPin]  = useState('')
  const [busy, setBusy] = useState(false)
  const [err,  setErr]  = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    if (!/^\d{6}$/.test(pin)) return setErr('PIN mesti tepat 6 digit angka.')
    setBusy(true)
    setErr('')
    try {
      const ph = await hashPin(pin)
      const batch = writeBatch(db)
      batch.set(refPinPP(schoolId, sekolah.kodSekolah), dataPinPP(ph))
      batch.update(doc(db, 'tenants', schoolId, 'sekolah', sekolah.kodSekolah), {
        ...medanPinSekolah(ph),
        pin:       deleteField(),   // buang plain text jika ada
        updatedAt: serverTimestamp(),
      })
      await batch.commit()
      onSaved()
      onClose()
    } catch (e) {
      setErr(`Gagal reset PIN: ${e.message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-bold text-gray-800">Reset PIN — {sekolah.namaSekolah}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2.5 rounded-lg">{err}</div>}
          <FormField label="PIN Baru (6 Digit)" required>
            <PasswordInput
              isPin
              inputMode="numeric"
              value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              maxLength={6}
            />
          </FormField>
          <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
            Selepas reset, pengurus pasukan perlu guna PIN baru ini untuk log masuk.
            PIN disimpan secara selamat (hashed) — tiada sesiapa boleh lihat PIN asal.
          </p>
          <div className="flex gap-3">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors">
              Batal
            </button>
            <button type="submit" disabled={busy}
              className="flex-1 px-4 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-300 text-white text-sm font-semibold rounded-lg transition-colors">
              {busy ? 'Memproses…' : 'Reset PIN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Confirm Dialog ───────────────────────────────────────────────────────────

function ConfirmDialog({ msg, onYes, onNo, danger }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
        <p className="text-sm text-gray-700">{msg}</p>
        <div className="flex gap-3">
          <button onClick={onNo}
            className="flex-1 px-4 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">
            Batal
          </button>
          <button onClick={onYes}
            className={`flex-1 px-4 py-2.5 text-white text-sm font-semibold rounded-lg transition-colors ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-[#003399] hover:bg-[#002277]'}`}>
            Teruskan
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── BIB Bulk Panel ───────────────────────────────────────────────────────────

function BibBulkPanel({ list, onUpdated, schoolId }) {
  const [open,   setOpen]   = useState(false)
  const [format, setFormat] = useState(3)
  const [mula,   setMula]   = useState(1)
  const [busy,   setBusy]   = useState(false)
  const [done,   setDone]   = useState(false)

  async function handleApply() {
    if (!confirm(`Kemaskini format BIB untuk semua ${list.length} sekolah?`)) return
    setBusy(true)
    try {
      const batch = writeBatch(db)
      list.forEach(s => {
        batch.update(doc(db, 'tenants', schoolId, 'sekolah', s.kodSekolah), {
          bibFormat:  Number(format),
          bibMula:    Number(mula),
          updatedAt:  serverTimestamp(),
        })
      })
      await batch.commit()
      setDone(true)
      onUpdated()
    } catch (err) {
      alert(`Ralat: ${err.message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border border-dashed border-blue-300 rounded-lg bg-blue-50/30">
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 text-left">
        <div className="flex items-center gap-2">
          <span className="text-[10px] bg-blue-200 text-blue-800 font-bold px-2 py-0.5 rounded uppercase tracking-wider">
            Bulk
          </span>
          <span className="text-xs font-semibold text-blue-800">
            Tetapan BIB — Kemaskini Semua Sekolah
          </span>
        </div>
        <svg className={`w-4 h-4 text-blue-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-4">
          <p className="text-[11px] text-blue-700">
            Set format nombor BIB dan nombor mula yang sama untuk <strong>semua {list.length} sekolah</strong> serentak.
            Prefix BIB setiap sekolah kekal tidak berubah.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Format */}
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-2">Format Nombor</p>
              <div className="flex gap-2">
                {BIB_FORMAT_OPTIONS.map(opt => (
                  <button key={opt.value} type="button"
                    onClick={() => { setFormat(opt.value); setDone(false) }}
                    className={`flex-1 py-2 rounded-lg border text-sm font-mono font-bold transition-colors ${
                      format === opt.value
                        ? 'bg-[#003399] border-[#003399] text-white'
                        : 'bg-white border-gray-200 text-gray-600 hover:border-[#003399]'
                    }`}>
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                {BIB_FORMAT_OPTIONS.find(o => o.value === format)?.example}
              </p>
            </div>

            {/* Nombor Mula */}
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-2">Nombor Mula (semua sekolah)</p>
              <input
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono bg-white focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399]"
                type="number" min={1} max={9999}
                value={mula}
                onChange={e => { setMula(e.target.value); setDone(false) }}
              />
            </div>
          </div>

          {/* Preview contoh */}
          {list.slice(0, 3).map(s => (
            <div key={s.kodSekolah} className="flex items-center justify-between text-xs bg-white border border-gray-100 rounded px-3 py-1.5">
              <span className="text-gray-500">{s.namaSekolah}</span>
              <span className="font-mono font-bold text-[#003399]">
                {previewBib(s.bibPrefix, mula, format)}
              </span>
            </div>
          ))}
          {list.length > 3 && (
            <p className="text-[10px] text-gray-400 text-center">+ {list.length - 3} sekolah lagi</p>
          )}

          {done && (
            <p className="text-xs text-green-700 font-semibold bg-green-50 border border-green-200 rounded px-3 py-2">
              ✓ Berjaya dikemaskini untuk semua {list.length} sekolah.
            </p>
          )}

          <button onClick={handleApply} disabled={busy || list.length === 0}
            className="px-4 py-2 bg-[#003399] hover:bg-[#002277] disabled:bg-gray-300 text-white text-xs font-bold rounded-lg transition-colors">
            {busy ? 'Mengemaskini…' : `Kemaskini Semua ${list.length} Sekolah`}
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Panel Urus Jenis Sekolah Dinamik ────────────────────────────────────────

function JenisSekolahPanel({ jenisList, onTambah, onPadam }) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleTambah() {
    const val = input.trim().toUpperCase()
    if (!val) return
    setBusy(true)
    await onTambah(val)
    setInput('')
    setBusy(false)
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
      <p className="text-xs font-bold text-gray-500 uppercase tracking-widest">Jenis Sekolah / Kategori</p>
      <div className="flex flex-wrap gap-2">
        {jenisList.length === 0 && (
          <p className="text-xs text-gray-400 italic">Tiada jenis — tambah di bawah</p>
        )}
        {jenisList.map(j => (
          <span key={j} className="flex items-center gap-1 px-2.5 py-1 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold rounded-lg">
            {j}
            <button onClick={() => onPadam(j)}
              className="text-blue-400 hover:text-red-500 transition-colors ml-0.5"
              title={`Padam ${j}`}>
              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399] uppercase w-32"
          placeholder="cth: SK"
          value={input}
          onChange={e => setInput(e.target.value.toUpperCase())}
          onKeyDown={e => e.key === 'Enter' && handleTambah()}
          maxLength={10}
        />
        <button onClick={handleTambah} disabled={busy || !input.trim()}
          className="px-3 py-1.5 bg-[#003399] text-white text-xs font-bold rounded-lg disabled:opacity-40 hover:bg-[#002277] transition-colors">
          + Tambah
        </button>
      </div>
    </div>
  )
}

// ─── Skrin Pertama: Pilih Jenis Kejohanan (tenant baru, masih kosong) ────────

function PilihJenisKejohanan({ onPilih, busy }) {
  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <p className="text-xs font-bold text-[#003399] tracking-widest uppercase">Mula Setup</p>
        <h1 className="text-2xl font-extrabold text-gray-900 mt-1">Kejohanan apa yang anda anjurkan?</h1>
        <p className="text-sm text-gray-600 mt-1">
          Pilih satu. Sistem akan sediakan skrin yang sesuai. Boleh ditukar kemudian.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-5">
        <div className="bg-white border-2 border-[#003399] rounded-2xl p-6 flex flex-col gap-4 shadow-lg shadow-blue-900/10">
          <div className="flex gap-1.5">
            {WARNA_RUMAH.slice(0, 4).map(w => (
              <span key={w.hex} className="w-6 h-6 rounded-full" style={{ background: w.hex }} />
            ))}
          </div>
          <div>
            <p className="text-lg font-extrabold text-gray-900">Sukan Tahunan Sekolah</p>
            <p className="text-sm text-gray-600 mt-1">
              Rumah sukan dalam <b>satu sekolah</b> bertanding sesama sendiri.
            </p>
          </div>
          <ul className="bg-blue-50 rounded-xl px-4 py-3 text-sm text-blue-900 space-y-1">
            <li><b>Pasukan:</b> rumah sukan (Merah, Biru, Hijau, Kuning…)</li>
            <li><b>Login:</b> setiap rumah dapat kod + PIN untuk Ketua Rumah</li>
          </ul>
          <button onClick={() => onPilih(MOD_RUMAH)} disabled={busy}
            className="mt-auto py-3 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-colors">
            Pilih ini
          </button>
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 flex flex-col gap-4">
          <svg className="w-7 h-7 text-[#003399]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" />
          </svg>
          <div>
            <p className="text-lg font-extrabold text-gray-900">Kejohanan Antara Sekolah</p>
            <p className="text-sm text-gray-600 mt-1">
              MSSD, zon atau daerah. <b>Banyak sekolah</b> hantar atlet.
            </p>
          </div>
          <ul className="bg-gray-50 rounded-xl px-4 py-3 text-sm text-gray-700 space-y-1">
            <li><b>Pasukan:</b> sekolah (tambah satu-satu atau import Excel)</li>
            <li><b>Jenis:</b> SR (Sekolah Rendah), SM (Sekolah Menengah)</li>
          </ul>
          <button onClick={() => onPilih(MOD_SEKOLAH)} disabled={busy}
            className="mt-auto py-3 border-2 border-[#003399] text-[#003399] hover:bg-blue-50 disabled:opacity-50 text-sm font-bold rounded-xl transition-colors">
            Pilih ini
          </button>
        </div>
      </div>

      <button onClick={() => onPilih('kosong')} disabled={busy}
        className="text-sm font-semibold text-[#003399] hover:underline disabled:opacity-50">
        Mula kosong — saya nak setup sendiri (pengguna mahir)
      </button>
    </div>
  )
}

// ─── Cipta Rumah Sukan Pantas (selepas pilih Sukan Tahunan) ──────────────────

function janaPin() { return String(Math.floor(100000 + Math.random() * 900000)) }

function barisRumah(nama, hex) {
  return { nama, warna: hex, bibPrefix: prefixDariNama(nama) }
}

function CiptaRumahPantas({ schoolId, sedia, prefixSedia = [], onSiap }) {
  const [baris, setBaris] = useState(() =>
    WARNA_RUMAH.slice(0, 4)
      .filter(w => !sedia.includes(kodDariNama(w.nama)))
      .map(w => barisRumah(w.nama, w.hex)))
  const [busy, setBusy]   = useState(false)
  const [err,  setErr]    = useState('')
  const [hasil, setHasil] = useState(null)   // [{ nama, kod, bibPrefix, pin }]

  function ubah(i, k, v) {
    setBaris(b => b.map((r, j) => j !== i ? r : (
      k === 'nama' ? { ...r, nama: v, bibPrefix: prefixDariNama(v) } : { ...r, [k]: v }
    )))
  }

  function tambahBaris() {
    const guna = baris.map(r => r.warna)
    const w = WARNA_RUMAH.find(x => !guna.includes(x.hex)) || WARNA_RUMAH[0]
    setBaris(b => [...b, barisRumah('', w.hex)])
  }

  async function cipta() {
    setErr('')
    const sah = baris.filter(r => r.nama.trim())
    if (sah.length === 0) return setErr('Isi sekurang-kurangnya satu nama rumah.')
    const kods = sah.map(r => kodDariNama(r.nama))
    if (kods.some(k => !k)) return setErr('Nama rumah mesti ada huruf atau nombor.')
    const ulang = kods.find((k, i) => kods.indexOf(k) !== i || sedia.includes(k))
    if (ulang) return setErr(`Rumah "${ulang}" berulang atau sudah wujud.`)
    const prefixs = sah.map(r => r.bibPrefix.trim().toUpperCase())
    if (prefixs.some(p => !p)) return setErr('Setiap rumah perlu Prefix BIB.')
    const pUlang = prefixs.find((p, i) => prefixs.indexOf(p) !== i)
    if (pUlang) return setErr(`Prefix BIB "${pUlang}" berulang — setiap rumah perlu prefix berbeza.`)
    const pSedia = prefixs.find(p => prefixSedia.includes(p))
    if (pSedia) return setErr(`Prefix BIB "${pSedia}" sudah digunakan oleh rumah/sekolah sedia ada.`)

    setBusy(true)
    try {
      const out = []
      const batch = writeBatch(db)
      for (let i = 0; i < sah.length; i++) {
        const r = sah[i], kod = kods[i], pin = janaPin(), ph = await hashPin(pin)
        batch.set(doc(db, 'tenants', schoolId, 'sekolah', kod), {
          kodSekolah:  kod,
          namaSekolah: r.nama.trim().toUpperCase(),
          kategori:    JENIS_RUMAH,
          negeri:      '',
          daerah:      '',
          email:       '',
          warna:       r.warna,
          bibPrefix:   prefixs[i],
          bibMula:     1,
          bibFormat:   3,
          ...medanPinSekolah(ph),
          isAktif:     true,
          createdAt:   serverTimestamp(),
        })
        batch.set(refPinPP(schoolId, kod), dataPinPP(ph))
        out.push({ nama: r.nama.trim().toUpperCase(), kod, bibPrefix: prefixs[i], pin, warna: r.warna })
      }
      await batch.commit()
      setHasil(out)
    } catch (e) {
      setErr('Gagal cipta rumah: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  function cetakPin() {
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
    pdf.setFontSize(14)
    pdf.text('Login Ketua Rumah — Gold Podium', 14, 15)
    pdf.setFontSize(9)
    pdf.text('Simpan dokumen ini. PIN tidak boleh dilihat semula — hanya boleh di-reset.', 14, 22)
    autoTable(pdf, {
      head: [['Rumah', 'Kod Rumah (login)', 'PIN', 'Prefix BIB']],
      body: hasil.map(r => [r.nama, r.kod, r.pin, r.bibPrefix]),
      startY: 28,
      styles: { fontSize: 11, cellPadding: 3 },
      headStyles: { fillColor: [0, 51, 153] },
    })
    pdf.save('login_ketua_rumah.pdf')
  }

  if (hasil) return (
    <div className="bg-white border border-green-200 rounded-2xl p-6 space-y-4">
      <div>
        <p className="text-lg font-extrabold text-green-700">✓ {hasil.length} rumah dicipta</p>
        <p className="text-sm text-gray-600 mt-1">
          Berikan <b>Kod Rumah</b> dan <b>PIN</b> kepada setiap Ketua Rumah untuk log masuk dan daftar atlet.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500 border-b">
              <th className="py-2 pr-4">Rumah</th><th className="py-2 pr-4">Kod Rumah</th>
              <th className="py-2 pr-4">PIN</th><th className="py-2">Prefix BIB</th>
            </tr>
          </thead>
          <tbody>
            {hasil.map(r => (
              <tr key={r.kod} className="border-b border-gray-100">
                <td className="py-2.5 pr-4 font-bold">
                  <span className="inline-block w-3 h-3 rounded-full mr-2 align-middle" style={{ background: r.warna }} />
                  {r.nama}
                </td>
                <td className="py-2.5 pr-4 font-mono">{r.kod}</td>
                <td className="py-2.5 pr-4 font-mono font-bold text-[#003399]">{r.pin}</td>
                <td className="py-2.5 font-mono">{r.bibPrefix}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        PIN dipapar <b>sekali sahaja</b>. Muat turun PDF sekarang. Kalau terlupa, guna butang Reset PIN.
      </p>
      <div className="flex flex-wrap gap-2">
        <button onClick={cetakPin}
          className="px-4 py-2.5 border-2 border-[#003399] text-[#003399] text-sm font-bold rounded-xl hover:bg-blue-50">
          Muat Turun PDF PIN
        </button>
        <button onClick={onSiap}
          className="px-4 py-2.5 bg-[#003399] hover:bg-[#002277] text-white text-sm font-bold rounded-xl">
          Selesai — saya sudah simpan PIN
        </button>
      </div>
    </div>
  )

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
      <div>
        <p className="text-lg font-extrabold text-gray-900">Rumah sukan anda</p>
        <p className="text-sm text-gray-600 mt-1">
          Ubah nama atau warna ikut sekolah anda. Kod login dan PIN dijana automatik.
        </p>
      </div>
      {err && <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2.5 rounded-lg">{err}</div>}
      <div className="space-y-2">
        <div className="hidden sm:grid grid-cols-[1fr_auto_7rem_2.5rem] gap-3 text-xs font-semibold text-gray-500 px-1">
          <span>Nama Rumah</span><span>Warna</span><span>Prefix BIB</span><span />
        </div>
        {baris.map((r, i) => (
          <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_auto_7rem_2.5rem] gap-3 items-center bg-gray-50 rounded-xl p-2">
            <input className={inputCls + ' uppercase bg-white'} value={r.nama} aria-label="Nama rumah"
              onChange={e => ubah(i, 'nama', e.target.value.toUpperCase())} placeholder="cth: MERAH" maxLength={40} />
            <div className="flex gap-1.5">
              {WARNA_RUMAH.map(w => (
                <button key={w.hex} type="button" onClick={() => ubah(i, 'warna', w.hex)}
                  title={w.nama} aria-label={w.nama}
                  className={`w-6 h-6 rounded-full border border-gray-300 ${r.warna === w.hex ? 'ring-2 ring-offset-1 ring-gray-800' : ''}`}
                  style={{ background: w.hex }} />
              ))}
            </div>
            <input className={inputCls + ' font-mono uppercase bg-white'} value={r.bibPrefix} aria-label="Prefix BIB"
              onChange={e => ubah(i, 'bibPrefix', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 5))} />
            <button type="button" onClick={() => setBaris(b => b.filter((_, j) => j !== i))}
              aria-label="Buang baris" className="w-10 h-10 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50">✕</button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 justify-between">
        <button type="button" onClick={tambahBaris}
          className="px-4 py-2.5 border border-dashed border-gray-300 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50">
          + Tambah satu rumah lagi
        </button>
        <button onClick={cipta} disabled={busy}
          className="px-5 py-2.5 bg-[#003399] hover:bg-[#002277] disabled:opacity-50 text-white text-sm font-bold rounded-xl">
          {busy ? 'Mencipta…' : `Cipta ${baris.filter(r => r.nama.trim()).length} Rumah`}
        </button>
      </div>
    </div>
  )
}

// ─── SekolahSetup (Main) ──────────────────────────────────────────────────────

export default function SekolahSetup() {
  const { userRole, userData } = useAuth()
  const isSuperAdmin = userRole === 'superadmin'
  const viewSchoolId = isSuperAdmin
    ? (() => { try { return JSON.parse(sessionStorage.getItem('gp_view_school') || '{}').schoolId || '' } catch { return '' } })()
    : null
  const schoolId = viewSchoolId || userData?.schoolId || ''

  const [list,    setList]    = useState([])
  const [loading, setLoading] = useState(true)
  const [search,  setSearch]  = useState('')
  const [katFil,  setKatFil]  = useState('SEMUA')
  const [bibResult, setBibResult] = useState(null)  // { kodSekolah, namaAtlet, noBib } | 'tiada' | null
  const [bibSearching, setBibSearching] = useState(false)
  const [jenisList, setJenisList] = useState(['SR', 'SM', 'PPKI'])
  // Mod tenant: null = belum pilih (tenant baru), 'rumah' | 'sekolah'
  const [mod, setMod]               = useState(MOD_SEKOLAH)
  const [jenisDocAda, setJenisDocAda] = useState(false)
  const [jenisLoaded, setJenisLoaded] = useState(false)
  const [pilihBusy, setPilihBusy]   = useState(false)
  const [ciptaRumah, setCiptaRumah] = useState(false)
  const modRumah = mod === MOD_RUMAH
  const ist      = istilah(mod)

  // Modals
  const [modal,      setModal]      = useState(null)  // 'tambah' | 'edit' | 'resetPin' | 'toggleAktif' | 'padam'
  const [selected,   setSelected]   = useState(null)
  const [deleting,   setDeleting]   = useState(false)
  const [showImport, setShowImport] = useState(false)

  // ── Fetch ──
  async function fetchList() {
    if (!schoolId) return
    setLoading(true)
    try {
      const snap = await getDocsPelayan(query(collection(db, 'tenants', schoolId, 'sekolah'), orderBy('kodSekolah')))
      setList(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    } catch { setList([]) }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchList() }, [schoolId])

  // Load jenis sekolah dinamik dari tetapan/jenisSekolah
  async function fetchJenisList() {
    if (!schoolId) return
    try {
      const snap = await getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah'))
      // Doc WUJUD (walau list:[]) = tenant baru urus jenis sendiri. Doc TIADA = fallback.
      if (snap.exists()) {
        setJenisList(snap.data().list || [])
        setJenisDocAda(true)
        setMod(snap.data().mod || null)
      } else {
        setJenisList(['SR', 'SM', 'PPKI'])
        setJenisDocAda(false)
        setMod(MOD_SEKOLAH)
      }
    } catch { setJenisList(['SR', 'SM', 'PPKI']) }
    finally { setJenisLoaded(true) }
  }

  // Undo pilihan jenis kejohanan — hanya bila belum ada sekolah/rumah (tiada data terjejas).
  // Kosongkan list + buang mod → skrin pilihan muncul semula.
  async function tukarJenisKejohanan() {
    if (list.length > 0) return
    if (!window.confirm('Tukar jenis kejohanan? Anda akan dibawa ke skrin pilihan semula.')) return
    try {
      await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah'),
        { list: [], mod: deleteField() }, { merge: true })
      setJenisList([])
      setMod(null)
      setCiptaRumah(false)
      setCacheMod(schoolId, MOD_SEKOLAH)
    } catch (e) {
      alert('Gagal: ' + e.message)
    }
  }

  // Skrin pertama tenant baru: pilih Sukan Tahunan (rumah) / Antara Sekolah / kosong.
  // Tulis medan `mod` + jenis permulaan dalam tetapan/jenisSekolah (merge).
  async function pilihJenisKejohanan(pilihan) {
    setPilihBusy(true)
    try {
      const ref = doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah')
      if (pilihan === MOD_RUMAH) {
        await setDoc(ref, { list: [JENIS_RUMAH], mod: MOD_RUMAH }, { merge: true })
        setJenisList([JENIS_RUMAH])
        setCiptaRumah(true)
      } else if (pilihan === MOD_SEKOLAH) {
        await setDoc(ref, { list: ['SR', 'SM'], mod: MOD_SEKOLAH }, { merge: true })
        setJenisList(['SR', 'SM'])
      } else {
        await setDoc(ref, { mod: MOD_SEKOLAH }, { merge: true })
      }
      const m = pilihan === MOD_RUMAH ? MOD_RUMAH : MOD_SEKOLAH
      setMod(m)
      setCacheMod(schoolId, m)
    } catch (e) {
      alert('Gagal simpan pilihan: ' + e.message)
    } finally {
      setPilihBusy(false)
    }
  }

  useEffect(() => { fetchJenisList() }, [schoolId])

  async function tambahJenis(nama) {
    const baru = nama.trim().toUpperCase()
    if (!baru || jenisList.includes(baru)) return
    const next = [...jenisList, baru]
    await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah'), { list: next }, { merge: true })
    setJenisList(next)
  }

  async function padamJenis(nama) {
    // Safety net: sekurang-kurangnya 1 jenis mesti kekal — kategori perlu jenis untuk
    // dikumpulkan; senarai kosong buat modal kategori tersekat "cipta jenis dahulu".
    if (jenisList.length <= 1) {
      alert('Sekurang-kurangnya 1 jenis institusi mesti kekal.')
      return
    }
    const next = jenisList.filter(j => j !== nama)
    await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah'), { list: next }, { merge: true })
    setJenisList(next)
  }

  // ── Bypass Deadline (global) ──
  async function doToggleBypass(s) {
    try {
      await updateDoc(doc(db, 'tenants', schoolId, 'sekolah', s.kodSekolah), {
        bypassDeadline: !s.bypassDeadline,
        updatedAt: serverTimestamp(),
      })
      fetchList()
    } catch (e) { alert('Ralat: ' + e.message) }
  }

  // ── Bypass Pengesahan ──
  async function doToggleBypassPengesahan(s) {
    try {
      await updateDoc(doc(db, 'tenants', schoolId, 'sekolah', s.kodSekolah), {
        bypassPengesahan: !s.bypassPengesahan,
        updatedAt: serverTimestamp(),
      })
      fetchList()
    } catch (e) { alert('Ralat: ' + e.message) }
  }

  // ── Toggle Aktif ──
  async function doToggleAktif() {
    if (!selected) return
    try {
      await updateDoc(doc(db, 'tenants', schoolId, 'sekolah', selected.kodSekolah), {
        isAktif: !selected.isAktif, updatedAt: serverTimestamp(),
      })
      setModal(null)
      fetchList()
    } catch (e) { alert('Ralat: ' + e.message) }
  }

  // ── Padam Sekolah ──
  async function doPadam() {
    if (!selected) return
    setDeleting(true)
    try {
      const batch = writeBatch(db)
      batch.delete(doc(db, 'tenants', schoolId, 'sekolah', selected.kodSekolah))
      batch.delete(refPinPP(schoolId, selected.kodSekolah))
      await batch.commit()
      setModal(null)
      setSelected(null)
      fetchList()
    } catch (e) {
      alert('Gagal padam: ' + e.message)
    } finally {
      setDeleting(false)
    }
  }

  // ── Padam Semua Sekolah ──
  async function doPadamSemua() {
    setDeleting(true)
    try {
      const snap = await getDocsPelayan(collection(db, 'tenants', schoolId, 'sekolah'))
      if (snap.empty) { setModal(null); return }
      // Firestore batch max 500 ops
      const chunks = []
      let batch = writeBatch(db)
      let count = 0
      snap.docs.forEach(d => {
        batch.delete(d.ref)
        batch.delete(refPinPP(schoolId, d.id))
        count += 2
        if (count >= 498) {
          chunks.push(batch)
          batch = writeBatch(db)
          count = 0
        }
      })
      if (count > 0) chunks.push(batch)
      await Promise.all(chunks.map(b => b.commit()))
      setModal(null)
      fetchList()
    } catch (e) {
      alert('Gagal padam semua: ' + e.message)
    } finally {
      setDeleting(false)
    }
  }

  // ── Export PDF ──
  function exportPDF() {
    const pdf  = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const rows = filtered.map((s, i) => [
      i + 1, s.kodSekolah, s.namaSekolah, s.email || '—', s.kategori, s.daerah,
      s.bibPrefix, s.pin, s.isAktif ? 'Aktif' : 'Nyahaktif',
    ])

    pdf.setFontSize(14)
    pdf.text('Senarai Sekolah — Gold Podium', 14, 15)
    pdf.setFontSize(8)
    pdf.text(`Dicetak: ${new Date().toLocaleString('ms-MY')}`, 14, 22)

    autoTable(pdf, {
      head: [['#', 'Kod', 'Nama Sekolah', 'E-mel', 'Kat', 'Daerah', 'Bib', 'PIN', 'Status']],
      body: rows,
      startY: 27,
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [0, 51, 153] },
      alternateRowStyles: { fillColor: [245, 247, 255] },
    })

    pdf.save('sekolah_koam.pdf')
  }

  // ── Cari no bib — trigger bila input nampak seperti bib (huruf+nombor) ──
  async function handleSearch(val) {
    setSearch(val)
    setBibResult(null)
    const trimmed = val.trim().toUpperCase()
    // Anggap bib jika: ada huruf DAN nombor, panjang 3-8 aksara, tiada ruang
    const isBibLike = /^[A-Z]+\d+$/.test(trimmed) && trimmed.length >= 2 && trimmed.length <= 8
    if (!isBibLike) return
    setBibSearching(true)
    try {
      const snap = await getDocsPelayan(query(
        collection(db, 'tenants', schoolId, 'atlet'),
        where('noBib', '==', trimmed),
        limit(1)
      ))
      if (!snap.empty) {
        const data = snap.docs[0].data()
        setBibResult({ kodSekolah: data.kodSekolah, namaAtlet: data.nama || '—', noBib: trimmed })
      } else {
        setBibResult('tiada')
      }
    } catch { setBibResult('tiada') }
    finally { setBibSearching(false) }
  }

  // ── Filter ──
  const filtered = list.filter(s => {
    const matchKat  = katFil === 'SEMUA' || s.kategori === katFil
    // Kalau ada hasil carian bib — hanya tunjuk sekolah berkenaan
    if (bibResult && bibResult !== 'tiada') {
      return matchKat && s.kodSekolah === bibResult.kodSekolah
    }
    const q         = search.toLowerCase()
    const matchSrch = !q || s.namaSekolah?.toLowerCase().includes(q)
      || s.kodSekolah?.toLowerCase().includes(q)
      || s.daerah?.toLowerCase().includes(q)
    return matchKat && matchSrch
  })

  if (!schoolId) return (
    <div className="p-6 max-w-xl mx-auto mt-16 text-center">
      <p className="text-4xl mb-4">🏫</p>
      <p className="text-sm font-bold text-gray-700 mb-2">Tiada sekolah dipilih</p>
      <p className="text-xs text-gray-400 mb-6">Sila pilih sekolah dari Panel Superadmin terlebih dahulu.</p>
      <a href="/superadmin" className="inline-block px-5 py-2.5 bg-[#003399] text-white text-sm font-bold rounded-xl hover:bg-[#002277] transition-colors">
        Pergi ke Panel Superadmin
      </a>
    </div>
  )

  // Tenant baru (doc jenis wujud, belum pilih mod, tiada jenis & tiada sekolah) →
  // skrin pilih jenis kejohanan. Tenant lama / sudah ada data TIDAK nampak skrin ini.
  const perluPilih = jenisLoaded && !loading && jenisDocAda && !mod
    && jenisList.length === 0 && list.length === 0
  if (perluPilih) return <PilihJenisKejohanan onPilih={pilihJenisKejohanan} busy={pilihBusy} />

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-gray-800">{modRumah ? 'Rumah Sukan' : 'Setup Sekolah'}</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            {list.length} {ist.unit.toLowerCase()} berdaftar ·{' '}
            {list.filter(s => s.isAktif).length} aktif
          </p>
          {jenisDocAda && !loading && list.length === 0 && (
            <button onClick={tukarJenisKejohanan}
              className="mt-1.5 text-xs font-semibold text-[#003399] hover:underline">
              ↺ Tukar jenis kejohanan
            </button>
          )}
        </div>
        <button onClick={() => setModal('tambah')}
          className="flex items-center gap-1.5 px-4 py-2 bg-[#003399] hover:bg-[#002277] text-white text-sm font-semibold rounded-lg transition-colors">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Tambah {ist.unit}
        </button>
      </div>

      {/* Mod rumah: cipta rumah pantas (selepas pilih Sukan Tahunan, atau bila tiada rumah) */}
      {modRumah && (ciptaRumah || (!loading && list.length === 0)) && (
        <CiptaRumahPantas
          schoolId={schoolId}
          sedia={list.map(s => s.kodSekolah)}
          prefixSedia={list.map(s => (s.bibPrefix || '').toUpperCase()).filter(Boolean)}
          onSiap={() => { setCiptaRumah(false); fetchList() }}
        />
      )}

      {/* Senarai Kelas Standard — PP pilih kelas dari dropdown (mod rumah sahaja) */}
      {modRumah && list.length > 0 && <SenaraiKelasPanel schoolId={schoolId} />}

      {/* B4: prefix BIB bertindih (data lama — dulu dibenarkan beza kategori) → BIB kembar */}
      {prefixBertindih(list).length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3">
          <p className="text-xs font-bold text-amber-800">⚠ Prefix BIB bertindih — Nombor Badan boleh berulang antara {ist.unit.toLowerCase()}</p>
          <ul className="mt-1 text-[11px] text-amber-700 space-y-0.5">
            {prefixBertindih(list).map(t => (
              <li key={t.prefix}><span className="font-mono font-bold">{t.prefix}</span>: {t.sekolah.map(s => `${s.namaSekolah || s.kodSekolah} (${s.kodSekolah || s.id})`).join(' · ')}</li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-amber-700">Edit salah satu dan beri prefix berbeza sebelum murid didaftar.</p>
        </div>
      )}

      {/* Panel Jenis Sekolah Dinamik — mod rumah guna satu jenis automatik, disorok */}
      {!modRumah && <JenisSekolahPanel jenisList={jenisList} onTambah={tambahJenis} onPadam={padamJenis} />}

      {/* Toolbar */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="flex flex-col gap-1">
          <div className="relative">
            <input
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399] w-64 pr-8"
              placeholder="Cari nama / kod / daerah / no bib…"
              value={search}
              onChange={e => handleSearch(e.target.value)}
            />
            {bibSearching && (
              <svg className="absolute right-2.5 top-2.5 w-4 h-4 animate-spin text-gray-400" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
              </svg>
            )}
            {search && !bibSearching && (
              <button onClick={() => { setSearch(''); setBibResult(null) }}
                className="absolute right-2 top-2 text-gray-400 hover:text-gray-600">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
                </svg>
              </button>
            )}
          </div>
          {bibResult && bibResult !== 'tiada' && (
            <p className="text-[10px] text-green-700 bg-green-50 border border-green-200 rounded px-2 py-1 font-medium">
              🎽 <span className="font-bold">{bibResult.noBib}</span> — {bibResult.namaAtlet}
            </p>
          )}
          {bibResult === 'tiada' && (
            <p className="text-[10px] text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1">
              No bib <span className="font-bold">{search.trim().toUpperCase()}</span> tidak dijumpai.
            </p>
          )}
        </div>
        {!modRumah && <div className="flex flex-wrap gap-1">
          {['SEMUA', ...jenisList].map(k => (
            <button key={k} onClick={() => setKatFil(k)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                katFil === k
                  ? 'bg-[#003399] text-white border-[#003399]'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
              }`}>{k}</button>
          ))}
        </div>}

        <div className="flex gap-2 ml-auto">
          {/* Export PDF */}
          <button onClick={exportPDF}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-600 hover:bg-gray-50 transition-colors">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            PDF
          </button>

          {/* Download Template */}
          <button onClick={downloadTemplateSekolah}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 hover:border-gray-400 bg-white text-gray-600 hover:text-gray-800 text-xs font-semibold rounded-lg transition-colors"
            title="Muat turun template Excel">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Template
          </button>

          {/* Import */}
          <button onClick={() => setShowImport(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-green-300 hover:border-green-400 bg-green-50 hover:bg-green-100 text-green-700 text-xs font-semibold rounded-lg transition-colors"
            title="Import sekolah dari Excel/CSV">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            Import
          </button>

          {/* Padam Semua */}
          {list.length > 0 && (
            <button onClick={() => setModal('padamSemua')}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-red-300 hover:border-red-400 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg transition-colors"
              title="Padam semua sekolah">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              Padam Semua
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-sm text-gray-400">Memuatkan…</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-gray-400">
            {list.length === 0 ? `Tiada ${ist.unit.toLowerCase()} berdaftar.` : 'Tiada hasil carian.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#003399] text-white">
                  <th className="px-4 py-3 text-left text-xs font-semibold">#</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold">Kod</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold">{ist.nama}</th>
                  {!modRumah && <>
                  <th className="px-4 py-3 text-left text-xs font-semibold">E-mel</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold">Kat</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold">Daerah</th>
                  </>}
                  <th className="px-4 py-3 text-left text-xs font-semibold">Bib</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold">PIN</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold">Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s, i) => (
                  <tr key={s.kodSekolah}
                    className={`border-t border-gray-100 ${i % 2 === 1 ? 'bg-blue-50/30' : ''}`}>
                    <td className="px-4 py-3 text-xs text-gray-400">{i + 1}</td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-gray-700">{s.kodSekolah}</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-sm font-medium text-gray-800">
                        {modRumah && s.warna && (
                          <span className="inline-block w-3 h-3 rounded-full mr-2 align-middle border border-gray-300" style={{ background: s.warna }} />
                        )}
                        {s.namaSekolah}
                      </p>
                    </td>
                    {!modRumah && <>
                    <td className="px-4 py-3 text-xs text-gray-500">
                      {s.email || <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-3"><KategBadge k={s.kategori} /></td>
                    <td className="px-4 py-3 text-xs text-gray-600">{s.daerah}</td>
                    </>}
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs font-bold text-gray-700">{s.bibPrefix}</span>
                      <span className="text-[10px] text-gray-400 ml-1">+{s.bibMula}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-gray-500">{s.pin}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge aktif={s.isAktif} />
                        {s.bypassDeadline && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">BUKA DAFTAR</span>
                        )}
                        {s.bypassPengesahan && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">BYPASS SAHKAN</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5 justify-end">
                        <>
                            <button onClick={() => { setSelected(s); setModal('edit') }}
                              className="px-2.5 py-1.5 text-[10px] font-semibold border border-gray-200 rounded text-gray-600 hover:bg-gray-50 transition-colors">
                              Edit
                            </button>
                            <button onClick={() => { setSelected(s); setModal('resetPin') }}
                              className="px-2.5 py-1.5 text-[10px] font-semibold border border-orange-200 rounded text-orange-600 hover:bg-orange-50 transition-colors">
                              Reset PIN
                            </button>
                            <button onClick={() => doToggleBypass(s)}
                              className={`px-2.5 py-1.5 text-[10px] font-semibold border rounded transition-colors ${
                                s.bypassDeadline
                                  ? 'border-amber-400 text-amber-700 bg-amber-50 hover:bg-amber-100'
                                  : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                              }`}
                              title={s.bypassDeadline ? 'Buka Daftar aktif — PP boleh add/edit/buang atlet walau tarikh tamat / heat dijana. Klik untuk kunci semula.' : 'Buka semula pendaftaran (abai tarikh tamat + heat sudah dijana)'}>
                              {s.bypassDeadline ? '✓ Buka Daftar' : 'Buka Daftar'}
                            </button>
                            <button onClick={() => doToggleBypassPengesahan(s)}
                              className={`px-2.5 py-1.5 text-[10px] font-semibold border rounded transition-colors ${
                                s.bypassPengesahan
                                  ? 'border-orange-400 text-orange-700 bg-orange-50 hover:bg-orange-100'
                                  : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                              }`}
                              title={s.bypassPengesahan ? 'Bypass pengesahan aktif — klik untuk kunci semula' : 'Buka semula (pengesahan disahkan)'}>
                              {s.bypassPengesahan ? '✓ Bypass Sahkan' : 'Bypass Sahkan'}
                            </button>
                            <button onClick={() => { setSelected(s); setModal('toggleAktif') }}
                              className={`px-2.5 py-1.5 text-[10px] font-semibold border rounded transition-colors ${
                                s.isAktif
                                  ? 'border-red-200 text-red-600 hover:bg-red-50'
                                  : 'border-green-200 text-green-600 hover:bg-green-50'
                              }`}>
                              {s.isAktif ? 'Nyahaktif' : 'Aktifkan'}
                            </button>
                            <button onClick={() => { setSelected(s); setModal('padam') }}
                              className="px-2.5 py-1.5 text-[10px] font-semibold border border-red-300 rounded text-red-700 bg-red-50 hover:bg-red-100 transition-colors">
                              Padam
                            </button>
                          </>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── BIB Bulk Update ── */}
      {isSuperAdmin && <BibBulkPanel list={list} onUpdated={fetchList} schoolId={schoolId} />}

      {/* Import Modal */}
      {showImport && (
        <ImportSekolahModal
          onClose={() => setShowImport(false)}
          onDone={() => { setShowImport(false); fetchList() }}
          schoolId={schoolId}
        />
      )}

      {/* Modals */}
      {modal === 'tambah' && (
        <SekolahModal onClose={() => setModal(null)} onSaved={fetchList} jenisList={jenisList} schoolId={schoolId} modRumah={modRumah} />
      )}
      {modal === 'edit' && selected && (
        <SekolahModal initial={selected} onClose={() => { setModal(null); setSelected(null) }} onSaved={fetchList} jenisList={jenisList} schoolId={schoolId} modRumah={modRumah} />
      )}
      {modal === 'resetPin' && selected && (
        <ResetPinModal sekolah={selected} onClose={() => { setModal(null); setSelected(null) }} onSaved={fetchList} schoolId={schoolId} />
      )}
      {modal === 'toggleAktif' && selected && (
        <ConfirmDialog
          msg={selected.isAktif
            ? `Nyahaktifkan ${selected.namaSekolah}? ${modRumah ? 'Ketua rumah' : 'Pengurus pasukan'} tidak boleh log masuk.`
            : `Aktifkan semula ${selected.namaSekolah}?`}
          danger={selected.isAktif}
          onYes={doToggleAktif}
          onNo={() => { setModal(null); setSelected(null) }}
        />
      )}
      {modal === 'padamSemua' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto">
              <svg className="w-6 h-6 text-red-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <div className="text-center">
              <h3 className="text-sm font-bold text-gray-800 mb-1">Padam Semua {ist.unit}?</h3>
              <p className="text-xs font-bold text-red-600">{list.length} {ist.unit.toLowerCase()} akan dipadam secara kekal.</p>
              <p className="text-[10px] text-red-600 mt-2 bg-red-50 border border-red-200 rounded px-2 py-1">
                Tindakan ini tidak boleh dibatalkan. Data atlet tidak turut dipadam.
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setModal(null)}
                className="flex-1 py-2.5 border border-gray-200 text-gray-600 text-xs font-semibold rounded-lg hover:bg-gray-50">
                Batal
              </button>
              <button onClick={doPadamSemua} disabled={deleting}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors">
                {deleting ? 'Memadam…' : `Padam ${list.length} ${ist.unit}`}
              </button>
            </div>
          </div>
        </div>
      )}
      {modal === 'padam' && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto">
              <svg className="w-6 h-6 text-red-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <div className="text-center">
              <h3 className="text-sm font-bold text-gray-800 mb-1">Padam {ist.unit}?</h3>
              <p className="text-xs text-gray-500">Rekod {ist.unit.toLowerCase()} ini akan dipadam secara kekal.</p>
              <p className="text-xs font-bold text-gray-800 mt-2">{selected.namaSekolah}</p>
              <p className="text-[10px] font-mono text-gray-400">{selected.kodSekolah}</p>
              <p className="text-[10px] text-red-600 mt-2 bg-red-50 border border-red-200 rounded px-2 py-1">
                Nota: Data atlet yang berkaitan tidak turut dipadam.
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setModal(null); setSelected(null) }}
                className="flex-1 py-2.5 border border-gray-200 text-gray-600 text-xs font-semibold rounded-lg hover:bg-gray-50">
                Batal
              </button>
              <button onClick={doPadam} disabled={deleting}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors">
                {deleting ? 'Memadam…' : 'Ya, Padam'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
