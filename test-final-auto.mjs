// Ujian P4 — standard automatik Tetapan Final (node --import ./register-loader.mjs test-final-auto.mjs)
import { standardKelayakan, getFinalistSetup, selectFinalists, sasaranFinalis, denganBilHeatSF, bilHeatSaringan } from './src/utils/finalistUtils.js'

let lulus = 0, gagal = 0
const t = (n, c, x = '') => { c ? lulus++ : (gagal++, console.log('GAGAL:', n, x)) }
const s = (h, l) => { const r = standardKelayakan(h, l); return `${r.bestHeat}+${r.bestTime}` }

// Formula = jadual MSSD untuk 8 lorong
t('2 heat 3+2', s(2, 8) === '3+2'); t('3 heat 2+2', s(3, 8) === '2+2'); t('4 heat 1+4', s(4, 8) === '1+4')
t('5 heat 1+3', s(5, 8) === '1+3'); t('6 heat 1+2', s(6, 8) === '1+2'); t('1 heat 8+0', s(1, 8) === '8+0')
t('7 heat 1+1', s(7, 8) === '1+1'); t('8 heat 1+0', s(8, 8) === '1+0'); t('9 heat 0+8', s(9, 8) === '0+8')
// Semua kes: jumlah = sasaran tepat
let semuaTepat = true
for (let l = 4; l <= 8; l++) for (let tgt of [l, 2 * l, 3 * l]) for (let h = 1; h <= 10; h++) {
  const r = standardKelayakan(h, tgt); if (h * r.bestHeat + r.bestTime !== tgt) semuaTepat = false
}
t('jumlah sentiasa = sasaran (lorong 4–8, SF 1–3 heat, 1–10 heat)', semuaTepat)
t('QF 3 heat → 2 SF × 8 = 16: 4+4', s(3, 16) === '4+4')
t('lorong 6, 2 heat: 2+2', s(2, 6) === '2+2')

const acara = { noAcara: '101', aceraId: '101', bilanganLorong: 8, jenisAcara: 'lorong', kategoriKod: 'L12' }
const g = (fs, fasa, n) => { const r = getFinalistSetup(acara, fs, fasa, n); return `${r.bestHeat}+${r.bestTime}` }
t('tanpa autoStandard: 1+3 kekal (tenant lama)', g({}, 'toFinal', 3) === '1+3')
t('tanpa finalSetup: 1+3', g(null, 'toFinal', 3) === '1+3')
t('autoStandard + 3 heat: 2+2', g({ autoStandard: true }, 'toFinal', 3) === '2+2')
t('autoStandard tanpa nHeat: 1+3 (paparan lama)', g({ autoStandard: true }, 'toFinal', 0) === '1+3')
t('override manual menang atas auto', g({ autoStandard: true, overrideByAcara: { 101: { bestHeat: 1, bestTime: 5 } } }, 'toFinal', 3) === '1+5')
t('QF→SF auto sasaran 2 heat SF lalai = 16', g({ autoStandard: true }, 'sukuKeSeparuh', 3) === '4+4')
t('QF→SF ikut bilHeatSFByAcara 3 → 24: 3 heat 7+3', g({ autoStandard: true, bilHeatSFByAcara: { 101: 3 } }, 'sukuKeSeparuh', 3) === '7+3')
t('sasaran lorong 6', sasaranFinalis({ ...acara, bilanganLorong: 6 }, {}, 'toFinal') === 6)
t('denganBilHeatSF tidak tindih pilihan admin', denganBilHeatSF({ bilHeatSFByAcara: { 101: 3 } }, acara, 2).bilHeatSFByAcara['101'] === 3)
t('denganBilHeatSF isi bila tiada', denganBilHeatSF({}, acara, 3).bilHeatSFByAcara['101'] === 3)
t('bilHeatSaringan abaikan final', bilHeatSaringan([{ fasa: 'heat' }, { fasa: 'heat' }, { fasa: 'final' }]) === 2)

// selectFinalists hujung-ke-hujung: 3 heat × 6 atlet, auto → tepat 8
const heats = [1, 2, 3].map(n => ({ fasa: 'heat', noHeat: n, statusKeputusan: 'rasmi',
  peserta: [1, 2, 3, 4, 5, 6].map(r => ({ noBib: `${n}${r}`, keputusan: 12 + r * 0.1 + n * 0.01, kedudukan: r, status: 'selesai' })) }))
t('selectFinalists auto 3 heat = 8 finalis', selectFinalists(heats, acara, { autoStandard: true }).length === 8)
t('selectFinalists lama 3 heat = 6 finalis (1+3)', selectFinalists(heats, acara, {}).length === 6)
const qf = selectFinalists(heats, { ...acara, peringkat: 'saringan_qf' }, { autoStandard: true }, 'sukuKeSeparuh')
t('QF→SF auto = 16 (2 heat SF)', qf.length === 16)

console.log(`${lulus}/${lulus + gagal} lulus`)
process.exit(gagal ? 1 : 0)
