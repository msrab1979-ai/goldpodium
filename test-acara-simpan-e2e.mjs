/**
 * test-acara-simpan-e2e.mjs — Pembina Acara (P2) + Susun Jadual (P3) di emulator.
 * Cipta acara sebenar → simpan jadual + renombor → semak parent/finalSetup/slot sync.
 *
 * Jalan (rules TERBUKA sementara, config di luar repo):
 *   PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec --only firestore \
 *     --config <dir>/firebase.json "node --import ./register-loader.mjs test-acara-simpan-e2e.mjs"
 */
import { connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, collection } from 'firebase/firestore'
import { db } from './src/firebase/config.js'
import { ciptaAcaraPembina, simpanJadual } from './src/utils/acaraSimpan.js'
import { kumpulanKategori, binaDocAcara } from './src/utils/pembinaAcaraUtils.js'
import { susunAwal, kiraMasa, rancangNombor } from './src/utils/jadualUtils.js'
import { selectFinalists } from './src/utils/finalistUtils.js'

let pass = 0, fail = 0
const ok = (n, c, nota = '') => { c ? (pass++, console.log('  ✅', n)) : (fail++, console.log('  ❌', n, nota)) }
try { connectFirestoreEmulator(db, '127.0.0.1', 8080) } catch { /* sudah */ }

const SID = 'skl_ujian_pembina', KEJ = 'KEJ-UJIAN-PEMBINA'
const base = `tenants/${SID}/kejohanan/${KEJ}`
const kategori = [12, 11].flatMap(u => ['L', 'P'].map(j => ({ kod: `${j}${u}`, label: `${j}-THN${u - 6}`, umurHad: u, jenisSekolah: 'RUMAH SUKAN' })))
for (const k of kategori) await setDoc(doc(db, `${base}/kategori`, k.kod), k)

console.log('\n1. Cipta acara (Pembina)')
const kumpulan = kumpulanKategori(kategori)
const docs = binaDocAcara({
  kumpulan, had: { atlet: 3, pasukan: 1, saiz: 4, simpanan: 2 }, kejDefaultLorong: 8,
  baris: [
    { nama: '100M', corak: 'sf', tanda: ['12', '11'] },
    { nama: 'Lompat Jauh', corak: 'tf', tanda: ['12'] },
    { nama: '200M', corak: 'qf', tanda: ['12'] },
  ],
  sendiri: [{ nama: '4 x 100M Campuran', jantina: 'C', kumpulan: ['12', '11'], corak: 'tf', kuotaJantina: { L: 2, P: 2 } }],
})
await ciptaAcaraPembina({ schoolId: SID, kejId: KEJ, docs, kategoriList: kategori, templatKey: 'SR', namaTemplat: ['100M', 'Lompat Jauh', '200M'],
  hadKategori: { hadAcaraIndividu: 3, hadAcaraBeregu: 2, saizPasukan: 4, simpananPasukan: 2 } })
let acara = (await getDocs(collection(db, `${base}/acara`))).docs.map(d => ({ id: d.id, ...d.data() }))
ok(`${docs.length} acara dicipta`, acara.length === docs.length)
const kat = (await getDoc(doc(db, `${base}/kategori`, 'P11'))).data()
ok('had ditulis ke kategori (merge, label kekal)', kat.hadAcaraBeregu === 2 && kat.simpananPasukan === 2 && kat.label === 'P-THN5')
ok('finalSetup.autoStandard dihidupkan', (await getDoc(doc(db, `${base}/tetapan`, 'finalSetup'))).data().autoStandard === true)
ok('templat diingat', (await getDoc(doc(db, `tenants/${SID}/tetapan`, 'templatAcara'))).data().SR.length === 3)
let gagalDua = false
try { await ciptaAcaraPembina({ schoolId: SID, kejId: KEJ, docs, kategoriList: [], hadKategori: {} }) } catch { gagalDua = true }
ok('cipta kali kedua ditolak (tiada duplikat)', gagalDua && (await getDocs(collection(db, `${base}/acara`))).size === docs.length)

console.log('\n2. Tetapan Final + slot sebelum susun')
const saringan100 = acara.find(a => a.namaAcaraPendek === '100M' && a.kategoriKod === 'L12')
const sf200 = acara.find(a => a.peringkat === 'separuh_akhir')
await setDoc(doc(db, `${base}/tetapan`, 'finalSetup'), {
  autoStandard: true,
  overrideByAcara: { [saringan100.id]: { bestHeat: 3, bestTime: 2 } },
  separuhKeAkhirByAcara: { [sf200.id]: { bestHeat: 2, bestTime: 2 } },
})
await setDoc(doc(db, `${base}/jadualKhas`, 'lama1'), { tarikhAcara: '2027-03-13', masa: '07:00', perkara: 'Perasmian', jenis: 'perasmian' })

console.log('\n3. Susun jadual 2 hari + renombor')
const hari = ['2027-03-13', '2027-03-14']
const slots = (await getDocs(collection(db, `${base}/jadualKhas`))).docs.map(d => ({ id: d.id, ...d.data() }))
let items = susunAwal(acara, slots, hari)
// pindah semua Final anak ke hari 2, tambah rehat baru di hari 1
items = items.map(i => (i.jenis === 'acara' && acara.find(a => a.id === i.id)?.parentAcaraId ? { ...i, hari: 1 } : i))
items.push({ jenis: 'slot', id: 'baru1', hari: 0, perkara: 'Rehat', slotJenis: 'rehat', minit: 20 })
const masaMap = kiraMasa(items, hari, '08:00', 10)
const peta = rancangNombor(items, 2)
await simpanJadual({ schoolId: SID, kejId: KEJ, items, masaMap, peta, slotPadam: [] })

acara = (await getDocs(collection(db, `${base}/acara`))).docs.map(d => ({ id: d.id, ...d.data() }))
const ids = new Set(acara.map(a => a.id))
ok('bilangan acara kekal', acara.length === docs.length)
ok('id = noAcara = aceraId', acara.every(a => a.id === a.noAcara && a.id === a.aceraId))
ok('hari 1 = 1xx, hari 2 = 2xx', acara.every(a => (a.tarikhAcara === hari[0]) === a.id.startsWith('1')))
ok('semua parentAcaraId wujud', acara.filter(a => a.parentAcaraId).every(a => ids.has(a.parentAcaraId)))
ok('final 100M L12 masih anak saringan 100M L12', (() => {
  const s = acara.find(a => a.namaAcaraPendek === '100M' && a.kategoriKod === 'L12' && a.peringkat === 'saringan_sf')
  return acara.some(a => a.parentAcaraId === s.id && a.peringkat === 'akhir' && a.kategoriKod === 'L12')
})())
ok('rantaian QF→SF→Final kekal', (() => {
  const qf = acara.find(a => a.peringkat === 'saringan_qf'), sf = acara.find(a => a.peringkat === 'separuh_akhir')
  return sf.parentAcaraId === qf.id && acara.some(a => a.parentAcaraId === sf.id && a.peringkat === 'akhir')
})())
// slot perasmian lama (tiada minit → 20) di 08:00, acara pertama 08:20, kemudian setiap 10 minit
const masaH1 = acara.filter(a => a.tarikhAcara === hari[0]).map(a => a.masa).sort()
ok('masa berturutan selepas slot + masaJangka', masaH1[0] === '08:20' && masaH1[1] === '08:30' && acara.every(a => a.masaJangka === 10), masaH1.join(','))

const fs = (await getDoc(doc(db, `${base}/tetapan`, 'finalSetup'))).data()
const s100baru = peta[saringan100.id], sfBaru = peta[sf200.id]
ok('finalSetup overrideByAcara ikut nombor baharu', fs.overrideByAcara[s100baru]?.bestHeat === 3 && !fs.overrideByAcara[saringan100.id] || saringan100.id === s100baru)
ok('finalSetup separuhKeAkhir (kunci SF) ikut nombor baharu', fs.separuhKeAkhirByAcara[sfBaru]?.bestHeat === 2)
ok('selectFinalists baca tetapan baharu (3 heat × 3 + 2 = 11)', (() => {
  const a = acara.find(x => x.id === s100baru)
  const heats = [1, 2, 3].map(n => ({ fasa: 'heat', noHeat: n, statusKeputusan: 'rasmi',
    peserta: [1, 2, 3, 4].map(r => ({ noBib: `${n}${r}`, keputusan: 10 + r + n / 10, rankDalamHeat: r, status: 'selesai' })) }))
  const f = selectFinalists(heats, a, { overrideByAcara: fs.overrideByAcara })
  return (Array.isArray(f) ? f : f.finalists || []).length === 11
})())

const slotsBaru = (await getDocs(collection(db, `${base}/jadualKhas`))).docs.map(d => d.data())
ok('slot lama dikemas kini + slot baru dicipta', slotsBaru.length === 2 && slotsBaru.some(s => s.perkara === 'Rehat' && s.minit === 20 && s.tarikhAcara === hari[0]))

console.log('\n4. Selepas ada pendaftaran: nombor DIKUNCI')
await setDoc(doc(db, `${base}/pendaftaran`, 'p1'), { noKP: 'x', acaraIds: [acara[0].id] })
const items2 = susunAwal(acara, [], hari)
let ditolak = false
try { await simpanJadual({ schoolId: SID, kejId: KEJ, items: items2, masaMap: kiraMasa(items2, hari, '09:00', 15), peta: { [items2[0].id]: '999' } }) } catch { ditolak = true }
ok('renombor ditolak bila ada pendaftaran', ditolak && (await getDoc(doc(db, `${base}/acara`, items2[0].id))).exists())
await simpanJadual({ schoolId: SID, kejId: KEJ, items: items2, masaMap: kiraMasa(items2, hari, '09:00', 15), peta: null })
ok('masa masih boleh diubah tanpa tukar nombor', (await getDoc(doc(db, `${base}/acara`, items2[0].id))).data().masa === '09:00')

console.log(`\n${pass}/${pass + fail} lulus`)
process.exit(fail ? 1 : 0)
