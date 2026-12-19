// Lupa PIN Pengurus Pasukan — arahan sahaja (tiada reset sendiri).
// Reset sendiri dulu menyemak emel di klien (emel sekolah boleh dibaca awam) → sesiapa boleh
// ambil alih akaun PP mana-mana sekolah. PIN kini disimpan di doc peribadi pinPP/{kod} yang
// hanya admin boleh tulis: admin reset di Daftar Sekolah → Reset PIN.

import { useEffect } from 'react'

export default function LupaPinPPModal({ onClose }) {
  useEffect(() => {
    const fn = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white w-full max-w-xs rounded-2xl shadow-2xl overflow-hidden">
        <div className="bg-[#003399] px-5 py-4 flex items-center justify-between">
          <p className="text-sm font-bold text-white">Lupa PIN</p>
          <button onClick={onClose} aria-label="Tutup" className="text-white/60 hover:text-white transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-5 space-y-3 text-xs text-gray-600">
          <p>Untuk keselamatan, PIN Pengurus Pasukan hanya boleh ditetapkan semula oleh <strong>pentadbir kejohanan</strong>.</p>
          <ol className="list-decimal pl-4 space-y-1">
            <li>Hubungi pentadbir kejohanan anda.</li>
            <li>Beri <strong>nama dan kod sekolah</strong> anda.</li>
            <li>Pentadbir akan beri PIN baharu (Daftar Sekolah → Reset PIN).</li>
          </ol>
          <button onClick={onClose} className="w-full bg-[#003399] hover:bg-[#002277] text-white font-bold py-2.5 rounded-lg text-xs tracking-widest transition-colors">
            FAHAM
          </button>
        </div>
      </div>
    </div>
  )
}
