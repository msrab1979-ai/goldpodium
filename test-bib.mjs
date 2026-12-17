// Ujian P7 — bibUtils + buang lajur BIB PDF (node --import ./register-loader.mjs test-bib.mjs)
import { bibSeterusnya, prefixBib } from './src/utils/bibUtils.js'
import { buangLajurBib } from './src/utils/startListPdfUtils.js'
let lulus = 0, gagal = 0
const t = (n, c, x = '') => { c ? lulus++ : (gagal++, console.log('GAGAL:', n, x)) }

t('pertama ikut mula', bibSeterusnya([], 'MRH', 3, 1) === 'MRH001')
t('selepas tertinggi', bibSeterusnya(['MRH001', 'MRH007', 'BRU009'], 'MRH', 3) === 'MRH008')
t('abaikan prefix lain', bibSeterusnya(['BRU050'], 'MRH', 3, 1) === 'MRH001')
t('mula lebih tinggi', bibSeterusnya(['MRH002'], 'MRH', 3, 10) === 'MRH010')
t('prefix huruf kecil', bibSeterusnya(['mrh003'], 'mrh', 3) === 'MRH004')
t('prefix sekolah', prefixBib({ bibPrefix: 'hj' }, 'TBA01') === 'HJ' && prefixBib({}, 'TBA01') === 'TBA01-')

const head = [['Lrg', 'No. BIB', 'Nama Atlet', 'Sekolah']]
const body = [[3, 'M01', 'Aiman', 'Merah'], [4, 'B02', 'Danish', 'Biru']]
const cs = { 0: { a: 0 }, 1: { a: 1 }, 2: { a: 2 }, 3: { a: 3 } }
const r = buangLajurBib(head, body, cs)
t('lajur BIB dibuang', r.head[0].join() === 'Lrg,Nama Atlet,Sekolah' && r.body[0].join() === '3,Aiman,Merah')
t('columnStyles dianjak', r.colStyles[0].a === 0 && r.colStyles[1].a === 2 && r.colStyles[2].a === 3 && !r.colStyles[3])
const relay = buangLajurBib([['Lrg', 'Sekolah / Pasukan', 'No BIB', 'Hadir (✓ / DNS)']], [[1, 'X', 'XX', '']], { 2: { b: 1 }, 3: { b: 2 } })
t('relay No BIB dibuang', relay.head[0].length === 3 && relay.colStyles[2].b === 2)
const tiada = buangLajurBib([['Rekod', 'Tahun']], [[1, 2]], {})
t('tiada lajur BIB: tidak berubah', tiada.head[0].length === 2)

console.log(`${lulus}/${lulus + gagal} lulus`)
process.exit(gagal ? 1 : 0)
