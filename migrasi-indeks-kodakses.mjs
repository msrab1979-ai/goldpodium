/**
 * migrasi-indeks-kodakses.mjs — bina indeks log masuk pencatat `tenants/{id}/kodAkses/{KOD}`
 * untuk SEMUA tenant (sekali sahaja, sebelum rules fasa B menutup bacaan `users`).
 *
 * Indeks juga diselaraskan automatik bila admin membuka Pengurusan Pengguna; skrip ini
 * memastikan tenant yang admin tidak pernah buka halaman itu tidak terkunci.
 *
 *  • DRY RUN secara lalai — papar perubahan, tiada tulis
 *  • --write      tulis indeks
 *  • --emulator   guna emulator tempatan (firestore 8080, auth 9099) untuk ujian
 *
 * Auth: superadmin. USER taip kata laluan (Claude JANGAN taip):
 *   ADMIN_PASSWORD='...' node --import ./register-loader.mjs migrasi-indeks-kodakses.mjs
 *   ADMIN_PASSWORD='...' node --import ./register-loader.mjs migrasi-indeks-kodakses.mjs --write
 */
import { config as dotenvConfig } from 'dotenv'
dotenvConfig({ path: '.env.local' })
import { initializeApp, getApps } from 'firebase/app'
import { getFirestore, connectFirestoreEmulator, collection, getDocs, doc, writeBatch, serverTimestamp } from 'firebase/firestore'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth'
import { binaIndeksKodAkses } from './src/utils/kodAksesIndex.js'

const WRITE    = process.argv.includes('--write')
const EMULATOR = process.argv.includes('--emulator')
const EMAIL    = process.env.SUPERADMIN_EMAIL || process.env.VITE_SUPERADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) { console.error('Perlu VITE_SUPERADMIN_EMAIL (.env.local) + ADMIN_PASSWORD (env).'); process.exit(1) }

const app  = getApps()[0] || initializeApp({ apiKey: EMULATOR ? 'fake' : process.env.VITE_FIREBASE_API_KEY, projectId: EMULATOR ? 'goldpodium' : process.env.VITE_FIREBASE_PROJECT_ID })
const db   = getFirestore(app)
const auth = getAuth(app)
if (EMULATOR) {
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
}
await signInWithEmailAndPassword(auth, EMAIL, PASSWORD)
console.log(`${WRITE ? '✍️  TULIS' : '🔍 DRY RUN'}${EMULATOR ? ' (emulator)' : ''} — superadmin ${EMAIL}\n`)

const sama = (a, b) => a && a.userDocId === b.userDocId && a.nama === b.nama && a.role === b.role && a.isAktif === b.isAktif
let jumTenant = 0, jumBaru = 0, jumKemas = 0, jumPadam = 0, jumSkip = 0, ralat = 0

for (const t of (await getDocs(collection(db, 'tenants'))).docs) {
  jumTenant++
  try {
    const usersSnap = await getDocs(collection(db, 'tenants', t.id, 'users'))
    const users = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() }))
    const mahu  = binaIndeksKodAkses(users)
    const ada   = Object.fromEntries((await getDocs(collection(db, 'tenants', t.id, 'kodAkses'))).docs.map(d => [d.id, d.data()]))
    const tanpaKod = users.filter(u => !String(u.kodAkses || '').trim()).length

    const baru  = Object.keys(mahu).filter(k => !ada[k])
    const kemas = Object.keys(mahu).filter(k => ada[k] && !sama(ada[k], mahu[k]))
    const padam = Object.keys(ada).filter(k => !mahu[k])
    jumBaru += baru.length; jumKemas += kemas.length; jumPadam += padam.length
    if (tanpaKod) jumSkip += tanpaKod

    if (baru.length || kemas.length || padam.length || tanpaKod) {
      console.log(`${t.id}: ${users.length} pengguna · baru ${baru.join(',') || '-'} · kemas ${kemas.join(',') || '-'} · padam ${padam.join(',') || '-'}${tanpaKod ? ` · ${tanpaKod} tanpa kodAkses (dilangkau)` : ''}`)
    }
    if (WRITE && (baru.length || kemas.length || padam.length)) {
      const batch = writeBatch(db)
      ;[...baru, ...kemas].forEach(k => batch.set(doc(db, 'tenants', t.id, 'kodAkses', k), { ...mahu[k], updatedAt: serverTimestamp() }))
      padam.forEach(k => batch.delete(doc(db, 'tenants', t.id, 'kodAkses', k)))
      await batch.commit()
    }
  } catch (e) {
    ralat++
    console.log(`❌ ${t.id}: ${e.code || e.message}`)
  }
}

console.log(`\n${jumTenant} tenant · indeks baru ${jumBaru} · kemas ${jumKemas} · padam ${jumPadam} · pengguna tanpa kodAkses ${jumSkip} · ralat ${ralat}`)
if (!WRITE) console.log('DRY RUN — jalankan semula dengan --write untuk tulis.')

// Pengesahan selepas tulis: setiap pengguna berkod mesti ada indeks yang padan
if (WRITE) {
  let kurang = 0
  for (const t of (await getDocs(collection(db, 'tenants'))).docs) {
    const mahu = binaIndeksKodAkses((await getDocs(collection(db, 'tenants', t.id, 'users'))).docs.map(d => ({ uid: d.id, ...d.data() })))
    const ada  = Object.fromEntries((await getDocs(collection(db, 'tenants', t.id, 'kodAkses'))).docs.map(d => [d.id, d.data()]))
    Object.keys(mahu).forEach(k => { if (!sama(ada[k], mahu[k])) { kurang++; console.log(`⚠ ${t.id}/${k} belum padan`) } })
  }
  console.log(kurang ? `❌ ${kurang} indeks belum padan` : '✅ Semua pengguna berkod ada indeks yang padan — selamat untuk fasa B')
}
process.exit(ralat ? 1 : 0)
