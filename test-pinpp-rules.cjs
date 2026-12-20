/**
 * test-pinpp-rules.cjs — PIN Pengurus Pasukan (PP) dipindah ke doc peribadi `pinPP/{kod}`.
 *
 * Fasa A (firestore.rules semasa):
 *   • `pinPP/{kod}` — baca/tulis admin/superadmin SAHAJA
 *   • sesi PP masih diterima tanpa semakan PIN (login lama) — LUBANG yang fasa B tutup
 * Fasa B (dijana dalam ujian ini — `janaFasaBPP`):
 *   • sesi PP WAJIB bawa pinHash yang padan dengan pinPP/{kodSekolah}.pinHash
 *   • "Lupa PIN" awam (anon tukar sekolah.pinHash) dibuang
 *
 * Jalan (emulator firestore di 8080):
 *   PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec \
 *     --only firestore "node test-pinpp-rules.cjs"
 */
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing')
const fs = require('fs')

const RULES = fs.readFileSync('firestore.rules', 'utf8')
const SUDAH_B = RULES.includes('/pinPP/$(request.resource.data.kodSekolah)')

function janaFasaBPP(rules) {
  if (SUDAH_B) return rules
  const a = `            && exists(/databases/$(database)/documents/tenants/$(schoolId)/sekolah/$(request.resource.data.kodSekolah)))`
  const b = `      allow update: if request.auth != null
        && request.resource.data.diff(resource.data).affectedKeys()
             .hasOnly(['pinHash', 'pin', 'updatedAt'])
        && request.resource.data.pinHash is string;
`
  if (!rules.includes(a) || !rules.includes(b)) throw new Error('Corak rules berubah — kemas kini janaFasaBPP')
  return rules
    .replace(a, `            && exists(/databases/$(database)/documents/tenants/$(schoolId)/sekolah/$(request.resource.data.kodSekolah))
            && request.resource.data.pinHash is string
            && request.resource.data.pinHash == get(/databases/$(database)/documents/tenants/$(schoolId)/pinPP/$(request.resource.data.kodSekolah)).data.pinHash)`)
    .replace(b, '')
}

let pass = 0, fail = 0
async function ok(name, promise) {
  try { await promise; pass++; console.log('✅', name) }
  catch (e) { fail++; console.log('❌', name, '—', e.message) }
}

const HASH = 'a'.repeat(64)
const sesiPP = (extra = {}) => ({
  role: 'pengurus', schoolId: 'skl_A', kodSekolah: 'SKA01',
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
    await db.doc('tenants/skl_A/sekolah/SKA01').set({ namaSekolah: 'SK Alpha', email: 'a@x.my' })
    await db.doc('tenants/skl_A/sekolah/SKA02').set({ namaSekolah: 'SK Beta' })   // tiada PIN
    await db.doc('tenants/skl_A/pinPP/SKA01').set({ pinHash: HASH })
  })
  return env
}

const anon  = (env, uid) => env.authenticatedContext(uid, { provider_id: 'anonymous' }).firestore()
const tanpa = env => env.unauthenticatedContext().firestore()
const admin = (env, uid) => env.authenticatedContext(uid).firestore()

async function main() {
  // ── FASA A ───────────────────────────────────────────────────────────────
  let env = await sediakan('gp-pinpp-a', RULES)
  console.log('\n── pinPP: peribadi (fasa A & B) ──')
  await ok('awam baca pinPP → DITOLAK', assertFails(tanpa(env).doc('tenants/skl_A/pinPP/SKA01').get()))
  await ok('anon baca pinPP → DITOLAK', assertFails(anon(env, 'x1').doc('tenants/skl_A/pinPP/SKA01').get()))
  await ok('anon tulis pinPP → DITOLAK', assertFails(anon(env, 'x1').doc('tenants/skl_A/pinPP/SKA01').set({ pinHash: 'b' })))
  await assertSucceeds(anon(env, 'pp0').doc('tenants/skl_A/sessions/pp0').set(sesiPP({ pinHash: HASH })))
  await ok('sesi PP tulis pinPP → DITOLAK', assertFails(anon(env, 'pp0').doc('tenants/skl_A/pinPP/SKA02').set({ pinHash: 'b' })))
  await ok('sesi PP baca pinPP → DITOLAK', assertFails(anon(env, 'pp0').doc('tenants/skl_A/pinPP/SKA01').get()))
  await ok('admin A baca pinPP', assertSucceeds(admin(env, 'adminA').doc('tenants/skl_A/pinPP/SKA01').get()))
  await ok('admin A tulis pinPP', assertSucceeds(admin(env, 'adminA').doc('tenants/skl_A/pinPP/SKA02').set({ pinHash: HASH })))
  await ok('admin B baca pinPP tenant A → DITOLAK', assertFails(admin(env, 'adminB').doc('tenants/skl_A/pinPP/SKA01').get()))
  await ok('admin B tulis pinPP tenant A → DITOLAK', assertFails(admin(env, 'adminB').doc('tenants/skl_A/pinPP/SKA01').set({ pinHash: 'b' })))
  await ok('superadmin tulis pinPP', assertSucceeds(env.authenticatedContext('super', { email: 'msrab1979@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore().doc('tenants/skl_A/pinPP/SKA01').set({ pinHash: HASH })))
  await ok('admin batch: sekolah + pinPP serentak', assertSucceeds((async () => {
    const db = admin(env, 'adminA'); const b = db.batch()
    b.set(db.doc('tenants/skl_A/sekolah/SKA09'), { namaSekolah: 'Baru', pinHash: HASH })
    b.set(db.doc('tenants/skl_A/pinPP/SKA09'), { pinHash: HASH })
    await b.commit()
  })()))
  await ok('awam masih baca sekolah (nama di halaman awam)', assertSucceeds(tanpa(env).doc('tenants/skl_A/sekolah/SKA01').get()))
  if (!SUDAH_B) {
    console.log('\n── Fasa A: sesi PP serasi lama ──')
    await ok('Fasa A: sesi PP dgn pinHash diterima', assertSucceeds(anon(env, 'pa1').doc('tenants/skl_A/sessions/pa1').set(sesiPP({ pinHash: HASH }))))
    await ok('Fasa A: sesi PP TANPA pinHash (klien lama) diterima', assertSucceeds(anon(env, 'pa2').doc('tenants/skl_A/sessions/pa2').set(sesiPP())))
  }
  await env.cleanup()

  // ── FASA B ───────────────────────────────────────────────────────────────
  env = await sediakan('gp-pinpp-b', janaFasaBPP(RULES))
  console.log('\n── Fasa B: sesi PP sahkan PIN di pelayan ──')
  await ok('sesi PP pinHash BETUL → LULUS', assertSucceeds(anon(env, 'b1').doc('tenants/skl_A/sessions/b1').set(sesiPP({ pinHash: HASH }))))
  await ok('sesi PP pinHash SALAH → DITOLAK', assertFails(anon(env, 'b2').doc('tenants/skl_A/sessions/b2').set(sesiPP({ pinHash: 'b'.repeat(64) }))))
  await ok('sesi PP TANPA pinHash (lubang lama) → DITOLAK', assertFails(anon(env, 'b3').doc('tenants/skl_A/sessions/b3').set(sesiPP())))
  await ok('sesi PP sekolah tanpa PIN → DITOLAK', assertFails(anon(env, 'b4').doc('tenants/skl_A/sessions/b4').set(sesiPP({ kodSekolah: 'SKA02', pinHash: HASH }))))
  await ok('sesi PP kod sekolah tiada → DITOLAK', assertFails(anon(env, 'b5').doc('tenants/skl_A/sessions/b5').set(sesiPP({ kodSekolah: 'TIADA', pinHash: HASH }))))
  await ok('sesi PP silang tenant → DITOLAK', assertFails(anon(env, 'b6').doc('tenants/skl_B/sessions/b6').set(sesiPP({ schoolId: 'skl_B', pinHash: HASH }))))
  await ok('anon tukar sekolah.pinHash (Lupa PIN awam) → DITOLAK', assertFails(anon(env, 'b7').doc('tenants/skl_A/sekolah/SKA01').update({ pinHash: 'c'.repeat(64) })))
  await ok('sesi PP sah boleh tulis data tenant', assertSucceeds(anon(env, 'b1').doc('tenants/skl_A/atlet/a1').set({ nama: 'X', kodSekolah: 'SKA01' })))
  await ok('sesi pencatat tidak terjejas oleh rules PP', assertFails(anon(env, 'b8').doc('tenants/skl_A/sessions/b8').set({ role: 'pencatat', schoolId: 'skl_A', userDocId: 'tiada', kodAkses: 'X', createdAt: new Date(), expireAt: new Date() })))
  await env.cleanup()

  console.log(`\n${fail ? '❌ ADA GAGAL' : '🎉 SEMUA LULUS'} — ${pass} lulus, ${fail} gagal`)
  process.exit(fail ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
