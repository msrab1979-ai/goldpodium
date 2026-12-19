/**
 * test-terus-final-auto-e2e.mjs — Jana Heat acara SARINGAN bila peserta ≤ lorong
 * → Jadikan Terus Final (utils/terusFinalAuto.js) di emulator.
 *
 * Jalan (rules TERBUKA sementara, config di luar repo):
 *   PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec --only firestore \
 *     --config <dir>/firebase.json "node --import ./register-loader.mjs test-terus-final-auto-e2e.mjs"
 */
import { connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, collection, writeBatch } from 'firebase/firestore'
import { db } from './src/firebase/config.js'
import { perluTerusFinal, cariAnakRantaian, semakRantaianTerusFinal, tambahTerusFinalKeBatch } from './src/utils/terusFinalAuto.js'

let pass = 0, fail = 0
const ok = (n, c, nota = '') => { c ? (pass++, console.log('  ✅', n)) : (fail++, console.log('  ❌', n, nota)) }
try { connectFirestoreEmulator(db, '127.0.0.1', 8080) } catch { /* sudah */ }

const SID = 'skl_ujian_tf', KEJ = 'KEJ-UJIAN-TF'
const base = `tenants/${SID}/kejohanan/${KEJ}`
const A = (id, d) => setDoc(doc(db, `${base}/acara`, id), { noAcara: id, aceraId: id, namaAcara: '100M', jenisAcara: 'larian_lorong', bilanganLorong: 8, ...d })

console.log('\n1. perluTerusFinal (logik tulen)')
ok('SF 7 peserta, 8 lorong → perlu', perluTerusFinal({ peringkat: 'saringan_sf' }, 7, 8))
ok('QF 8 peserta → perlu (sempadan)', perluTerusFinal({ peringkat: 'saringan_qf' }, 8, 8))
ok('SF 9 peserta → tidak', !perluTerusFinal({ peringkat: 'saringan_sf' }, 9, 8))
ok('0 peserta → tidak', !perluTerusFinal({ peringkat: 'saringan_sf' }, 0, 8))
ok('Acara akhir → tidak', !perluTerusFinal({ peringkat: 'akhir' }, 5, 8))
ok('separuh_akhir → tidak (dijana auto)', !perluTerusFinal({ peringkat: 'separuh_akhir' }, 5, 8))
ok('Padang saringan → tidak', !perluTerusFinal({ peringkat: 'saringan_sf', jenisAcara: 'padang_lompat' }, 5, 8))
ok('Lorong 6 · 6 peserta → perlu', perluTerusFinal({ peringkat: 'saringan_sf' }, 6, '6'))
ok('Lorong 6 · 7 peserta → tidak', !perluTerusFinal({ peringkat: 'saringan_sf' }, 7, 6))

console.log('\n2. cariAnakRantaian')
const list = [
  { id: '101', peringkat: 'saringan_qf' }, { id: '101S', parentAcaraId: '101' }, { id: '101F', parentAcaraId: '101S' },
  { id: '102', peringkat: 'saringan_sf', finalDijanaKe: '120' }, { id: '120' },
  { id: '103' },
]
ok('QF → SF + Final', cariAnakRantaian(list[0], list).map(a => a.id).join() === '101S,101F')
ok('finalDijanaKe diikut', cariAnakRantaian(list[3], list).map(a => a.id).join() === '120')
ok('Tiada anak → []', cariAnakRantaian(list[5], list).length === 0)

console.log('\n3. SF + Final kosong → Terus Final + Final dipadam')
await A('201', { peringkat: 'saringan_sf' })
await A('201F', { peringkat: 'akhir', parentAcaraId: '201', masa: '10:30', tarikhAcara: '2027-01-10' })
await A('299', { peringkat: 'akhir' }) // acara lain — tak boleh disentuh
let r = await semakRantaianTerusFinal(SID, KEJ, { id: '201', aceraId: '201', peringkat: 'saringan_sf' })
ok('Rantaian = [201F] kosong', r.anak.length === 1 && r.anak[0].id === '201F' && r.semuaKosong)
let b = writeBatch(db)
b.set(doc(db, `${base}/heat`, '201-F1'), { heatId: '201-F1', aceraId: '201', fasa: 'final', noHeat: 1, peserta: [] })
let tf = tambahTerusFinalKeBatch(b, SID, KEJ, { id: '201', aceraId: '201', peringkat: 'saringan_sf' }, r)
await b.commit()
let ac = (await getDoc(doc(db, `${base}/acara`, '201'))).data()
ok('peringkat → akhir', ac.peringkat === 'akhir')
ok('terusFinalAuto + peringkatAsal', ac.terusFinalAuto === true && ac.peringkatAsal === 'saringan_sf')
ok('finalDibatalkan dicatat (no + masa)', ac.finalDibatalkan?.[0]?.noAcara === '201F' && ac.finalDibatalkan[0].masa === '10:30')
ok('201F dipadam', !(await getDoc(doc(db, `${base}/acara`, '201F'))).exists())
ok('Acara lain 299 kekal', (await getDoc(doc(db, `${base}/acara`, '299'))).exists())
ok('Heat 201-F1 ditulis serentak (atomik)', (await getDoc(doc(db, `${base}/heat`, '201-F1'))).exists())
ok('tempatan padan doc', tf.padam && tf.tempatan.peringkat === 'akhir' && tf.anakIds.join() === '201F')
// Formula grantMedal pencatat/admin: !isSaringan && fasa final
const isSaringan = ['saringan_qf', 'saringan_sf', 'separuh_akhir'].includes(ac.peringkat)
ok('grantMedal kini TRUE', !isSaringan && (await getDoc(doc(db, `${base}/heat`, '201-F1'))).data().fasa === 'final')

console.log('\n4. QF → SF → Final: Final ada pendaftaran → TIDAK dipadam, peringkat tetap ditukar')
await A('301', { peringkat: 'saringan_qf' })
await A('301S', { peringkat: 'separuh_akhir', parentAcaraId: '301' })
await A('301F', { peringkat: 'akhir', parentAcaraId: '301S' })
await setDoc(doc(db, `${base}/pendaftaran`, 'p1'), { acaraIds: ['301F'], kodSekolah: 'SKA' })
r = await semakRantaianTerusFinal(SID, KEJ, { id: '301', aceraId: '301', peringkat: 'saringan_qf' })
ok('Rantaian 2 acara, tidak semua kosong', r.anak.length === 2 && !r.semuaKosong)
b = writeBatch(db); tf = tambahTerusFinalKeBatch(b, SID, KEJ, { id: '301', aceraId: '301', peringkat: 'saringan_qf' }, r); await b.commit()
ac = (await getDoc(doc(db, `${base}/acara`, '301'))).data()
ok('301 → akhir', ac.peringkat === 'akhir' && ac.terusFinalAuto)
ok('Tiada finalDibatalkan', !ac.finalDibatalkan)
ok('301S + 301F kekal', (await getDoc(doc(db, `${base}/acara`, '301S'))).exists() && (await getDoc(doc(db, `${base}/acara`, '301F'))).exists())
ok('tf.padam false, anakIds kosong', !tf.padam && tf.anakIds.length === 0)

console.log('\n5. Final anak ada heat (field acaraId lama) → TIDAK dipadam')
await A('401', { peringkat: 'saringan_sf' })
await A('401F', { peringkat: 'akhir', parentAcaraId: '401' })
await setDoc(doc(db, `${base}/heat`, '401F-F1'), { acaraId: '401F', fasa: 'final' })
r = await semakRantaianTerusFinal(SID, KEJ, { id: '401', aceraId: '401', peringkat: 'saringan_sf' })
ok('401F dikesan ada data', r.anak.length === 1 && !r.semuaKosong)

console.log('\n6. Tiada anak, acaraList sedia (Jana Semua)')
await A('501', { peringkat: 'saringan_sf' })
const semua = (await getDocs(collection(db, `${base}/acara`))).docs.map(d => ({ ...d.data(), id: d.id }))
r = await semakRantaianTerusFinal(SID, KEJ, { id: '501', aceraId: '501', peringkat: 'saringan_sf' }, semua)
ok('anak [] → semuaKosong true, padam false', r.anak.length === 0 && r.semuaKosong)
b = writeBatch(db); tf = tambahTerusFinalKeBatch(b, SID, KEJ, { id: '501', aceraId: '501', peringkat: 'saringan_sf' }, r); await b.commit()
ac = (await getDoc(doc(db, `${base}/acara`, '501'))).data()
ok('501 → akhir tanpa finalDibatalkan', ac.peringkat === 'akhir' && !ac.finalDibatalkan && !tf.padam)

console.log(`\n${pass}/${pass + fail} lulus`)
process.exit(fail ? 1 : 0)
