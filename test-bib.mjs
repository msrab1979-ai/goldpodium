// Ujian P7 — bibUtils + buang lajur BIB PDF (node --import ./register-loader.mjs test-bib.mjs)
import { bibSeterusnya, prefixBib, nomborBibTertinggi, janaBibBerturut, prefixBertindih, ralatPrefixImport } from './src/utils/bibUtils.js'
import { buangLajurBib } from './src/utils/startListPdfUtils.js'
let lulus = 0, gagal = 0
const t = (n, c, x = '') => { c ? lulus++ : (gagal++, console.log('GAGAL:', n, x)) }

t('pertama ikut mula', bibSeterusnya([], 'MRH', 3, 1) === 'MRH001')
t('selepas tertinggi', bibSeterusnya(['MRH001', 'MRH007', 'BRU009'], 'MRH', 3) === 'MRH008')
t('abaikan prefix lain', bibSeterusnya(['BRU050'], 'MRH', 3, 1) === 'MRH001')
t('mula lebih tinggi', bibSeterusnya(['MRH002'], 'MRH', 3, 10) === 'MRH010')
t('prefix huruf kecil', bibSeterusnya(['mrh003'], 'mrh', 3) === 'MRH004')
t('prefix sekolah', prefixBib({ bibPrefix: 'hj' }, 'TBA01') === 'HJ' && prefixBib({}, 'TBA01') === 'TBA01-')

// B4/B5 — nombor tertinggi, jana berturut, prefix bertindih, import sekolah
t('tertinggi: kosong = 0', nomborBibTertinggi([], 'A') === 0)
t('tertinggi: prefix sama sahaja', nomborBibTertinggi(['A001', 'A010', 'B099'], 'A') === 10)
t('tertinggi: abaikan AB (bukan nombor selepas A)', nomborBibTertinggi(['AB050', 'A002'], 'A') === 2)
t('tertinggi: huruf kecil', nomborBibTertinggi(['mrh012'], 'MRH') === 12)
t('tertinggi: abaikan A01X', nomborBibTertinggi(['A01X', 'A003'], 'A') === 3)
t('berturut 2 selepas 7', janaBibBerturut('mrh', 3, 7, 2).join() === 'MRH008,MRH009')
t('berturut format 4', janaBibBerturut('A', 4, 0, 1)[0] === 'A0001')
t('berturut 0 = kosong', janaBibBerturut('A', 3, 5, 0).length === 0)
t('berturut lebih format: tidak potong', janaBibBerturut('A', 2, 99, 1)[0] === 'A100')
const sk = [{ kodSekolah: 'S1', bibPrefix: 'a' }, { kodSekolah: 'S2', bibPrefix: 'A' }, { kodSekolah: 'S3', bibPrefix: 'B' }, { kodSekolah: 'S4', bibPrefix: '' }]
const bt = prefixBertindih(sk)
t('bertindih: A (beza huruf besar/kecil)', bt.length === 1 && bt[0].prefix === 'A' && bt[0].sekolah.length === 2)
t('bertindih: prefix kosong diabai', prefixBertindih([{ bibPrefix: '' }, { bibPrefix: '' }]).length === 0)
t('bertindih: tiada', prefixBertindih([{ bibPrefix: 'A' }, { bibPrefix: 'B' }]).length === 0)
const sedia = [{ id: 'S1', kodSekolah: 'S1', bibPrefix: 'A' }, { id: 'S2', kodSekolah: 'S2', bibPrefix: 'B' }]
const r1 = ralatPrefixImport([{ kod: 'S3', prefix: 'A' }], sedia)
t('import: tindih sekolah sedia ada', r1[0].includes('S1'), r1[0])
t('import: kod sama kemas kini prefix sendiri OK', ralatPrefixImport([{ kod: 'S1', prefix: 'A' }], sedia)[0] === '')
const r3 = ralatPrefixImport([{ kod: 'S3', prefix: 'C' }, { kod: 'S4', prefix: 'c' }], sedia)
t('import: tindih dalam fail (dua-dua ditanda)', r3[0].includes('S4') && r3[1].includes('S3'))
t('import: tukar prefix S1 → bebaskan A untuk S3', ralatPrefixImport([{ kod: 'S1', prefix: 'Z' }, { kod: 'S3', prefix: 'A' }], sedia).every(m => m === ''))
t('import: baris tanpa kod/prefix diabai', ralatPrefixImport([{ kod: '', prefix: 'A' }], sedia)[0] === '')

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
