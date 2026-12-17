import { useEffect } from 'react'
import { setBelumSimpan } from '../utils/belumSimpan'

// Daftar skrin sebagai "belum disimpan" selagi `aktif` — termasuk amaran pelayar bila refresh/tutup tab
export function useBelumSimpan(kunci, aktif, mesej) {
  useEffect(() => {
    if (!aktif) return
    setBelumSimpan(kunci, mesej)
    const amaran = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', amaran)
    return () => {
      window.removeEventListener('beforeunload', amaran)
      setBelumSimpan(kunci, null)
    }
  }, [kunci, aktif, mesej])
}
