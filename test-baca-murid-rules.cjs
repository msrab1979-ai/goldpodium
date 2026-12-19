/**
 * test-baca-murid-rules.cjs — F1 KAJIAN-ID-MURID.md (PDPA)
 *
 * Sahkan data peribadi murid (atlet + pendaftaran) TIDAK lagi boleh dibaca awam,
 * tetapi admin / superadmin / sesi PP / sesi pencatat tenant SAMA masih boleh.
 * Juga sahkan koleksi awam lain (heat, acara, kategori, medal_tally, tetapan deep path)
 * KEKAL terbuka — halaman awam tidak rosak.
 *
 * Jalan (emulator dengan firestore.rules SEBENAR):
 *   PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec --only firestore "node test-baca-murid-rules.cjs"
 */

const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing')
const fs = require('fs')

let testEnv
const K = 'kejohanan/K1'

async function setup() {
  testEnv = await initializeTestEnvironment({
    projectId: 'goldpodium-test-f1',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
  await testEnv.clearFirestore()
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    for (const s of ['A', 'B']) {
      const T = `tenants/skl_${s}`
      await db.doc(T).set({ namaSekolah: `Sekolah ${s}`, status: 'active' })
      await db.doc(`users/admin_${s}`).set({ role: 'admin', schoolId: `skl_${s}`, isAktif: true })
      await db.doc(`${T}/sekolah/KOD_${s}`).set({ namaSekolah: `SK ${s}` })
      await db.doc(`${T}/users/pencatat_${s}`).set({ role: 'pencatat', kodAkses: 'CATAT01', isAktif: true })
      await db.doc(`${T}/atlet/140101-11-0001`).set({ noKP: '140101-11-0001', nama: 'ALI', kodSekolah: `KOD_${s}` })
      await db.doc(`${T}/atlet/KOD_${s}-0001`).set({ atletId: `KOD_${s}-0001`, nama: 'ADAM', kodSekolah: `KOD_${s}` })
      await db.doc(`${T}/${K}`).set({ namaKejohanan: 'KEJ' })
      await db.doc(`${T}/${K}/pendaftaran/140101-11-0001`).set({ noKP: '140101-11-0001', kodSekolah: `KOD_${s}`, acaraIds: ['101'] })
      await db.doc(`${T}/${K}/heat/101-H1`).set({ aceraId: '101', peserta: [{ noBib: 'A001', namaAtlet: 'ALI' }] })
      await db.doc(`${T}/${K}/acara/101`).set({ namaAcara: '100M' })
      await db.doc(`${T}/${K}/kategori/L12`).set({ kod: 'L12' })
      await db.doc(`${T}/${K}/medal_tally/KOD_${s}_K1`).set({ emas: 1 })
      await db.doc(`${T}/${K}/tetapan/finalSetup`).set({ x: 1 })
      await db.doc(`${T}/pendaftaran_counter/atlet_KOD_${s}`).set({ lastNum: 1 })
      // Sesi PP + pencatat tenant ini (dicipta selepas PIN sah — lihat auth.js)
      await db.doc(`${T}/sessions/pp_${s}`).set({ role: 'pengurus', schoolId: `skl_${s}`, kodSekolah: `KOD_${s}` })
      await db.doc(`${T}/sessions/pc_${s}`).set({ role: 'pencatat', schoolId: `skl_${s}`, userDocId: `pencatat_${s}`, kodAkses: 'CATAT01' })
    }
    await db.doc('users/superadmin_1').set({ role: 'superadmin', isAktif: true })
  })
}

let lulus = 0, gagal = 0
async function cuba(label, jangkaBoleh, fn) {
  try {
    await (jangkaBoleh ? assertSucceeds(fn()) : assertFails(fn()))
    lulus++; console.log(`✅ ${label}`)
  } catch (e) { gagal++; console.log(`❌ ${label} — ${e.message.slice(0, 90)}`) }
}

async function ujian() {
  const awam   = testEnv.unauthenticatedContext().firestore()
  const anon   = testEnv.authenticatedContext('anon_tiada_sesi', { firebase: { sign_in_provider: 'anonymous' } }).firestore()
  const ppA    = testEnv.authenticatedContext('pp_A', { firebase: { sign_in_provider: 'anonymous' } }).firestore()
  const pcA    = testEnv.authenticatedContext('pc_A', { firebase: { sign_in_provider: 'anonymous' } }).firestore()
  const adminA = testEnv.authenticatedContext('admin_A').firestore()
  const superA = testEnv.authenticatedContext('superadmin_1', { email: 'msrab1979@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore()
  const A = 'tenants/skl_A', B = 'tenants/skl_B'

  console.log('\n— Awam (tanpa log masuk): data murid DITUTUP —')
  await cuba('awam: get atlet ber-KP', false, () => awam.doc(`${A}/atlet/140101-11-0001`).get())
  await cuba('awam: get atlet tanpa KP', false, () => awam.doc(`${A}/atlet/KOD_A-0001`).get())
  await cuba('awam: senarai atlet', false, () => awam.collection(`${A}/atlet`).get())
  await cuba('awam: get pendaftaran', false, () => awam.doc(`${A}/${K}/pendaftaran/140101-11-0001`).get())
  await cuba('awam: senarai pendaftaran (catch-all ditutup)', false, () => awam.collection(`${A}/${K}/pendaftaran`).get())
  await cuba('awam: query pendaftaran where noKP', false, () => awam.collection(`${A}/${K}/pendaftaran`).where('noKP', '==', '140101-11-0001').get())
  await cuba('anon tanpa sesi: get atlet', false, () => anon.doc(`${A}/atlet/140101-11-0001`).get())
  await cuba('anon tanpa sesi: senarai pendaftaran', false, () => anon.collection(`${A}/${K}/pendaftaran`).get())

  console.log('\n— Pengguna sah tenant SAMA: BOLEH —')
  await cuba('PP A: senarai atlet ikut kodSekolah', true, () => ppA.collection(`${A}/atlet`).where('kodSekolah', '==', 'KOD_A').get())
  await cuba('PP A: get atlet tanpa KP (tempahIdMurid semak wujud)', true, () => ppA.doc(`${A}/atlet/KOD_A-0002`).get())
  await cuba('PP A: senarai pendaftaran', true, () => ppA.collection(`${A}/${K}/pendaftaran`).get())
  await cuba('PP A: query pendaftaran where atletId', true, () => ppA.collection(`${A}/${K}/pendaftaran`).where('atletId', '==', 'KOD_A-0001').get())
  await cuba('PP A: kiraan atlet (getCountFromServer setara)', true, () => ppA.collection(`${A}/atlet`).get())
  await cuba('PP A: tulis pendaftaran (tidak berubah)', true, () => ppA.doc(`${A}/${K}/pendaftaran/KOD_A-0001`).set({ atletId: 'KOD_A-0001', kodSekolah: 'KOD_A', acaraIds: ['101'] }))
  await cuba('Pencatat A: senarai pendaftaran (StartList/kelas)', true, () => pcA.collection(`${A}/${K}/pendaftaran`).get())
  await cuba('Pencatat A: senarai atlet (PencatatHome kiraan)', true, () => pcA.collection(`${A}/atlet`).get())
  await cuba('Admin A: senarai atlet', true, () => adminA.collection(`${A}/atlet`).get())
  await cuba('Admin A: senarai pendaftaran', true, () => adminA.collection(`${A}/${K}/pendaftaran`).get())
  await cuba('Superadmin: atlet tenant A', true, () => superA.collection(`${A}/atlet`).get())
  await cuba('Superadmin: pendaftaran tenant B', true, () => superA.collection(`${B}/${K}/pendaftaran`).get())

  console.log('\n— Silang tenant: DITOLAK —')
  await cuba('PP A → atlet tenant B', false, () => ppA.collection(`${B}/atlet`).get())
  await cuba('PP A → pendaftaran tenant B', false, () => ppA.collection(`${B}/${K}/pendaftaran`).get())
  await cuba('Pencatat A → pendaftaran tenant B', false, () => pcA.doc(`${B}/${K}/pendaftaran/140101-11-0001`).get())
  await cuba('Admin A → atlet tenant B', false, () => adminA.collection(`${B}/atlet`).get())

  console.log('\n— Koleksi awam lain: KEKAL TERBUKA (halaman awam tidak rosak) —')
  await cuba('awam: heat', true, () => awam.collection(`${A}/${K}/heat`).get())
  await cuba('awam: acara', true, () => awam.collection(`${A}/${K}/acara`).get())
  await cuba('awam: kategori', true, () => awam.collection(`${A}/${K}/kategori`).get())
  await cuba('awam: medal_tally', true, () => awam.collection(`${A}/${K}/medal_tally`).get())
  await cuba('awam: kejohanan/K1/tetapan/finalSetup (catch-all)', true, () => awam.doc(`${A}/${K}/tetapan/finalSetup`).get())
  await cuba('awam: doc kejohanan', true, () => awam.doc(`${A}/${K}`).get())
  await cuba('awam: sekolah', true, () => awam.collection(`${A}/sekolah`).get())
  await cuba('awam: pendaftaran_counter (tiada data peribadi)', true, () => awam.doc(`${A}/pendaftaran_counter/atlet_KOD_A`).get())
}

;(async () => {
  await setup()
  try { await ujian() } finally { await testEnv.cleanup() }
  console.log(`\n${gagal ? '❌ ADA GAGAL' : '🎉 SEMUA LULUS'} — ${lulus} lulus, ${gagal} gagal`)
  process.exit(gagal ? 1 : 0)
})()
