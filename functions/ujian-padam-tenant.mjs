// Ujian emulator padamTenant — jalankan: firebase emulators:exec --only firestore,auth,functions "node functions/ujian-padam-tenant.mjs"
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080'
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099'
const PID = 'goldpodium'
initializeApp({ projectId: PID })
const db = getFirestore(), auth = getAuth()
let lulus = 0, gagal = 0
const ok = (n, c) => { c ? lulus++ : gagal++; console.log(`${c ? '✅' : '❌'} ${n}`) }
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = claims => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${PID}`, aud: PID, iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000)+3600, ...claims })}.`
const SA = { sub: 'sa', user_id: 'sa', email: 'msrab1979@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }
async function panggil(claims, data) {
  const r = await fetch(`http://127.0.0.1:5001/${PID}/us-central1/padamTenant`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(claims ? { Authorization: `Bearer ${token(claims)}` } : {}) },
    body: JSON.stringify({ data }) })
  return r.json()
}
const ada = async p => (await db.doc(p).get()).exists
const adaAuth = async uid => auth.getUser(uid).then(() => true, () => false)

// Seed
await auth.createUser({ uid: 'sa', email: 'msrab1979@gmail.com' })
await auth.createUser({ uid: 'u1', email: 'admin1@x.com' })
await auth.createUser({ uid: 'u1lama', email: 'lama1@x.com' })
await auth.createUser({ uid: 'u2', email: 'admin2@x.com' })
await auth.createUser({ uid: 'u3', email: 'yatim@x.com' })
await db.doc('users/sa').set({ role: 'superadmin', email: 'msrab1979@gmail.com' })
await db.doc('users/u1').set({ role: 'admin', schoolId: 't1', email: 'admin1@x.com' })
await db.doc('users/u2').set({ role: 'admin', schoolId: 't2', email: 'admin2@x.com' })
await db.doc('users/u3').set({ role: 'admin', schoolId: 't3', email: 'yatim@x.com' })
await db.doc('tenants/t1').set({ slug: 's1' })
await db.doc('tenants/t1/_private/admin').set({ adminUid: 'u1', emelAdmin: 'admin1@x.com', emelLama: 'lama1@x.com' })
await db.doc('tenants/t1/kejohanan/k1').set({ a: 1 })
await db.doc('tenants/t1/kejohanan/k1/heat/h1').set({ a: 1 })
await db.doc('tenants/t1/kejohanan/k1/koleksiPelik/x').set({ a: 1 })
await db.doc('tenants/t1/login_attempts/x').set({ a: 1 })
await db.doc('tenants/t1/langganan_sejarah/inv1').set({ jumlahRM: 100 })
await db.doc('slugIndex/s1').set({ schoolId: 't1' })
await db.doc('login_attempts/pencatat_t1_ABC').set({ attempts: 1 })
await db.doc('login_attempts/pengurus_t1_K1').set({ attempts: 1 })
await db.doc('login_attempts/email_admin1@x.com').set({ attempts: 1 })
await db.doc('login_attempts/pencatat_t2_ABC').set({ attempts: 1 })
await db.doc('tenants/t2').set({ slug: 's2' })
await db.doc('tenants/t2/atlet/a1').set({ a: 1 })
await db.doc('slugIndex/s2').set({ schoolId: 't2' })

await db.doc('tenants/t4/sessions/anon1').set({ a: 1 })   // tenant hantu: doc tiada, sessions tertinggal

// Keselamatan
let r = await panggil(null, { schoolId: 't1' }); ok('tanpa log masuk DITOLAK', r.error && await ada('tenants/t1'))
r = await panggil({ ...SA, firebase: { sign_in_provider: 'password' } }, { schoolId: 't1' }); ok('superadmin kata laluan DITOLAK', !!r.error)
r = await panggil({ sub: 'u2', user_id: 'u2', email: 'admin2@x.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }, { schoolId: 't1' }); ok('admin tenant lain DITOLAK', !!r.error)
r = await panggil(SA, { schoolId: '../x' }); ok('schoolId tidak sah DITOLAK', !!r.error)

// Padam t1
r = await panggil(SA, { schoolId: 't1' }); console.log('   ', JSON.stringify(r.result || r.error))
ok('tenant doc t1 hilang', !await ada('tenants/t1'))
ok('heat bersarang hilang', !await ada('tenants/t1/kejohanan/k1/heat/h1'))
ok('koleksi tak dikenali hilang', !await ada('tenants/t1/kejohanan/k1/koleksiPelik/x'))
ok('_private hilang', !await ada('tenants/t1/_private/admin'))
ok('login_attempts tenant hilang', !await ada('tenants/t1/login_attempts/x'))
ok('langganan_sejarah DIKEKALKAN', await ada('tenants/t1/langganan_sejarah/inv1'))
ok('users/u1 hilang', !await ada('users/u1'))
ok('slugIndex/s1 hilang', !await ada('slugIndex/s1'))
ok('login_attempts akar t1 hilang', !(await ada('login_attempts/pencatat_t1_ABC')) && !(await ada('login_attempts/pengurus_t1_K1')) && !(await ada('login_attempts/email_admin1@x.com')))
ok('Auth u1 dipadam', !await adaAuth('u1'))
ok('Auth emel lama dipadam', !await adaAuth('u1lama'))
ok('superadmin Auth + doc KEKAL', await adaAuth('sa') && await ada('users/sa'))
ok('tenant t2 TIDAK disentuh', await ada('tenants/t2/atlet/a1') && await ada('slugIndex/s2') && await ada('users/u2') && await adaAuth('u2') && await ada('login_attempts/pencatat_t2_ABC'))

// Bersih sisa
r = await panggil(SA, { yatim: true }); console.log('   ', JSON.stringify(r.result || r.error))
ok('yatim t3: users/u3 + Auth u3 dipadam', !(await ada('users/u3')) && !(await adaAuth('u3')))
ok('yatim: t2 (tenant wujud) TIDAK disentuh', await ada('users/u2') && await adaAuth('u2'))
ok('yatim: tenant hantu t4 sessions dipadam', !await ada('tenants/t4/sessions/anon1'))
ok('yatim: langganan_sejarah t1 masih KEKAL', await ada('tenants/t1/langganan_sejarah/inv1'))
r = await panggil(SA, { yatim: true }); ok('yatim ulang = tiada sisa', r.result?.hasil?.length === 0)
console.log(`\n${gagal ? '❌' : '🎉'} ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
