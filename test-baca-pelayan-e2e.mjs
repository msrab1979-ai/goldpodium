/**
 * test-baca-pelayan-e2e.mjs — bacaan luar talian (internet padang lemah).
 *
 * Luar talian, `getDocs` TIDAK gagal — ia pulang cache tempatan (kosong/separuh).
 * Ujian ini sahkan `getDocsPelayan` / `pastiPelayan` (utils/bacaPelayan.js) menukar
 * keadaan itu jadi ralat jelas, dan gate/rollback SEBENAR gagal (bukan lulus senyap):
 *   - semakBibBertindih  — dulu pulang [] → BIB tindih tidak dikesan
 *   - validasiPendaftaran — dulu had dikira dari cache kosong → lulus
 *   - rollbackPostRasmi   — dulu contrib medal_tally tak dijumpai → pingat lama kekal
 *   - selarasIndeksKodAkses — cache kosong → beratur PADAM semua indeks login pencatat
 *
 * Jalan (rules terbuka, config di luar repo):
 *   PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec --only firestore \
 *     --config <firebase.json rules terbuka> "node --import ./register-loader.mjs test-baca-pelayan-e2e.mjs"
 */
import { connectFirestoreEmulator, doc, setDoc, getDoc, collection, getDocs, disableNetwork, enableNetwork } from 'firebase/firestore'
import { db } from './src/firebase/config.js'
import { getDocsPelayan, pastiPelayan, luarTalian, MESEJ_LUAR_TALIAN } from './src/utils/bacaPelayan.js'
import { semakBibBertindih } from './src/utils/bibTempah.js'
import { validasiPendaftaran } from './src/utils/validasiPendaftaran.js'
import { rollbackPostRasmi } from './src/utils/postRasmiUtils.js'
import { selarasIndeksKodAkses } from './src/utils/kodAksesIndex.js'

let pass = 0, fail = 0
function ok(nama, cond, nota = '') {
  if (cond) { pass++; console.log('  ✅', nama) }
  else { fail++; console.log('  ❌', nama, nota ? `— ${nota}` : '') }
}
async function ralatDari(fn) {
  try { const r = await fn(); return { r } } catch (e) { return { e } }
}

try { connectFirestoreEmulator(db, '127.0.0.1', 8080) } catch { /* sudah tersambung */ }

const S = 't_offline', K = 'KEJ1'
const kej = (...p) => doc(db, 'tenants', S, 'kejohanan', K, ...p)

console.log('\n── Seed')
await setDoc(doc(db, 'tenants', S, 'atlet', 'A1'), { noBib: 'SKA001', kodSekolah: 'SKA', nama: 'X' })
await setDoc(kej('acara', '101'), { namaAcara: '100M', jenisAcara: 'lorong', kategoriKod: 'L12', jantina: 'L', isIndividu: true })
await setDoc(kej('kategori', 'L12'), { kod: 'L12', umurHad: 12, hadAcaraIndividu: 1, hadAcaraBeregu: 1 })
await setDoc(kej('acara', '102'), { namaAcara: '200M', jenisAcara: 'lorong', kategoriKod: 'L12', jantina: 'L', isIndividu: true })
await setDoc(kej('pendaftaran', 'SKA-0001'), { atletId: 'SKA-0001', kodSekolah: 'SKA', acaraIds: ['101'], noBib: 'SKA002' })
await setDoc(doc(db, 'tenants', S, 'kodAkses', 'CATAT01'), { userDocId: 'u1', nama: 'P', role: 'pencatat', isAktif: true })
await setDoc(kej('medal_tally', 'SKA'), { emas: 1, jumlahPingat: 1, 'contrib_101-H1_SKA002': { pingat: 'emas', kategoriKod: 'L12', jantina: 'L' } })

console.log('\n── Dalam talian')
const sOn = await getDocsPelayan(collection(db, 'tenants', S, 'atlet'))
ok('getDocsPelayan pulang data', sOn.size === 1)
ok('pastiPelayan lulus snapshot pelayan', pastiPelayan(await getDocs(collection(db, 'tenants', S, 'atlet'))).size === 1)
const tindihOn = await semakBibBertindih(S, ['SKA001'])
ok('semakBibBertindih kesan BIB tindih', tindihOn.length === 1)
// Cache acara 102 (getDoc) — supaya validasi offline sampai ke bacaan senarai, bukan gagal di getDoc
await getDoc(kej('acara', '102'))

console.log('\n── Luar talian (disableNetwork)')
await disableNetwork(db)

const mentah = await getDocs(collection(db, 'tenants', S, 'kejohanan', K, 'heat'))
ok('BUKTI masalah: getDocs mentah pulang cache kosong tanpa ralat', mentah.empty && mentah.metadata.fromCache)

const g = await ralatDari(() => getDocsPelayan(collection(db, 'tenants', S, 'atlet')))
ok('getDocsPelayan gagal dgn code unavailable', luarTalian(g.e), g.e?.code)
ok('mesej Melayu luar talian', g.e?.message === MESEJ_LUAR_TALIAN)

const p = await ralatDari(async () => pastiPelayan(await getDocs(collection(db, 'tenants', S, 'kejohanan', K, 'acara'))))
ok('pastiPelayan tolak snapshot cache', luarTalian(p.e))

const b = await ralatDari(() => semakBibBertindih(S, ['SKA001']))
ok('semakBibBertindih gagal (bukan [] senyap)', luarTalian(b.e), JSON.stringify(b.r))

const v = await ralatDari(() => validasiPendaftaran({
  schoolId: S, atletId: 'SKA-0001', tarikhLahir: '2014-03-01', jantina: 'L', kodSekolah: 'SKA',
  kejohananId: K, aceraId: '102', kategoriId: 'L12', jenisAcara: 'lorong', tahunKejohanan: 2026,
}))
ok('validasiPendaftaran gagal (bukan lulus dari cache kosong)', !!v.e && !v.r?.valid, v.e?.message || JSON.stringify(v.r))

const rb = await ralatDari(() => rollbackPostRasmi(db, { id: '101-H1', peserta: [] }, { id: '101', jantina: 'L' }, K, { schoolId: S, grantMedal: true }))
ok('rollbackPostRasmi gagal (bukan langkau contrib senyap)', luarTalian(rb.e), rb.e?.message)

const ix = await ralatDari(() => selarasIndeksKodAkses(S, []))
ok('selarasIndeksKodAkses gagal (bukan beratur padam indeks)', luarTalian(ix.e), JSON.stringify(ix.r))

await enableNetwork(db)
console.log('\n── Kembali dalam talian')
ok('getDocsPelayan berfungsi semula', (await getDocsPelayan(collection(db, 'tenants', S, 'atlet'))).size === 1)
const vOn = await validasiPendaftaran({
  schoolId: S, atletId: 'SKA-0001', tarikhLahir: '2014-03-01', jantina: 'L', kodSekolah: 'SKA',
  kejohananId: K, aceraId: '102', kategoriId: 'L12', jenisAcara: 'lorong', tahunKejohanan: 2026,
})
ok('validasiPendaftaran dalam talian: had individu 1 dikuatkuasa', vOn.valid === false && vOn.gate === 'GATE1', JSON.stringify(vOn))
await rollbackPostRasmi(db, { id: '101-H1', peserta: [] }, { id: '101', jantina: 'L' }, K, { schoolId: S, grantMedal: true })
const t = (await getDoc(kej('medal_tally', 'SKA'))).data()
ok('rollback dalam talian padam contrib + tolak pingat', !t['contrib_101-H1_SKA002'] && t.emas === 0, JSON.stringify(t))

ok('indeks kodAkses masih wujud selepas kembali dalam talian', (await getDoc(doc(db, 'tenants', S, 'kodAkses', 'CATAT01'))).exists())

console.log(`\n${pass} lulus, ${fail} gagal`)
process.exit(fail ? 1 : 0)
