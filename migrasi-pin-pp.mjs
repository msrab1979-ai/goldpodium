/**
 * migrasi-pin-pp.mjs — salin PIN Pengurus Pasukan `sekolah/{kod}.pinHash` → `pinPP/{kod}`
 * (doc peribadi) untuk SEMUA tenant, sebelum rules fasa B mewajibkan sesi PP membanding pinPP.
 *
 * Fasa A: sekolah.pinHash = sumber kebenaran (Lupa PIN awam hanya menulis di situ), jadi
 * nilai sekolah SENTIASA menang atas pinPP sedia ada.
 *
 *  • DRY RUN secara lalai — papar perubahan, tiada tulis
 *  • --write      tulis pinPP (sekolah.pinHash DIKEKALKAN — login lama masih berfungsi)
 *  • --buang      SELEPAS rules fasa B deployed: buang sekolah.pinHash + sekolah.pin (plain lama)
 *                 dari doc awam. Hanya untuk sekolah yang pinPP-nya sudah padan.
 *  • --emulator   guna emulator tempatan (firestore 8080, auth 9099) untuk ujian
 *
 * Auth: superadmin. USER taip kata laluan (Claude JANGAN taip):
 *   ADMIN_PASSWORD='...' node --import ./register-loader.mjs migrasi-pin-pp.mjs
 *   ADMIN_PASSWORD='...' node --import ./register-loader.mjs migrasi-pin-pp.mjs --write
 */
import { config as dotenvConfig } from 'dotenv'
dotenvConfig({ path: '.env.local' })
import { initializeApp, getApps } from 'firebase/app'
import { getFirestore, connectFirestoreEmulator, collection, getDocs, doc, writeBatch, serverTimestamp, deleteField } from 'firebase/firestore'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth'

const WRITE    = process.argv.includes('--write')
const BUANG    = process.argv.includes('--buang')
const EMULATOR = process.argv.includes('--emulator')
const EMAIL    = process.env.SUPERADMIN_EMAIL || process.env.VITE_SUPERADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) { console.error('Perlu VITE_SUPERADMIN_EMAIL (.env.local) + ADMIN_PASSWORD (env).'); process.exit(1) }
if (WRITE && BUANG) { console.error('Guna --write DAHULU, deploy rules fasa B, kemudian --buang (jalan berasingan).'); process.exit(1) }

const app  = getApps()[0] || initializeApp({ apiKey: EMULATOR ? 'fake' : process.env.VITE_FIREBASE_API_KEY, projectId: EMULATOR ? 'goldpodium' : process.env.VITE_FIREBASE_PROJECT_ID })
const db   = getFirestore(app)
const auth = getAuth(app)
if (EMULATOR) {
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
}
await signInWithEmailAndPassword(auth, EMAIL, PASSWORD)
console.log(`${BUANG ? '🧹 BUANG sekolah.pinHash' : WRITE ? '✍️  TULIS pinPP' : '🔍 DRY RUN'}${EMULATOR ? ' (emulator)' : ''} — superadmin ${EMAIL}\n`)

let jumTenant = 0, jumSekolah = 0, jumBaru = 0, jumKemas = 0, jumTanpaPin = 0, jumBuang = 0, jumBelumPadan = 0, ralat = 0

for (const t of (await getDocs(collection(db, 'tenants'))).docs) {
  jumTenant++
  try {
    const sekolah = (await getDocs(collection(db, 'tenants', t.id, 'sekolah'))).docs
    const pinPP   = Object.fromEntries((await getDocs(collection(db, 'tenants', t.id, 'pinPP'))).docs.map(d => [d.id, d.data().pinHash]))
    jumSekolah += sekolah.length

    const baru = [], kemas = [], tanpaPin = [], buang = [], belumPadan = []
    sekolah.forEach(d => {
      const s = d.data()
      if (BUANG) {
        if (!('pinHash' in s) && !('pin' in s)) return
        if (s.pinHash && pinPP[d.id] !== s.pinHash) belumPadan.push(d.id)   // jangan buang — PIN akan hilang
        else buang.push(d.id)
        return
      }
      if (!s.pinHash) { if (!pinPP[d.id]) tanpaPin.push(d.id); return }
      if (!pinPP[d.id]) baru.push(d.id)
      else if (pinPP[d.id] !== s.pinHash) kemas.push(d.id)
    })
    jumBaru += baru.length; jumKemas += kemas.length; jumTanpaPin += tanpaPin.length
    jumBuang += buang.length; jumBelumPadan += belumPadan.length

    if (baru.length || kemas.length || tanpaPin.length || buang.length || belumPadan.length) {
      console.log(`${t.id}: ${sekolah.length} sekolah` +
        (BUANG
          ? ` · buang ${buang.length}${belumPadan.length ? ` · ⚠ pinPP belum padan ${belumPadan.join(',')} (dilangkau — jalan --write dulu)` : ''}`
          : ` · baru ${baru.join(',') || '-'} · kemas ${kemas.join(',') || '-'}${tanpaPin.length ? ` · tiada PIN ${tanpaPin.join(',')} (PP tak boleh log masuk sehingga admin tetapkan)` : ''}`))
    }

    const tulis = BUANG
      ? buang.map(k => b => b.update(doc(db, 'tenants', t.id, 'sekolah', k), { pinHash: deleteField(), pin: deleteField() }))
      : [...baru, ...kemas].map(k => {
          const ph = sekolah.find(d => d.id === k).data().pinHash
          return b => b.set(doc(db, 'tenants', t.id, 'pinPP', k), { pinHash: ph, updatedAt: serverTimestamp() })
        })
    if ((WRITE || BUANG) && tulis.length) {
      for (let i = 0; i < tulis.length; i += 450) {
        const batch = writeBatch(db)
        tulis.slice(i, i + 450).forEach(f => f(batch))
        await batch.commit()
      }
    }
  } catch (e) {
    ralat++
    console.log(`❌ ${t.id}: ${e.code || e.message}`)
  }
}

console.log(BUANG
  ? `\n${jumTenant} tenant · ${jumSekolah} sekolah · buang ${jumBuang} · belum padan ${jumBelumPadan} · ralat ${ralat}`
  : `\n${jumTenant} tenant · ${jumSekolah} sekolah · pinPP baru ${jumBaru} · kemas ${jumKemas} · tiada PIN ${jumTanpaPin} · ralat ${ralat}`)
if (!WRITE && !BUANG) console.log('DRY RUN — jalankan semula dengan --write untuk tulis.')

// Pengesahan selepas tulis: setiap sekolah ber-PIN mesti ada pinPP yang padan
if (WRITE) {
  let kurang = 0
  for (const t of (await getDocs(collection(db, 'tenants'))).docs) {
    const pinPP = Object.fromEntries((await getDocs(collection(db, 'tenants', t.id, 'pinPP'))).docs.map(d => [d.id, d.data().pinHash]))
    ;(await getDocs(collection(db, 'tenants', t.id, 'sekolah'))).docs.forEach(d => {
      const ph = d.data().pinHash
      if (ph && pinPP[d.id] !== ph) { kurang++; console.log(`⚠ ${t.id}/${d.id} belum padan`) }
    })
  }
  console.log(kurang ? `❌ ${kurang} PIN belum padan` : '✅ Semua sekolah ber-PIN ada pinPP yang padan — selamat untuk fasa B')
}
process.exit(ralat ? 1 : 0)
