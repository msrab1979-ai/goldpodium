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
