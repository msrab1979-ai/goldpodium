// Ujian P6 — hadAcaraUtils (node test-had-acara.mjs)
import { acaraIsKumpulan, katRelay, hadRelay, sahSaizPasukan, teksSaizPasukan, semakKuotaJantina, teksKuotaJantina } from './src/utils/hadAcaraUtils.js'

let lulus = 0, gagal = 0
const t = (n, c) => { c ? lulus++ : (gagal++, console.log('GAGAL:', n)) }

// acaraIsKumpulan
t('relay lama tanpa isIndividu = kumpulan', acaraIsKumpulan({ jenisAcara: 'relay' }) === true)
t('lorong tanpa isIndividu = individu', acaraIsKumpulan({ jenisAcara: 'lorong' }) === false)
t('isIndividu false = kumpulan', acaraIsKumpulan({ jenisAcara: 'lorong', isIndividu: false }) === true)
t('relay isIndividu true dihormati', acaraIsKumpulan({ jenisAcara: 'relay', isIndividu: true }) === false)
t('null selamat', acaraIsKumpulan(null) === false)

const kat = [
  { kod: 'L12', saizPasukan: 4 },
  { kod: 'P12', saizPasukan: 4, simpananPasukan: 2 },
  { kod: 'L15', saizPasukan: 5 },
]
// katRelay
t('kategori biasa padan kod', katRelay({ kategoriKod: 'L15' }, kat).kod === 'L15')
t('terbuka pilih had terbesar dlm senarai', katRelay({ isTerbuka: true, kategoriTerbuka: ['L12', 'P12'] }, kat).kod === 'P12')
t('terbuka kosong = semua, pilih terbesar', katRelay({ kategoriKod: 'TERBUKA', kategoriTerbuka: [] }, kat).kod === 'P12')
t('terbuka tidak lagi ambil kategori pertama', katRelay({ isTerbuka: true, kategoriTerbuka: ['L15'] }, kat).kod === 'L15')

// hadRelay — makna lama dikekalkan (tanpa simpanan = sama seperti dulu)
const h1 = hadRelay({ jenisAcara: 'relay', kategoriKod: 'L12', hadAtletPerSekolah: 2 }, kat)
t('tanpa simpanan: 2 pasukan × 4 = 8 (sama spt dulu)', h1.total === 8 && h1.saiz === 4 && h1.simpanan === 0 && h1.had === 2)
const h2 = hadRelay({ jenisAcara: 'relay', kategoriKod: 'P12', hadAtletPerSekolah: 1 }, kat)
t('simpanan kategori: 1 × (4+2) = 6', h2.total === 6 && h2.simpanan === 2)
const h3 = hadRelay({ jenisAcara: 'relay', kategoriKod: 'P12', hadAtletPerSekolah: 1, simpananPasukan: 0, saizPasukan: 6 }, kat)
t('acara override saiz & simpanan', h3.total === 6 && h3.saiz === 6 && h3.simpanan === 0)
const h4 = hadRelay({ jenisAcara: 'relay', kategoriKod: 'XX' }, [])
t('tiada kategori: lalai 1 × 4', h4.total === 4)

// sahSaizPasukan
t('4 sah tanpa simpanan', sahSaizPasukan(4, h1))
t('5 tak sah tanpa simpanan', !sahSaizPasukan(5, h1))
t('4..6 sah dgn simpanan 2', sahSaizPasukan(4, h2) && sahSaizPasukan(6, h2) && !sahSaizPasukan(3, h2) && !sahSaizPasukan(7, h2))
t('teks saiz', teksSaizPasukan(h1) === '4' && teksSaizPasukan(h2) === '4–6')

// semakKuotaJantina (P5)
const indiv = { jenisAcara: 'lorong', jantina: 'C', kuotaJantina: { L: 1, P: 1 } }
t('tiada kuota = bebas', semakKuotaJantina({ jenisAcara: 'lorong' }, { dipilih: ['L', 'L', 'L'] }) === null)
t('individu 1L+1P lulus', semakKuotaJantina(indiv, { dipilih: ['L', 'P'] }) === null)
t('individu L kedua ditolak', /lelaki penuh/.test(semakKuotaJantina(indiv, { sediaAda: ['L'], dipilih: ['L'] }) || ''))
t('individu P selepas L ok', semakKuotaJantina(indiv, { sediaAda: ['L'], dipilih: ['P'] }) === null)
t('unit rumah dalam mesej', /setiap rumah/.test(semakKuotaJantina(indiv, { dipilih: ['P', 'P'] }, 'rumah') || ''))
const relayC = { jenisAcara: 'relay', jantina: 'C', kuotaJantina: { L: 2, P: 2 } }
t('relay 2L+2P lulus', semakKuotaJantina(relayC, { dipilih: ['L', 'P', 'L', 'P'] }) === null)
t('relay 3L+1P ditolak', /sekurang-kurangnya 2 lelaki \+ 2 perempuan/.test(semakKuotaJantina(relayC, { dipilih: ['L', 'L', 'L', 'P'] }) || ''))
t('relay dgn simpanan 3L+3P lulus', semakKuotaJantina(relayC, { dipilih: ['L', 'L', 'L', 'P', 'P', 'P'] }) === null)
t('teks kuota', teksKuotaJantina(relayC) === '2 L + 2 P setiap pasukan' && teksKuotaJantina(indiv) === '1 L + 1 P' && teksKuotaJantina({}) === '')

console.log(`${lulus}/${lulus + gagal} lulus`)
process.exit(gagal ? 1 : 0)
