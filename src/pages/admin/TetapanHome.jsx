/**
 * TetapanHome — /dashboard/tetapan
 * Konfigurasi halaman awam (/): logo, nama, warna, pengumuman
 * Logo disimpan ke Firebase Storage → URL disimpan di Firestore tetapan/home
 */

import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '../../firebase/config'
import { useAuth } from '../../context/AuthContext'
import { bacaPakaiNoKP, simpanPakaiNoKP } from '../../utils/tetapanMurid'

// ─── Defaults ─────────────────────────────────────────────────────────────────

export const TETAPAN_DEFAULTS = {
  // Header
  namaAgensi:           'Kementerian Pendidikan Malaysia',
  namaSistem:           'Gold Podium',
  logoKiriBase64:       '',
  logoKananBase64:      '',
  logoKiriTeks:         'KPM',
  logoKananTeks:        'MSN',
  // Hero
  namaOrganisasi:       'Majlis Sukan Sekolah Daerah Kemaman',
  tajukUtama:           'Kejohanan Olahraga',
  tajukKecil:           'Antara Murid',
  warnaTema:            '#003399',
  warnaHero:            '#001a66',
  // Logos kejohanan & penganjur (base64)
  logoKejohananBase64:  '',
  logoPenganjurBase64:  '',
  namaPenganjur:        '',
  // Banner kejohanan (base64) — jika ada, ganti teks hero landing
  bannerKejohananBase64: '',
  // Pengumuman
  pengumuman:           '',
  isPengumumanAktif:    false,
  // Medal Tally
  bilanganKedudukan:    5,   // berapa kedudukan DIREKOD dalam sistem (ke-1 hingga ke-n)
  showMedalHome:        true, // tunjuk bahagian kedudukan pingat di laman awam
  medalHomeKedudukan:   3,   // berapa kedudukan DIPAPAR di Home (3/4/5)
  medalHomeGroupJenis:  'pisah', // 'pisah' = SR/SM/PPKI berasingan | 'gabung' = satu jadual
  // Tab halaman awam
  showJadual:           true,
  showKeputusan:        true,
  showRekod:            true,
  // Pautan Kumpulan
  linkWasap:            '',
  tajukWasap:           '',
  arahanWasap:          '',
  linkTelegram:         '',
  tajukTelegram:        '',
  arahanTelegram:       '',
  // Dokumen Muat Turun (selepas login)
  dokumenMuatTurun:     [], // [{ nama, url }]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm ' +
  'focus:outline-none focus:ring-2 focus:ring-[#003399]/25 focus:border-[#003399] ' +
  'bg-gray-50 transition-colors'

function SectionTitle({ title, desc }) {
  return (
    <div className="border-b border-gray-100 pb-2 mb-5">
      <p className="text-xs font-bold text-gray-700 uppercase tracking-wider">{title}</p>
      {desc && <p className="text-[11px] text-gray-400 mt-0.5">{desc}</p>}
    </div>
  )
}

function Field({ label, hint, children }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
        {label}
      </label>
      {children}
      {hint && <p className="text-[10px] text-gray-400 mt-1">{hint}</p>}
    </div>
  )
}

// ─── Mampat imej ke base64 kecil ──────────────────────────────────────────────
// Logo disimpan dalam doc tetapan/home yang dimuat SETIAP pelawat landing page —
// saiz kecil = load pantas + jimat kos bacaan. SVG dikekalkan (memang kecil).

async function mampatkanImej(file, maxDim = 512) {
  if (file.type === 'image/svg+xml') {
    return new Promise((res, rej) => {
      const r = new FileReader()
      r.onload = e => res(e.target.result)
      r.onerror = rej
      r.readAsDataURL(file)
    })
  }
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = rej
      i.src = url
    })
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
    const w = Math.max(1, Math.round(img.width * scale))
    const h = Math.max(1, Math.round(img.height * scale))
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    c.getContext('2d').drawImage(img, 0, 0, w, h)
    // PNG kekalkan latar lutsinar; pilih format terkecil
    const png  = c.toDataURL('image/png')
    const webp = c.toDataURL('image/webp', 0.9)
    return (webp.startsWith('data:image/webp') && webp.length < png.length) ? webp : png
  } finally { URL.revokeObjectURL(url) }
}

// ─── Logo Uploader (base64) ───────────────────────────────────────────────────

function LogoUploader({ label, desc, value, onChange, maxKB = 500, maxDim = 512, previewCls = 'max-h-20 max-w-[150px]', buangLabel = 'Buang logo' }) {
  const ref = useRef()

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 8 * 1024 * 1024) {
      alert('Saiz fail melebihi 8MB. Sila pilih imej lebih kecil.')
      return
    }
    try {
      const dataUrl = await mampatkanImej(file, maxDim)
      if (dataUrl.length > maxKB * 1024 * 1.4) {
        alert(`Imej masih terlalu besar selepas dimampatkan. Gunakan imej lebih ringkas (bawah ${maxKB}KB).`)
        return
      }
      onChange(dataUrl)
    } catch {
      alert('Gagal memproses imej. Cuba fail lain.')
    }
    e.target.value = ''
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-bold text-gray-700">{label}</p>
        {desc && <p className="text-[11px] text-gray-400 mt-0.5">{desc}</p>}
      </div>

      <div
        onClick={() => ref.current?.click()}
        className={`cursor-pointer border-2 border-dashed rounded-xl transition-all p-5 flex flex-col items-center gap-3 text-center
          ${value ? 'border-[#003399]/40 bg-blue-50/20 hover:bg-blue-50/40'
                  : 'border-gray-300 bg-gray-50 hover:border-[#003399] hover:bg-blue-50/20'}`}
      >
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/jpg,image/svg+xml,image/webp"
          className="hidden" onChange={handleFile} />

        {value ? (
          <>
            <img src={value} alt="logo" className={`${previewCls} object-contain rounded`} />
            <p className="text-[11px] text-[#003399] font-semibold">✓ Imej dimuatkan · Klik untuk tukar</p>
          </>
        ) : (
          <>
            <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center">
              <svg className="w-6 h-6 text-gray-400" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
              </svg>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-600">Klik untuk muat naik</p>
              <p className="text-[10px] text-gray-400 mt-0.5">PNG · JPG · SVG · WebP · Auto-dimampatkan</p>
            </div>
          </>
        )}
      </div>

      {value && (
        <button type="button" onClick={() => onChange('')}
          className="text-[11px] text-red-400 hover:text-red-600 font-medium transition-colors">
          × {buangLabel}
        </button>
      )}
    </div>
  )
}

// ─── Header Logo Uploader (base64 kecil) ─────────────────────────────────────

function HeaderLogoUploader({ label, value, teks, onChangeLogo, onChangeTeks }) {
  const ref = useRef()

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 4 * 1024 * 1024) {
      alert('Saiz fail melebihi 4MB. Sila pilih imej lebih kecil.')
      return
    }
    try {
      // Icon header kecil sahaja — mampat ke 256px
      const dataUrl = await mampatkanImej(file, 256)
      if (dataUrl.length > 200 * 1024) {
        alert('Imej masih terlalu besar selepas dimampatkan. Gunakan imej lebih ringkas.')
        return
      }
      onChangeLogo(dataUrl)
    } catch {
      alert('Gagal memproses imej. Cuba fail lain.')
    }
    e.target.value = ''
  }

  return (
    <div className="space-y-3">
      <div
        onClick={() => ref.current?.click()}
        className="cursor-pointer border-2 border-dashed border-gray-200 hover:border-[#003399] rounded-xl p-3 flex items-center gap-3 transition-all hover:bg-blue-50/20"
      >
        <input ref={ref} type="file" accept="image/*" className="hidden" onChange={handleFile} />
        <div className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
          {value
            ? <img src={value} alt="logo" className="w-full h-full object-contain" />
            : <span className="text-xs font-black text-gray-300">{teks || '?'}</span>}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-gray-600">{label}</p>
          <p className="text-[10px] text-gray-400">{value ? 'Klik untuk tukar' : 'Klik untuk muat naik'} · Maks 300KB</p>
        </div>
        {value && (
          <button type="button" onClick={e => { e.stopPropagation(); onChangeLogo('') }}
            className="text-[10px] text-red-400 hover:text-red-600 px-2 py-1 rounded hover:bg-red-50">
            × Buang
          </button>
        )}
      </div>
      <div>
        <label className="block text-[10px] text-gray-500 font-semibold mb-1 uppercase tracking-wide">
          Teks gantian jika tiada logo
        </label>
        <input className={inputCls} value={teks} onChange={e => onChangeTeks(e.target.value)}
          placeholder="cth: KPM" maxLength={5} />
      </div>
    </div>
  )
}

// ─── Preview ──────────────────────────────────────────────────────────────────

// Pendaftaran murid: wajib No KP atau tanpa KP (ID automatik). Auto-simpan — tiada butang Simpan.
function PendaftaranMuridSetting({ schoolId }) {
  const [pakaiNoKP, setPakaiNoKP] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr]   = useState('')

  useEffect(() => {
    if (schoolId) bacaPakaiNoKP(schoolId).then(setPakaiNoKP)
  }, [schoolId])

  async function togol() {
    const baru = !pakaiNoKP
    setBusy(true); setErr('')
    try { await simpanPakaiNoKP(schoolId, baru); setPakaiNoKP(baru) }
    catch (e) { setErr('Gagal simpan: ' + e.message) }
    finally { setBusy(false) }
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
      <SectionTitle title="Pendaftaran Murid" desc="Maklumat yang Pengurus Pasukan isi semasa tambah murid" />
      {pakaiNoKP === null ? (
        <p className="text-xs text-gray-400">Memuatkan…</p>
      ) : (
        <div className="space-y-3">
          <label className={`flex items-center gap-3 ${busy ? 'opacity-50' : 'cursor-pointer'}`}
            onClick={() => !busy && togol()}>
            <div className={`relative w-10 h-5 rounded-full transition-colors ${pakaiNoKP ? 'bg-[#003399]' : 'bg-gray-200'}`}>
              <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${pakaiNoKP ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </div>
            <span className="text-sm text-gray-600">
              {pakaiNoKP ? 'Wajib No. Kad Pengenalan' : 'Tanpa No. KP — Nama, Jantina & Tahun Lahir sahaja'}
            </span>
          </label>
          <p className="text-[11px] text-gray-500 leading-relaxed">
            {pakaiNoKP
              ? 'Jantina & tarikh lahir dikesan dari No. KP. Disyorkan jika kejohanan perlu bukti umur rasmi.'
              : 'Lebih selamat (PDPA) — No. KP tidak dikutip. Sistem beri ID murid automatik (cth: SKA-0001). Kategori umur dikira dari tahun lahir.'}
            {' '}Murid yang sudah didaftar kekal sah bila tetapan ini ditukar.
          </p>
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
      )}
    </div>
  )
}

function HomePreview({ cfg }) {
  return (
    <div className="rounded-xl overflow-hidden border border-gray-200 shadow-sm">
      {/* Header */}
      <div style={{ backgroundColor: cfg.warnaTema }} className="px-3 py-2 flex items-center gap-2">
        <div className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0 overflow-hidden">
          {cfg.logoKiriBase64
            ? <img src={cfg.logoKiriBase64} className="w-full h-full object-contain" alt="" />
            : <span className="font-black text-[7px]" style={{ color: cfg.warnaTema }}>{cfg.logoKiriTeks}</span>}
        </div>
        <div className="flex-1 text-center">
          <p className="text-white/40 text-[7px] uppercase tracking-widest leading-none">{cfg.namaAgensi}</p>
          <p className="text-white font-black text-[9px] tracking-widest mt-0.5">{cfg.namaSistem}</p>
        </div>
        <div className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0 overflow-hidden">
          {cfg.logoKananBase64
            ? <img src={cfg.logoKananBase64} className="w-full h-full object-contain" alt="" />
            : <span className="font-black text-[7px]" style={{ color: cfg.warnaTema }}>{cfg.logoKananTeks}</span>}
        </div>
      </div>

      {/* Stripe */}
      <div className="h-[2px] bg-gradient-to-r from-[#cc0001] via-[#ffda00] to-[#cc0001]" />

      {/* Hero */}
      <div style={{ backgroundColor: cfg.warnaHero }} className="py-5 px-4 text-center space-y-2">
        {cfg.bannerKejohananBase64 ? (
          /* Banner ganti sepenuhnya teks hero — sama seperti SchoolLanding */
          <img src={cfg.bannerKejohananBase64} alt="banner kejohanan" className="w-full h-auto object-contain rounded" />
        ) : (
          <>
            {cfg.logoPenganjurBase64 && (
              <img src={cfg.logoPenganjurBase64} alt="penganjur" className="h-6 mx-auto object-contain opacity-80" />
            )}
            {cfg.logoKejohananBase64 && (
              <img src={cfg.logoKejohananBase64} alt="kejohanan" className="h-12 mx-auto object-contain" />
            )}
            <p className="text-white/30 text-[7px] uppercase tracking-widest">{cfg.namaOrganisasi}</p>
            <p className="text-white font-black text-sm leading-tight">{cfg.tajukUtama}</p>
            <p className="text-white/60 text-[10px]">{cfg.tajukKecil}</p>
            {cfg.namaPenganjur && (
              <p className="text-white/40 text-[9px]">{cfg.namaPenganjur}</p>
            )}
          </>
        )}
      </div>

      {/* Pengumuman */}
      {cfg.isPengumumanAktif && cfg.pengumuman && (
        <div className="bg-yellow-50 border-t border-yellow-200 px-3 py-1.5">
          <p className="text-[9px] text-yellow-800">📢 {cfg.pengumuman}</p>
        </div>
      )}

      {/* Login tiles */}
      <div className="bg-white py-3 px-3 flex justify-center gap-2">
        {['Pengurus Pasukan', 'Urusetia', 'Pencatat'].map(r => (
          <div key={r} className="border border-gray-200 rounded px-2 py-1.5 text-[7px] text-gray-500 text-center w-16 leading-tight">{r}</div>
        ))}
      </div>
    </div>
  )
}

// ─── TetapanHome (Main) ───────────────────────────────────────────────────────

export default function TetapanHome() {
  const { user, userData } = useAuth()
  const navigate = useNavigate()
  const isSuperadmin = userData?.role === 'superadmin'
  const viewSchoolId = isSuperadmin
    ? (() => { try { return JSON.parse(sessionStorage.getItem('gp_view_school') || '{}').schoolId || '' } catch { return '' } })()
    : null
  const schoolId = viewSchoolId || userData?.schoolId || ''
  const [cfg,          setCfg]         = useState(TETAPAN_DEFAULTS)
  const [busy,         setBusy]        = useState(false)
  const [saved,        setSaved]       = useState(false)
  const [loading,      setLoading]     = useState(true)
  const [sistemTutup,  setSistemTutup] = useState(false)
  const [mesejTutup,   setMesejTutup]  = useState('')
  const [toggling,     setToggling]    = useState(false)
  const [konfirmTutup, setKonfirmTutup] = useState(false)

  useEffect(() => {
    if (!schoolId) { setLoading(false); return }
    getDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'))
      .then(snap => {
        if (snap.exists()) {
          setCfg({ ...TETAPAN_DEFAULTS, ...snap.data() })
          setSistemTutup(snap.data().sistemTutup || false)
          setMesejTutup(snap.data().mesejTutup   || '')
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [schoolId])

  async function handleToggleSistem(tutup) {
    setToggling(true)
    try {
      await updateDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'), {
        sistemTutup: tutup,
        mesejTutup:  mesejTutup.trim(),
        updatedAt:   serverTimestamp(),
        updatedBy:   user?.uid || '',
      })
      setSistemTutup(tutup)
      setKonfirmTutup(false)
    } catch (err) { alert(`Gagal: ${err.message}`) }
    finally { setToggling(false) }
  }

  function set(k, v) { setCfg(prev => ({ ...prev, [k]: v })); setSaved(false) }

  async function handleSave(e) {
    e.preventDefault()
    setBusy(true); setSaved(false)
    try {
      await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'home'), {
        ...cfg, updatedAt: serverTimestamp(), updatedBy: user?.uid || '',
      })
      setSaved(true)
    } catch (err) { alert(`Gagal simpan: ${err.message}`) }
    finally { setBusy(false) }
  }

  if (loading) return <div className="p-6 text-sm text-gray-400">Memuatkan…</div>

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-[#003399] text-white px-4 py-3 flex items-center gap-3 shadow-lg">
        <button onClick={() => navigate('/admin')}
          className="text-white/70 hover:text-white transition-colors p-1">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
        </button>
        <div>
          <p className="text-[10px] font-bold text-white/60 uppercase tracking-widest">Admin</p>
          <p className="text-sm font-black">Tetapan Halaman Utama</p>
        </div>
      </header>
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-lg font-bold text-gray-800">Tetapan Halaman Utama</h1>
        <p className="text-xs text-gray-500 mt-0.5">Ubah logo, nama, warna dan paparan halaman login awam (/)</p>
      </div>

      {/* ── Kawalan Sistem ── */}
      <div className={`mb-6 rounded-xl border-2 p-5 ${sistemTutup ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-white'}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-0.5">Kawalan Sistem</p>
            <p className="text-[11px] text-gray-400">Tutup akses awam — hanya admin boleh masuk untuk selenggara</p>
            <div className="flex items-center gap-2 mt-2">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                sistemTutup ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${sistemTutup ? 'bg-red-500' : 'bg-green-500'}`} />
                {sistemTutup ? 'SISTEM DITUTUP' : 'SISTEM AKTIF'}
              </span>
            </div>
          </div>
          <div className="shrink-0">
            {sistemTutup ? (
              <button onClick={() => handleToggleSistem(false)} disabled={toggling}
                className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-gray-300 text-white text-xs font-bold rounded-lg transition-colors">
                {toggling ? 'Memproses…' : '✓ Buka Sistem'}
              </button>
            ) : (
              <button onClick={() => setKonfirmTutup(true)} disabled={toggling}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-xs font-bold rounded-lg transition-colors">
                Tutup Sistem
              </button>
            )}
          </div>
        </div>

        {/* Mesej tutup */}
        {(sistemTutup || konfirmTutup) && (
          <div className="mt-4 pt-4 border-t border-red-200">
            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1.5">
              Mesej untuk Pengguna (optional)
            </label>
            <input value={mesejTutup} onChange={e => setMesejTutup(e.target.value)}
              placeholder="Sistem dalam penyelenggaraan. Sila cuba sebentar lagi."
              className={inputCls} />
          </div>
        )}

        {/* Dialog konfirmasi tutup */}
        {konfirmTutup && (
          <div className="mt-4 pt-4 border-t border-red-200">
            <p className="text-xs font-bold text-red-700 mb-3">
              ⚠ Semua pengguna (Pencatat, Pengurus Pasukan, Awam) tidak dapat akses sistem. Admin kekal boleh masuk.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setKonfirmTutup(false)}
                className="px-4 py-2 border border-gray-300 text-xs text-gray-600 rounded-lg hover:bg-gray-50">
                Batal
              </button>
              <button onClick={() => handleToggleSistem(true)} disabled={toggling}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-xs font-bold rounded-lg transition-colors">
                {toggling ? 'Memproses…' : 'Ya, Tutup Sistem Sekarang'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6 items-start">

        {/* ── Form ── */}
        <form onSubmit={handleSave} className="space-y-5">

          {/* 1. Logo Kejohanan & Penganjur */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Logo Kejohanan & Penganjur"
              desc="Dipapar dalam bahagian hero — nampak menonjol di halaman utama" />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <LogoUploader
                label="Logo Kejohanan"
                desc="Dipapar besar di tengah hero halaman utama"
                value={cfg.logoKejohananBase64}
                onChange={v => set('logoKejohananBase64', v)}
                maxKB={500}
              />
              <LogoUploader
                label="Logo Penganjur"
                desc="Dipapar kecil di atas logo kejohanan"
                value={cfg.logoPenganjurBase64}
                onChange={v => set('logoPenganjurBase64', v)}
                maxKB={300}
              />
            </div>

            <div className="mt-4">
              <Field label="Nama Penganjur" hint="Dipapar kecil di bawah tajuk kejohanan">
                <input className={inputCls} value={cfg.namaPenganjur}
                  onChange={e => set('namaPenganjur', e.target.value)}
                  placeholder="cth: Majlis Sukan Sekolah Daerah Kemaman" />
              </Field>
            </div>
          </div>

          {/* 1b. Banner Kejohanan */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Banner Kejohanan"
              desc="Muat naik banner sendiri untuk ganti hero halaman utama" />

            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 mb-4">
              <p className="text-[11px] text-amber-800 leading-relaxed">
                💡 <b>Jika banner dimuat naik</b>, ia menggantikan sepenuhnya bahagian hero
                (nama, tarikh, lokasi, status) — pastikan <b>semua maklumat sudah ada dalam banner</b> anda.
                <br/>Jika kosong, sistem guna paparan hero lalai.
                Imej besar akan <b>auto-dimampatkan</b> (lebar maks 1200px) — muat naik apa-apa nisbah,
                banner dipapar lebar penuh mengikut bentuk imej.
              </p>
            </div>

            <LogoUploader
              label="Banner Kejohanan (pilihan)"
              desc="Poster / spanduk kejohanan · nisbah bebas · auto-dimampatkan"
              value={cfg.bannerKejohananBase64}
              onChange={v => set('bannerKejohananBase64', v)}
              maxKB={350}
              maxDim={1200}
              previewCls="max-h-40 max-w-full w-full"
              buangLabel="Buang banner"
            />
          </div>

          {/* 2. Header */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Header Bar"
              desc="Bar biru di atas — nama sistem dan logo kiri/kanan" />

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Nama Agensi">
                  <input className={inputCls} value={cfg.namaAgensi}
                    onChange={e => set('namaAgensi', e.target.value)}
                    placeholder="cth: Kementerian Pendidikan Malaysia" />
                </Field>
                <Field label="Nama Sistem">
                  <input className={inputCls} value={cfg.namaSistem}
                    onChange={e => set('namaSistem', e.target.value)}
                    placeholder="cth: SISTEM KOAM" maxLength={30} />
                </Field>
              </div>

              <Field label="Warna Tema">
                <div className="flex gap-2 items-center">
                  <input type="color" value={cfg.warnaTema}
                    onChange={e => set('warnaTema', e.target.value)}
                    className="h-9 w-14 rounded-lg border border-gray-200 cursor-pointer p-0.5 bg-white" />
                  <input className={inputCls} value={cfg.warnaTema}
                    onChange={e => set('warnaTema', e.target.value)}
                    placeholder="#003399" maxLength={7} />
                </div>
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1 border-t border-gray-100">
                <HeaderLogoUploader
                  label="Logo Kiri Header"
                  value={cfg.logoKiriBase64}
                  teks={cfg.logoKiriTeks}
                  onChangeLogo={v => set('logoKiriBase64', v)}
                  onChangeTeks={v => set('logoKiriTeks', v)}
                />
                <HeaderLogoUploader
                  label="Logo Kanan Header"
                  value={cfg.logoKananBase64}
                  teks={cfg.logoKananTeks}
                  onChangeLogo={v => set('logoKananBase64', v)}
                  onChangeTeks={v => set('logoKananTeks', v)}
                />
              </div>
            </div>
          </div>

          {/* 3. Hero */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Teks Hero"
              desc="Digunakan jika tiada kejohanan aktif. Bila kejohanan aktif, nama kejohanan auto-gantikan tajuk." />

            <div className="p-3 mb-4 bg-blue-50 border border-blue-200 rounded-lg flex gap-2 items-start">
              <svg className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-[11px] text-blue-700 leading-relaxed">
                Bila kejohanan <strong>Aktif</strong> dalam Pengurusan Kejohanan, nama + tarikh + lokasi
                kejohanan akan <strong>menggantikan</strong> teks di bawah secara automatik.
              </p>
            </div>

            <div className="space-y-3">
              <Field label="Nama Organisasi (teks kecil)">
                <input className={inputCls} value={cfg.namaOrganisasi}
                  onChange={e => set('namaOrganisasi', e.target.value)}
                  placeholder="cth: Majlis Sukan Sekolah Daerah Kemaman" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Tajuk Utama">
                  <input className={inputCls} value={cfg.tajukUtama}
                    onChange={e => set('tajukUtama', e.target.value)}
                    placeholder="cth: Kejohanan Olahraga" maxLength={50} />
                </Field>
                <Field label="Tajuk Kecil">
                  <input className={inputCls} value={cfg.tajukKecil}
                    onChange={e => set('tajukKecil', e.target.value)}
                    placeholder="cth: Antara Murid" maxLength={50} />
                </Field>
              </div>
              <Field label="Warna Latar Hero">
                <div className="flex gap-2 items-center">
                  <input type="color" value={cfg.warnaHero}
                    onChange={e => set('warnaHero', e.target.value)}
                    className="h-9 w-14 rounded-lg border border-gray-200 cursor-pointer p-0.5 bg-white" />
                  <input className={inputCls} value={cfg.warnaHero}
                    onChange={e => set('warnaHero', e.target.value)}
                    placeholder="#001a66" maxLength={7} />
                </div>
              </Field>
            </div>
          </div>

          {/* 4. Medal Tally */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Kedudukan Pingat (Laman Awam)"
              desc="Tetapan paparan medal standing di halaman awam" />
            <div className="space-y-4">
              {/* Toggle show/hide */}
              <label className="flex items-center gap-3 cursor-pointer"
                onClick={() => set('showMedalHome', !cfg.showMedalHome)}>
                <div className={`relative w-10 h-5 rounded-full transition-colors ${cfg.showMedalHome ? 'bg-[#003399]' : 'bg-gray-200'}`}>
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${cfg.showMedalHome ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </div>
                <span className="text-sm text-gray-600">
                  {cfg.showMedalHome ? 'Kedudukan pingat dipapar di laman awam' : 'Kedudukan pingat disembunyikan'}
                </span>
              </label>

              {cfg.showMedalHome !== false && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pl-1">
                  <Field label="Papar sehingga kedudukan ke-"
                    hint="3 = emas/perak/gangsa sahaja. 4 atau 5 = tambah tempat tambahan (optional).">
                    <select className={inputCls}
                      value={cfg.medalHomeKedudukan ?? 3}
                      onChange={e => set('medalHomeKedudukan', Number(e.target.value))}>
                      <option value={3}>3 — Emas / Perak / Gangsa sahaja</option>
                      <option value={4}>4 — Tambah tempat ke-4</option>
                      <option value={5}>5 — Tambah tempat ke-5</option>
                    </select>
                  </Field>
                  <Field label="Kumpulkan mengikut jenis sekolah"
                    hint="Pisah = SR dan SM dalam kumpulan berasingan. Gabung = satu jadual keseluruhan.">
                    <select className={inputCls}
                      value={cfg.medalHomeGroupJenis ?? 'pisah'}
                      onChange={e => set('medalHomeGroupJenis', e.target.value)}>
                      <option value="pisah">SR / SM / PPKI berasingan</option>
                      <option value="gabung">Semua dalam satu jadual</option>
                    </select>
                  </Field>
                </div>
              )}

              <Field label="Bilangan kedudukan yang DIREKOD dalam sistem"
                hint="Ini mempengaruhi medal_tally_kat dan mata olahragawan. Pastikan ≥ nilai papar di atas.">
                <input
                  type="number" min={1} max={10}
                  className={inputCls}
                  value={cfg.bilanganKedudukan ?? 5}
                  onChange={e => set('bilanganKedudukan', Math.min(10, Math.max(1, Number(e.target.value) || 1)))}
                />
              </Field>
            </div>
          </div>

          {/* 5. Tab Halaman Awam */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Tab Halaman Awam" desc="Kawal tab yang dipapar di halaman awam (/)" />
            <div className="space-y-3">
              {[
                { key: 'showJadual',    labelOn: 'Tab Jadual Acara dipapar',     labelOff: 'Tab Jadual Acara disembunyikan' },
                { key: 'showKeputusan', labelOn: 'Tab Keputusan dipapar',        labelOff: 'Tab Keputusan disembunyikan' },
                { key: 'showRekod',     labelOn: 'Tab Rekod Kejohanan dipapar',  labelOff: 'Tab Rekod Kejohanan disembunyikan' },
              ].map(({ key, labelOn, labelOff }) => (
                <label key={key} className="flex items-center gap-3 cursor-pointer"
                  onClick={() => set(key, !cfg[key])}>
                  <div className={`relative w-10 h-5 rounded-full transition-colors ${cfg[key] ? 'bg-[#003399]' : 'bg-gray-200'}`}>
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${cfg[key] ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </div>
                  <span className="text-sm text-gray-600">
                    {cfg[key] ? labelOn : labelOff}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <PendaftaranMuridSetting schoolId={schoolId} />

          {/* 6. Pengumuman */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Pengumuman" desc="Banner mesej khas di bawah hero" />
            <div className="space-y-3">
              <label className="flex items-center gap-3 cursor-pointer"
                onClick={() => set('isPengumumanAktif', !cfg.isPengumumanAktif)}>
                <div className={`relative w-10 h-5 rounded-full transition-colors ${cfg.isPengumumanAktif ? 'bg-[#003399]' : 'bg-gray-200'}`}>
                  <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${cfg.isPengumumanAktif ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </div>
                <span className="text-sm text-gray-600">
                  {cfg.isPengumumanAktif ? 'Pengumuman aktif' : 'Pengumuman tidak aktif'}
                </span>
              </label>
              <Field label="Teks Pengumuman">
                <textarea className={inputCls + ' resize-none'} rows={3}
                  value={cfg.pengumuman} onChange={e => set('pengumuman', e.target.value)}
                  placeholder="cth: Pendaftaran atlet dibuka sehingga 15 April 2026." />
              </Field>
            </div>
          </div>

          {/* 7. Pautan Kumpulan */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Pautan Kumpulan"
              desc="Card WhatsApp / Telegram dipapar dalam Panel Pengurus Pasukan selepas login. Kosongkan tajuk untuk sembunyikan." />
            <div className="space-y-5">
              {/* WhatsApp */}
              <div className="space-y-2 border border-green-100 rounded-xl p-4 bg-green-50/30">
                <p className="text-[10px] font-bold text-green-700 uppercase tracking-wider">WhatsApp</p>
                <Field label="Pautan" hint="Kosongkan tajuk di bawah untuk sembunyikan card ini">
                  <input className={inputCls} value={cfg.linkWasap || ''}
                    onChange={e => set('linkWasap', e.target.value)}
                    placeholder="https://chat.whatsapp.com/..." />
                </Field>
                <Field label="Tajuk" hint="Kosong = card disembunyikan dari PP">
                  <input className={inputCls} value={cfg.tajukWasap || ''}
                    onChange={e => set('tajukWasap', e.target.value)}
                    placeholder="cth: Kumpulan Rasmi Pengurus Pasukan" />
                </Field>
                <Field label="Arahan (optional)">
                  <input className={inputCls} value={cfg.arahanWasap || ''}
                    onChange={e => set('arahanWasap', e.target.value)}
                    placeholder="cth: Sertai untuk terima maklumat terkini kejohanan" />
                </Field>
              </div>
              {/* Telegram */}
              <div className="space-y-2 border border-sky-100 rounded-xl p-4 bg-sky-50/30">
                <p className="text-[10px] font-bold text-sky-700 uppercase tracking-wider">Telegram</p>
                <Field label="Pautan" hint="Kosongkan tajuk di bawah untuk sembunyikan card ini">
                  <input className={inputCls} value={cfg.linkTelegram || ''}
                    onChange={e => set('linkTelegram', e.target.value)}
                    placeholder="https://t.me/..." />
                </Field>
                <Field label="Tajuk" hint="Kosong = card disembunyikan dari PP">
                  <input className={inputCls} value={cfg.tajukTelegram || ''}
                    onChange={e => set('tajukTelegram', e.target.value)}
                    placeholder="cth: Saluran Maklumat Kejohanan" />
                </Field>
                <Field label="Arahan (optional)">
                  <input className={inputCls} value={cfg.arahanTelegram || ''}
                    onChange={e => set('arahanTelegram', e.target.value)}
                    placeholder="cth: Ikuti untuk pengumuman rasmi" />
                </Field>
              </div>
            </div>
          </div>

          {/* 8. Dokumen Muat Turun */}
          <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-5">
            <SectionTitle title="Dokumen Muat Turun"
              desc="Dipapar sebagai butang di Dashboard selepas login. Boleh tambah berapa banyak pautan." />
            <div className="space-y-2 mb-3">
              {(cfg.dokumenMuatTurun || []).map((dok, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input className={inputCls} value={dok.nama}
                    onChange={e => {
                      const arr = [...(cfg.dokumenMuatTurun || [])]
                      arr[i] = { ...arr[i], nama: e.target.value }
                      set('dokumenMuatTurun', arr)
                    }}
                    placeholder="Nama dokumen (cth: Peraturan Pertandingan)" />
                  <input className={inputCls} value={dok.url}
                    onChange={e => {
                      const arr = [...(cfg.dokumenMuatTurun || [])]
                      arr[i] = { ...arr[i], url: e.target.value }
                      set('dokumenMuatTurun', arr)
                    }}
                    placeholder="URL pautan" />
                  <button type="button"
                    onClick={() => set('dokumenMuatTurun', (cfg.dokumenMuatTurun || []).filter((_, j) => j !== i))}
                    className="shrink-0 text-red-400 hover:text-red-600 px-2 py-1 text-lg leading-none transition-colors">
                    ×
                  </button>
                </div>
              ))}
              {(cfg.dokumenMuatTurun || []).length === 0 && (
                <p className="text-[11px] text-gray-400 italic">Tiada dokumen lagi. Klik tambah di bawah.</p>
              )}
            </div>
            <button type="button"
              onClick={() => set('dokumenMuatTurun', [...(cfg.dokumenMuatTurun || []), { nama: '', url: '' }])}
              className="text-xs font-semibold text-[#003399] hover:underline flex items-center gap-1">
              + Tambah Dokumen
            </button>
          </div>

          {/* Save */}
          <div className="flex items-center gap-3">
            <button type="submit" disabled={busy}
              className="px-6 py-2.5 bg-[#003399] hover:bg-[#002277] disabled:bg-gray-300 text-white text-sm font-bold rounded-lg transition-colors">
              {busy ? 'Menyimpan…' : 'Simpan Tetapan'}
            </button>
            <button type="button" onClick={() => { if (confirm('Reset semua ke nilai asal?')) { setCfg(TETAPAN_DEFAULTS); setSaved(false) } }}
              className="px-4 py-2.5 border border-gray-200 text-sm text-gray-500 rounded-lg hover:bg-gray-50 transition-colors">
              Reset
            </button>
            {saved && <span className="text-xs text-green-600 font-semibold">✓ Tersimpan</span>}
          </div>
        </form>

        {/* ── Preview ── */}
        <div className="lg:sticky lg:top-6 space-y-3">
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Pratonton</p>
          <HomePreview cfg={cfg} />
          <p className="text-[10px] text-gray-400 leading-relaxed">
            Perubahan nampak di <strong>/</strong> selepas disimpan. Tiada perlu deploy semula.
          </p>
        </div>
      </div>
    </div>
    </div>
  )
}
