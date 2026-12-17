// Amaran beralih skrin bila ada perubahan belum disimpan (lihat utils/belumSimpan)
export default function ModalBelumSimpan({ mesej, onTerus, onBatal }) {
  return (
    <div className="fixed inset-0 z-[100] bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="belum-simpan-tajuk">
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 shrink-0 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center" aria-hidden="true">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /></svg>
          </span>
          <div className="space-y-1">
            <h2 id="belum-simpan-tajuk" className="text-lg font-extrabold text-gray-900">Belum disimpan</h2>
            <p className="text-sm text-gray-700">{mesej}</p>
          </div>
        </div>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <button type="button" onClick={onTerus} className="min-h-[44px] px-4 rounded-xl border border-gray-300 text-sm font-semibold text-red-700 hover:bg-red-50">
            Keluar tanpa simpan
          </button>
          <button type="button" autoFocus onClick={onBatal} className="min-h-[44px] px-5 rounded-xl bg-[#003399] text-white text-sm font-bold hover:bg-[#002277]">
            Kembali &amp; simpan
          </button>
        </div>
      </div>
    </div>
  )
}
