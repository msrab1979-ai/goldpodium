/**
 * test-kodakses-rules.cjs — Ujian rules indeks log masuk pencatat + tutup bacaan `users`.
 *
 * Fasa A (firestore.rules semasa):
 *   • `kodAkses/{KOD}` — get awam, list/tulis admin sahaja
 *   • `users` — tulis admin/superadmin SAHAJA (dulu sesi PP/pencatat boleh tukar pinHash)
 * Fasa B (dijana dalam ujian ini dari firestore.rules — belum deploy):
 *   • `users` baca admin/superadmin sahaja
 *   • sesi pencatat WAJIB bawa pinHash yang padan dengan users/{userDocId}.pinHash
 *
 * Jalan (emulator firestore di 8080):
 *   PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec \
 *     --only firestore "node test-kodakses-rules.cjs"
 */
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing')
const fs = require('fs')

const RULES_A = fs.readFileSync('firestore.rules', 'utf8')
// firestore.rules sudah Fasa B (deployed 2026-12-19) → ujian khusus Fasa A dilangkau
const SUDAH_B = RULES_A.includes('request.resource.data.pinHash == getUserDoc(')
function janaFasaB(rules) {
  if (SUDAH_B) return rules
  const a = `    match /tenants/{schoolId}/users/{uid} {
      allow read:  if true;`
  const b = `            && getUserDoc(schoolId, request.resource.data.userDocId).isAktif != false)`
  if (!rules.includes(a) || !rules.includes(b)) throw new Error('Corak rules berubah — kemas kini janaFasaB')
  return rules
    .replace(a, `    match /tenants/{schoolId}/users/{uid} {
      allow read:  if isSuperadmin() || isAdminOfSchool(schoolId);`)
    .replace(b, `            && getUserDoc(schoolId, request.resource.data.userDocId).isAktif != false
            && request.resource.data.pinHash == getUserDoc(schoolId, request.resource.data.userDocId).pinHash)`)
}

let pass = 0, fail = 0
async function ok(name, promise) {
  try { await promise; pass++; console.log('✅', name) }
  catch (e) { fail++; console.log('❌', name, '—', e.message) }
}

const HASH = 'a'.repeat(64)
const sesiPencatat = (extra = {}) => ({
  role: 'pencatat', schoolId: 'skl_A', userDocId: 'pcat_A', kodAkses: 'CATAT01',
  createdAt: new Date(), expireAt: new Date(Date.now() + 8 * 3600e3), ...extra,
})

async function sediakan(projectId, rules) {
  const env = await initializeTestEnvironment({ projectId, firestore: { rules, host: '127.0.0.1', port: 8080 } })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore()
    await db.doc('users/adminA').set({ role: 'admin', schoolId: 'skl_A' })
    await db.doc('users/adminB').set({ role: 'admin', schoolId: 'skl_B' })
    await db.doc('users/super').set({ role: 'superadmin' })
    await db.doc('tenants/skl_A').set({ namaSekolah: 'A', slug: 'a', status: 'active' })
    await db.doc('tenants/skl_A/sekolah/SKA01').set({ namaSekolah: 'SK Alpha' })
    await db.doc('tenants/skl_A/pinPP/SKA01').set({ pinHash: HASH })
    await db.doc('tenants/skl_A/users/pcat_A').set({ role: 'pencatat', kodAkses: 'CATAT01', pinHash: HASH, isAktif: true })
    await db.doc('tenants/skl_A/kodAkses/CATAT01').set({ userDocId: 'pcat_A', nama: 'P', role: 'pencatat', isAktif: true })
  })
  return env
}

const anon  = (env, uid) => env.authenticatedContext(uid, { provider_id: 'anonymous' }).firestore()
const tanpa = env => env.unauthenticatedContext().firestore()
const admin = (env, uid) => env.authenticatedContext(uid).firestore()

async function main() {
  // ── FASA A ───────────────────────────────────────────────────────────────
  let env = await sediakan('gp-kodakses-a', RULES_A)
  console.log('\n── Fasa A: indeks kodAkses ──')
  await ok('awam GET kodAkses/CATAT01', assertSucceeds(tanpa(env).doc('tenants/skl_A/kodAkses/CATAT01').get()))
  await ok('awam LIST kodAkses → DITOLAK', assertFails(tanpa(env).collection('tenants/skl_A/kodAkses').get()))
  await ok('awam tulis kodAkses → DITOLAK', assertFails(tanpa(env).doc('tenants/skl_A/kodAkses/X').set({ userDocId: 'pcat_A' })))
  await assertSucceeds(anon(env, 'pp1').doc('tenants/skl_A/sessions/pp1').set({ role: 'pengurus', schoolId: 'skl_A', kodSekolah: 'SKA01', pinHash: HASH, createdAt: new Date(), expireAt: new Date(Date.now() + 3600e3) }))
  await ok('sesi PP tulis kodAkses → DITOLAK', assertFails(anon(env, 'pp1').doc('tenants/skl_A/kodAkses/JAHAT').set({ userDocId: 'pcat_A' })))
  await ok('admin A tulis + list kodAkses tenant A', assertSucceeds(Promise.all([
    admin(env, 'adminA').doc('tenants/skl_A/kodAkses/BARU').set({ userDocId: 'x' }),
    admin(env, 'adminA').collection('tenants/skl_A/kodAkses').get()])))
  await ok('admin B tulis kodAkses tenant A → DITOLAK', assertFails(admin(env, 'adminB').doc('tenants/skl_A/kodAkses/X').set({ userDocId: 'x' })))
  await ok('superadmin tulis kodAkses', assertSucceeds(env.authenticatedContext('super', { email: 'msrab1979@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore().doc('tenants/skl_A/kodAkses/S').set({ userDocId: 'x' })))

  console.log('\n── Fasa A: tulis users admin sahaja ──')
  await ok('sesi PP tukar pinHash pencatat → DITOLAK (lubang lama)', assertFails(anon(env, 'pp1').doc('tenants/skl_A/users/pcat_A').update({ pinHash: 'b'.repeat(64) })))
  await ok('sesi PP cipta pencatat palsu → DITOLAK', assertFails(anon(env, 'pp1').doc('tenants/skl_A/users/palsu').set({ role: 'pencatat', kodAkses: 'PALSU', pinHash: HASH })))
  await assertSucceeds(anon(env, 'pc1').doc('tenants/skl_A/sessions/pc1').set(sesiPencatat({ pinHash: HASH })))
  await ok('sesi pencatat tulis users → DITOLAK', assertFails(anon(env, 'pc1').doc('tenants/skl_A/users/pcat_A').update({ isAktif: true })))
  await ok('sesi pencatat masih boleh tulis data tenant (atlet)', assertSucceeds(anon(env, 'pc1').doc('tenants/skl_A/atlet/a1').set({ nama: 'X' })))
  await ok('admin A tulis users tenant A', assertSucceeds(admin(env, 'adminA').doc('tenants/skl_A/users/pcat_A').update({ nama: 'Baru' })))
  await ok('admin B tulis users tenant A → DITOLAK', assertFails(admin(env, 'adminB').doc('tenants/skl_A/users/pcat_A').update({ nama: 'X' })))
  if (!SUDAH_B) {
    await ok('Fasa A: users masih boleh dibaca awam (login lama)', assertSucceeds(tanpa(env).doc('tenants/skl_A/users/pcat_A').get()))
    await ok('Fasa A: sesi pencatat dengan pinHash (sebarang) diterima', assertSucceeds(anon(env, 'pc2').doc('tenants/skl_A/sessions/pc2').set(sesiPencatat({ pinHash: 'salah' }))))
    await ok('Fasa A: sesi pencatat TANPA pinHash (klien lama) diterima', assertSucceeds(anon(env, 'pc3').doc('tenants/skl_A/sessions/pc3').set(sesiPencatat())))
  }
  await env.cleanup()

  // ── FASA B ───────────────────────────────────────────────────────────────
  env = await sediakan('gp-kodakses-b', janaFasaB(RULES_A))
  console.log('\n── Fasa B: tutup baca users + sahkan pinHash di rules ──')
  await ok('awam baca users → DITOLAK', assertFails(tanpa(env).doc('tenants/skl_A/users/pcat_A').get()))
  await ok('awam query users ikut kodAkses → DITOLAK', assertFails(tanpa(env).collection('tenants/skl_A/users').where('kodAkses', '==', 'CATAT01').get()))
  await ok('admin A baca users tenant A', assertSucceeds(admin(env, 'adminA').collection('tenants/skl_A/users').get()))
  await ok('admin B baca users tenant A → DITOLAK', assertFails(admin(env, 'adminB').doc('tenants/skl_A/users/pcat_A').get()))
  await ok('awam GET kodAkses masih boleh (login)', assertSucceeds(tanpa(env).doc('tenants/skl_A/kodAkses/CATAT01').get()))
  await ok('sesi pencatat pinHash BETUL → LULUS', assertSucceeds(anon(env, 'b1').doc('tenants/skl_A/sessions/b1').set(sesiPencatat({ pinHash: HASH }))))
  await ok('sesi pencatat pinHash SALAH → DITOLAK', assertFails(anon(env, 'b2').doc('tenants/skl_A/sessions/b2').set(sesiPencatat({ pinHash: 'b'.repeat(64) }))))
  await ok('sesi pencatat TANPA pinHash → DITOLAK', assertFails(anon(env, 'b3').doc('tenants/skl_A/sessions/b3').set(sesiPencatat())))
  await ok('sesi PP tidak terjejas', assertSucceeds(anon(env, 'b4').doc('tenants/skl_A/sessions/b4').set({ role: 'pengurus', schoolId: 'skl_A', kodSekolah: 'SKA01', pinHash: HASH, createdAt: new Date(), expireAt: new Date(Date.now() + 3600e3) })))
  await ok('sesi pencatat sah boleh tulis data', assertSucceeds(anon(env, 'b1').doc('tenants/skl_A/atlet/a2').set({ nama: 'Y' })))
  await env.cleanup()

  console.log(`\n${fail ? '❌ ADA GAGAL' : '🎉 SEMUA LULUS'} — ${pass} lulus, ${fail} gagal`)
  process.exit(fail ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
