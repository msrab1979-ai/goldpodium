/**
 * belumSimpan — daftar skrin yang ada perubahan belum disimpan (Pembina Acara, Jadual).
 * AdminLayout (menu sidebar / log keluar) dan AcaraSetup (tukar tab) semak sebelum beralih
 * dan papar ModalBelumSimpan. Refresh / tutup tab dijaga beforeunload (useBelumSimpan).
 */
const daftar = new Map()

export function setBelumSimpan(kunci, mesej) {
  if (mesej) daftar.set(kunci, mesej)
  else daftar.delete(kunci)
}

export function mesejBelumSimpan() {
  return [...daftar.values()][0] || null
}

export function kosongkanBelumSimpan() {
  daftar.clear()
}
