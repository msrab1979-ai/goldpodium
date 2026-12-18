// Ujian indeks kod akses pencatat (node --import ./register-loader.mjs test-kodakses-indeks.mjs)
import { binaIndeksKodAkses, kodAksesSah } from './src/utils/kodAksesIndex.js'
let lulus = 0, gagal = 0
const t = (n, c, x = '') => { c ? lulus++ : (gagal++, console.log('GAGAL:', n, x)) }

const i1 = binaIndeksKodAkses([
  { uid: 'u1', kodAkses: 'catat01', nama: 'Satu', role: 'pencatat' },
  { uid: 'u2', kodAkses: 'CATAT02', nama: 'Dua', isAktif: false },
  { uid: 'u3', nama: 'Tiada kod' },
  { uid: 'u4', kodAkses: 'CATAT01', nama: 'Pendua' },
  { uid: 'u5', kodAkses: 'A/B' },
  { id: 'u6', kodAkses: ' ruang ' },
])
t('kod dinormal huruf besar', i1.CATAT01?.userDocId === 'u1')
t('kod pertama menang bila bertindih', i1.CATAT01.nama === 'Satu')
t('isAktif false dikekalkan', i1.CATAT02.isAktif === false)
t('isAktif lalai true', i1.CATAT01.isAktif === true)
t('role lalai pencatat', i1.CATAT02.role === 'pencatat')
t('tanpa kod dilangkau', Object.keys(i1).length === 3, Object.keys(i1).join())
t('kod dengan / dilangkau', !('A/B' in i1))
t('id fallback + trim', i1.RUANG?.userDocId === 'u6')
t('tiada pinHash dalam indeks', Object.values(i1).every(v => !('pinHash' in v)))
t('kodAksesSah', kodAksesSah('PCT1') && !kodAksesSah('') && !kodAksesSah('a/b') && !kodAksesSah('..'))
t('senarai kosong', Object.keys(binaIndeksKodAkses([])).length === 0)
console.log(`${lulus}/${lulus + gagal} lulus`); process.exit(gagal ? 1 : 0)
