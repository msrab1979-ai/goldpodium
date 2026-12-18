// ─── ID murid ─────────────────────────────────────────────────────────────────
// Kunci murid dalam ZON DAFTAR (atlet + pendaftaran + gate). Data lama: doc ID atlet
// dan pendaftaran = No KP. Murid tanpa KP (KAJIAN-ID-MURID.md): medan `atletId` sahaja.
// JANGAN banding `a.noKP === b.noKP` — dua murid tanpa KP jadi undefined === undefined
// (semua dianggap murid sama). Mulai heat, kunci ialah noBib (tidak berkaitan fail ini).

// atletId (baharu) → noKP (lama) → doc id. Sentiasa string.
export function idAtlet(x) {
  return String(x?.atletId || x?.noKP || x?.id || '')
}

// Murid sama? Kosong tidak pernah sepadan.
export function samaIdAtlet(a, b) {
  const ia = idAtlet(a)
  return !!ia && ia === idAtlet(b)
}

// Medan untuk query pendaftaran milik murid. Pendaftaran lama tiada medan `atletId`,
// jadi murid ber-KP dicari ikut noKP; murid tanpa KP ikut atletId.
export function medanCariAtlet(x) {
  return x?.noKP ? ['noKP', x.noKP] : ['atletId', idAtlet(x)]
}

// Medan pengenalan untuk ditulis ke doc pendaftaran baharu.
// noKP ditulis HANYA bila wujud — jangan tulis `noKP: undefined/null` untuk murid tanpa KP.
export function medanIdAtlet(atlet) {
  return { atletId: idAtlet(atlet), ...(atlet?.noKP ? { noKP: atlet.noKP } : {}) }
}

// ─── Murid tanpa No KP (F3) ───────────────────────────────────────────────────
// ID baharu: `{kodSekolah}-{NNNN}` (cth TBB2024-0007, BIRU-0012). kodSekolah unik + dikunci
// selepas ada atlet (SekolahSetup), nombor dari kaunter transaction (tetapanMurid.tempahIdMurid).
export function formatIdMurid(kodSekolah, n) {
  return `${String(kodSekolah || '').trim().toUpperCase()}-${String(n).padStart(4, '0')}`
}

// Tahun lahir sahaja → tarikh anggaran TENGAH tahun. Potongan umur MSSM (2 Jan) tidak pernah
// jatuh di tengah tahun, jadi kategori/gate umur/kelas kekal betul tanpa ubah logik
// (kes tepi: lahir 1 Januari — guna Tukar Kategori). Doc atlet tanda `tarikhLahirAnggaran`.
export function tarikhDariTahun(tahun) {
  const t = Number(tahun)
  return t ? `${t}-07-01` : ''
}

// Paparan tarikh lahir — murid tanpa KP papar tahun sahaja (tarikh anggaran mengelirukan)
export function paparTarikhLahir(a) {
  if (!a?.tarikhLahir) return ''
  return a.tarikhLahirAnggaran ? String(a.tahunLahir || a.tarikhLahir.slice(0, 4)) : a.tarikhLahir
}
