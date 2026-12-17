// Ujian P3 — jadualUtils (node test-jadual.mjs)
import { susunAwal, kiraMasa, rancangNombor, semakUrutanAnak, remapKunci, masaKeMinit, minitKeMasa, labelHari, susunHariIkutTarikh } from './src/utils/jadualUtils.js'

let lulus = 0, gagal = 0
const t = (n, c) => { c ? lulus++ : (gagal++, console.log('GAGAL:', n)) }

t('masa ↔ minit', masaKeMinit('08:30') === 510 && minitKeMasa(510) === '08:30' && masaKeMinit('') === null)

const acara = [
  { id: '101', noAcara: '101' }, { id: '102', noAcara: '102' },
  { id: '103', noAcara: '103', parentAcaraId: '101' },
]
const hari = ['2027-03-13', '2027-03-14']
let items = susunAwal(acara, [], hari)
t('tanpa tarikh → hari 1, ikut nombor', items.map(i => i.id).join() === '101,102,103' && items.every(i => i.hari === 0))

const m = kiraMasa(items, hari, '08:00', 10)
t('masa berturutan', m['101'].masa === '08:00' && m['102'].masa === '08:10' && m['103'].masa === '08:20' && m['101'].tarikh === hari[0])

items = [...items, { jenis: 'slot', id: 's1', hari: 0, perkara: 'Rehat', minit: 20 }, { jenis: 'acara', id: '104', hari: 0 }]
const m2 = kiraMasa(items, hari, '08:00', 10)
t('slot tolak masa', m2.s1.masa === '08:30' && m2['104'].masa === '08:50')

const dua = [{ jenis: 'acara', id: 'a', hari: 0 }, { jenis: 'acara', id: 'b', hari: 1 }, { jenis: 'acara', id: 'c', hari: 1 }, { jenis: 'slot', id: 'x', hari: 1 }]
const m3 = kiraMasa(dua, hari, '07:30', 15)
t('setiap hari mula semula', m3.b.masa === '07:30' && m3.c.masa === '07:45' && m3.b.tarikh === hari[1])

const peta = rancangNombor(dua, 2)
t('nombor ikut hari', peta.a === '101' && peta.b === '201' && peta.c === '202' && peta.x === undefined)
const banyak = Array.from({ length: 120 }, (_, i) => ({ jenis: 'acara', id: `z${i}`, hari: 0 }))
const p2 = rancangNombor(banyak, 2)
t('>99 sehari → berterusan', p2.z0 === '101' && p2.z119 === '220' && new Set(Object.values(p2)).size === 120)

const amap = { '101': {}, '103': { parentAcaraId: '101' } }
t('final selepas induk OK', semakUrutanAnak([{ jenis: 'acara', id: '101', hari: 0 }, { jenis: 'acara', id: '103', hari: 0 }], amap).length === 0)
t('final sebelum induk dikesan', semakUrutanAnak([{ jenis: 'acara', id: '103', hari: 0 }, { jenis: 'acara', id: '101', hari: 0 }], amap).join() === '103')
t('final hari lebih awal dikesan', semakUrutanAnak([{ jenis: 'acara', id: '101', hari: 1 }, { jenis: 'acara', id: '103', hari: 0 }], amap).join() === '103')

t('remap kunci finalSetup', JSON.stringify(remapKunci({ '101': { bestHeat: 2 }, '999': 1 }, { '101': '201' })) === JSON.stringify({ '201': { bestHeat: 2 }, '999': 1 }))

// susunAwal dgn tarikh & masa sedia ada + slot
const ada = susunAwal(
  [{ id: '201', noAcara: '201', tarikhAcara: hari[1], masa: '09:00' }, { id: '101', noAcara: '101', tarikhAcara: hari[0], masa: '10:00' }, { id: '102', noAcara: '102', tarikhAcara: hari[0], masa: '08:00' }],
  [{ id: 's', tarikhAcara: hari[0], masa: '09:00', perkara: 'Rehat' }], hari)
t('susun ikut hari & masa sedia ada', ada.map(i => i.id).join() === '102,s,101,201')


// Hari tanpa acara (rehearsal) + minit setiap acara + mula ikut hari
const tiga = ['2027-03-12', '2027-03-13', '2027-03-14']
const rh = [{ jenis: 'slot', id: 'r', hari: 0, minit: 90 }, { jenis: 'acara', id: 'a', hari: 1, minit: 15 }, { jenis: 'acara', id: 'b', hari: 1 }, { jenis: 'acara', id: 'c', hari: 2 }]
const pr = rancangNombor(rh, 3)
t('hari rehearsal dilangkau dalam nombor', pr.a === '101' && pr.b === '102' && pr.c === '201')
t('label hari: rehearsal = null', JSON.stringify(labelHari(rh, 3)) === JSON.stringify([null, 1, 2]))
const mr = kiraMasa(rh, tiga, ['08:00', '07:30', '07:30'], 10)
t('mula ikut hari + minit acara sendiri', mr.r.masa === '08:00' && mr.a.masa === '07:30' && mr.b.masa === '07:45' && mr.a.minit === 15 && mr.b.minit === 10)
t('acara tanpa masaJangka guna selang', susunAwal([{ id: '1', masaJangka: 12 }, { id: '2' }], [], tiga).map(i => i.minit ?? '-').join() === '12,-')
const sh = susunHariIkutTarikh(['2027-03-13', '2027-03-14', '2027-03-12'], ['07:30', '07:30', '08:00'],
  [{ jenis: 'acara', id: 'a', hari: 0 }, { jenis: 'slot', id: 'r', hari: 2 }, { jenis: 'acara', id: 'c', hari: 1 }])
t('susun hari ikut tarikh', sh.hariList.join() === '2027-03-12,2027-03-13,2027-03-14' && sh.mulaHari[0] === '08:00'
  && sh.items.map(i => i.id + i.hari).join() === 'r0,a1,c2')
const sama = ['2027-03-12', '2027-03-13']
t('susunan sama → objek asal', susunHariIkutTarikh(sama, ['a', 'b'], rh).hariList === sama)
t('tarikh kosong di hujung', susunHariIkutTarikh(['', '2027-03-12'], ['x', 'y'], []).hariList.join() === '2027-03-12,')

console.log(`${lulus}/${lulus + gagal} lulus`)
process.exit(gagal ? 1 : 0)
