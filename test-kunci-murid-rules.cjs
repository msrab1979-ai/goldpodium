/**
 * Ujian rules — Kunci Murid Selepas Jana (utils/kunciMurid.js).
 * Jalan: PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec --only firestore "node test-kunci-murid-rules.cjs"
 */
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing')
const fs = require('fs')

let lulus = 0, gagal = 0
async function ok(label, p) {
  try { await p; lulus++; console.log('✅', label) } catch (e) { gagal++; console.log('❌', label, '—', e.message) }
}
const P = 'tenants/skl_A/kejohanan/k1/pendaftaran'

;(async () => {
  const env = await initializeTestEnvironment({
    projectId: 'goldpodium-kunci',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore()
    await db.doc('users/admin_A').set({ role: 'admin', schoolId: 'skl_A' })
    await db.doc('tenants/skl_A').set({ slug: 'a' })
    await db.doc('tenants/skl_A/sekolah/SKA').set({ namaSekolah: 'SK A' })
    await db.doc('tenants/skl_A/pinPP/SKA').set({ pinHash: 'x' })
    await db.doc('tenants/skl_A/sessions/pp1').set({ role: 'pengurus', schoolId: 'skl_A', kodSekolah: 'SKA', pinHash: 'x' })
    // Ali: 101 dikunci (heat dijana), 102 terbuka
    await db.doc(`${P}/ALI`).set({ atletId: 'ALI', namaAtlet: 'ALI', noBib: 'A001', kodSekolah: 'SKA', acaraIds: ['101', '102'], acaraKunci: ['101'] })
    await db.doc('tenants/skl_A/atlet/ALI').set({ atletId: 'ALI', nama: 'ALI', jantina: 'L', noBib: 'A001', kelas: '4 UNTEL', dikunci: true })
    // Abu: tiada kunci
    await db.doc(`${P}/ABU`).set({ atletId: 'ABU', namaAtlet: 'ABU', noBib: 'A002', kodSekolah: 'SKA', acaraIds: ['102'] })
    await db.doc('tenants/skl_A/atlet/ABU').set({ atletId: 'ABU', nama: 'ABU', jantina: 'L', noBib: 'A002' })
  })
  const pp = env.authenticatedContext('pp1', { firebase: { sign_in_provider: 'anonymous' } }).firestore()
  const admin = env.authenticatedContext('admin_A').firestore()

  console.log('— PP: pendaftaran berkunci')
  await ok('PP TIDAK boleh buang acara berkunci (101)', assertFails(pp.doc(`${P}/ALI`).update({ acaraIds: ['102'] })))
  await ok('PP boleh buang acara TERBUKA (102), 101 kekal', assertSucceeds(pp.doc(`${P}/ALI`).update({ acaraIds: ['101'] })))
  await ok('PP boleh tambah acara terbuka (103)', assertSucceeds(pp.doc(`${P}/ALI`).update({ acaraIds: ['101', '103'] })))
  await ok('PP TIDAK boleh kosongkan acaraKunci', assertFails(pp.doc(`${P}/ALI`).update({ acaraKunci: [] })))
  await ok('PP TIDAK boleh tambah acaraKunci sendiri', assertFails(pp.doc(`${P}/ABU`).update({ acaraKunci: ['102'] })))
  await ok('PP TIDAK boleh padam pendaftaran berkunci', assertFails(pp.doc(`${P}/ALI`).delete()))
  await ok('PP TIDAK boleh tukar BIB pendaftaran berkunci', assertFails(pp.doc(`${P}/ALI`).update({ noBib: 'A099' })))
  await ok('PP TIDAK boleh tukar nama pendaftaran berkunci', assertFails(pp.doc(`${P}/ALI`).update({ namaAtlet: 'ALIF' })))
  await ok('PP boleh ubah kelas pendaftaran berkunci', assertSucceeds(pp.doc(`${P}/ALI`).update({ kelas: '4 LILI' })))
  await ok('PP TIDAK boleh cipta pendaftaran dengan acaraKunci', assertFails(pp.doc(`${P}/BARU`).set({ acaraIds: ['101'], acaraKunci: ['101'] })))
  await ok('PP boleh cipta pendaftaran biasa', assertSucceeds(pp.doc(`${P}/BARU2`).set({ acaraIds: ['102'], kodSekolah: 'SKA' })))
  await ok('PP TIDAK boleh tulis pendaftaran ikut laluan catch-all (subkoleksi bersarang)',
    assertFails(pp.doc(`${P}/ALI/x/y`).set({ a: 1 })))

  console.log('— PP: pendaftaran tanpa kunci')
  await ok('PP boleh buang acara murid tanpa kunci', assertSucceeds(pp.doc(`${P}/ABU`).update({ acaraIds: [] })))
  await ok('PP boleh padam pendaftaran tanpa kunci', assertSucceeds(pp.doc(`${P}/ABU`).delete()))

  console.log('— PP: atlet berkunci')
  await ok('PP TIDAK boleh tukar nama atlet berkunci', assertFails(pp.doc('tenants/skl_A/atlet/ALI').update({ nama: 'ALIF' })))
  await ok('PP TIDAK boleh tukar jantina atlet berkunci', assertFails(pp.doc('tenants/skl_A/atlet/ALI').update({ jantina: 'P' })))
  await ok('PP TIDAK boleh tukar BIB atlet berkunci', assertFails(pp.doc('tenants/skl_A/atlet/ALI').update({ noBib: 'A099' })))
  await ok('PP boleh ubah kelas atlet berkunci', assertSucceeds(pp.doc('tenants/skl_A/atlet/ALI').update({ kelas: '4 LILI' })))
  await ok('PP boleh simpan semula nilai SAMA (setDoc merge)', assertSucceeds(pp.doc('tenants/skl_A/atlet/ALI').set({ nama: 'ALI', jantina: 'L' }, { merge: true })))
  await ok('PP TIDAK boleh buka kunci atlet', assertFails(pp.doc('tenants/skl_A/atlet/ALI').update({ dikunci: false })))
  await ok('PP TIDAK boleh padam atlet berkunci', assertFails(pp.doc('tenants/skl_A/atlet/ALI').delete()))
  await ok('PP boleh tukar nama atlet TANPA kunci', assertSucceeds(pp.doc('tenants/skl_A/atlet/ABU').update({ nama: 'ABU BAKAR' })))
  await ok('PP boleh padam atlet TANPA kunci', assertSucceeds(pp.doc('tenants/skl_A/atlet/ABU').delete()))
  await ok('PP TIDAK boleh cipta atlet dikunci', assertFails(pp.doc('tenants/skl_A/atlet/X').set({ nama: 'X', dikunci: true })))

  console.log('— Senarai Kelas (tetapan/kelas)')
  await ok('PP TIDAK boleh ubah senarai kelas', assertFails(pp.doc('tenants/skl_A/tetapan/kelas').set({ senarai: ['1 X'] })))
  await ok('Admin boleh simpan senarai kelas', assertSucceeds(admin.doc('tenants/skl_A/tetapan/kelas').set({ senarai: ['1 UNTEL'] })))
  await ok('PP masih boleh tulis tetapan lain (tiada regresi)', assertSucceeds(pp.doc('tenants/skl_A/tetapan/lain').set({ a: 1 })))
  await ok('Awam boleh baca senarai kelas', assertSucceeds(env.unauthenticatedContext().firestore().doc('tenants/skl_A/tetapan/kelas').get()))

  console.log('— Admin bebas')
  await ok('Admin boleh tukar nama atlet berkunci', assertSucceeds(admin.doc('tenants/skl_A/atlet/ALI').update({ nama: 'ALIF' })))
  await ok('Admin boleh buang acara berkunci', assertSucceeds(admin.doc(`${P}/ALI`).update({ acaraIds: ['103'], acaraKunci: [] })))
  await ok('Admin boleh buka kunci atlet', assertSucceeds(admin.doc('tenants/skl_A/atlet/ALI').update({ dikunci: false })))
  await ok('Selepas buka kunci, PP boleh padam pendaftaran', assertSucceeds(pp.doc(`${P}/ALI`).delete()))

  console.log(`\n${gagal ? '❌ ADA GAGAL' : '🎉 SEMUA LULUS'} — ${lulus} lulus, ${gagal} gagal`)
  await env.cleanup()
  process.exit(gagal ? 1 : 0)
})()
