import {
  signInWithEmailAndPassword,
  signInAnonymously,
  signOut as firebaseSignOut,
  createUserWithEmailAndPassword,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
} from 'firebase/auth'
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp, Timestamp,
  collection, query, where, getCountFromServer, writeBatch,
} from 'firebase/firestore'
import { auth, db, SUPERADMIN_EMAIL, secondaryAuth, APP_URL } from './config'
import { alertFailedLogin, alertSuperadminNewDevice } from './telegram'
import { hashPin } from '../utils/hashPin'
import { kodAksesSah } from '../utils/kodAksesIndex'

// ── Session key ───────────────────────────────────────────────────────────────

export const SESSION_KEY = 'gp_session'

// ── Rate limiting ─────────────────────────────────────────────────────────────

const MAX_ATTEMPTS   = 5
const LOCK_MINUTES   = 30
const WINDOW_MINUTES = 15
const TTL_DAYS       = 7   // login_attempts auto-padam selepas 7 hari

async function checkRateLimit(key) {
  const ref  = doc(db, 'login_attempts', key)
  const snap = await getDoc(ref)
  if (!snap.exists()) return

  const data        = snap.data()
  const now         = Date.now()
  const lockedUntil = data.lockedUntil?.toMillis?.() || 0

  if (lockedUntil > now) {
    const mins = Math.ceil((lockedUntil - now) / 60000)
    throw Object.assign(
      new Error(`Account locked. Try again in ${mins} minutes.`),
      { code: 'auth/too-many-requests', minutesLeft: mins }
    )
  }

  if (lockedUntil > 0 && lockedUntil <= now) {
    await setDoc(ref, {
      attempts: 0, lockedUntil: null, lastAttempt: serverTimestamp(),
      expireAt: Timestamp.fromMillis(now + TTL_DAYS * 24 * 60 * 60 * 1000),
    }, { merge: true })
  }
}

async function recordFailedAttempt(key, email = '') {
  const ref  = doc(db, 'login_attempts', key)
  const snap = await getDoc(ref)
  const data = snap.exists() ? snap.data() : {}
  const now  = Date.now()

  const lastMs       = data.lastAttempt?.toMillis?.() || 0
  const withinWindow = (now - lastMs) < WINDOW_MINUTES * 60000
  const prev         = withinWindow ? (data.attempts || 0) : 0
  const next         = prev + 1

  await setDoc(ref, {
    attempts:    next,
    lastAttempt: serverTimestamp(),
    email:       email,
    lockedUntil: next >= MAX_ATTEMPTS
      ? Timestamp.fromMillis(now + LOCK_MINUTES * 60000)
      : null,
    expireAt:    Timestamp.fromMillis(now + TTL_DAYS * 24 * 60 * 60 * 1000),
  }, { merge: true })

  // Alert Telegram bila sampai had
  if (next >= MAX_ATTEMPTS && email) {
    alertFailedLogin(email)
    // Log ke security collection
    try {
      await setDoc(doc(db, 'security', 'logs'), {
        failedLogins: { [email]: { count: next, lastAttempt: serverTimestamp() } }
      }, { merge: true })
    } catch { /* bukan kritikal */ }
  }

  if (next >= MAX_ATTEMPTS) {
    throw Object.assign(
      new Error(`Too many failed attempts. Account locked for ${LOCK_MINUTES} minutes.`),
      { code: 'auth/too-many-requests', minutesLeft: LOCK_MINUTES }
    )
  }
}

async function clearAttempts(key) {
  try {
    await setDoc(doc(db, 'login_attempts', key), {
      attempts: 0, lockedUntil: null, lastAttempt: serverTimestamp(),
      expireAt: Timestamp.fromMillis(Date.now() + TTL_DAYS * 24 * 60 * 60 * 1000),
    }, { merge: true })
  } catch { /* bukan kritikal */ }
}

export async function getLockStatus(email) {
  try {
    const ref  = doc(db, 'login_attempts', `email_${email}`)
    const snap = await getDoc(ref)
    if (!snap.exists()) return { locked: false, minutesLeft: 0 }

    const data        = snap.data()
    const lockedUntil = data.lockedUntil?.toMillis?.() || 0
    const now         = Date.now()

    if (lockedUntil > now) {
      return { locked: true, minutesLeft: Math.ceil((lockedUntil - now) / 60000), lockedUntil }
    }
    return { locked: false, minutesLeft: 0 }
  } catch {
    return { locked: false, minutesLeft: 0 }
  }
}

// ── Anonymous auth siap-pakai untuk pencatat/pengurus ─────────────────────────
//
// Punca "Missing or insufficient permissions" (tak konsisten) semasa login PP/
// pencatat: session doc ditulis dengan token auth yang belum selari dengan
// anonUid dalam path. Dua sumber race:
//   A. Tab ini sebelum ni ada sesi Firebase Auth (Admin email/password) — PP
//      mewarisi UID lama, `request.auth.uid == anonUid` gagal di rules.
//   B. `auth.currentUser` belum ter-set bila setDoc dihantar terus selepas
//      signInAnonymously (race dalaman SDK).
//
// ensureAnonAuth() pastikan:
//   1. Kalau ada user BUKAN-anon dalam tab → sign out dulu (elak warisi UID Admin)
//   2. signInAnonymously
//   3. Tunggu onAuthStateChanged sahkan auth.currentUser === anon uid SEBELUM
//      pulangkan — jadi write session guna token betul
// Pulangkan uid anon yang disahkan (guna sebagai path segment + medan session).
//
// Logik tulen diasingkan ke resolveAnonAuth(deps) supaya boleh diuji unit
// tanpa Firebase sebenar (lihat test-anon-race.cjs). deps menyuntik semua
// kesan-sampingan: getCurrentUser, signOut, signInAnon, onAuthChanged.
export async function resolveAnonAuth(deps) {
  const { getCurrentUser, signOut, signInAnon, onAuthChanged, timeoutMs = 3000 } = deps

  // 1. Buang sesi bukan-anon (cth. Admin login dalam tab sama) supaya PP tidak
  //    mewarisi UID yang salah untuk path sessions/{anonUid}.
  const existing = getCurrentUser()
  if (existing && !existing.isAnonymous) {
    try { await signOut() } catch { /* teruskan */ }
  }

  // 2. Sign in anon
  const cred = await signInAnon()
  const uid  = cred.user.uid

  // 3. Tunggu currentUser selari dengan uid anon (max ~3s) — elak race token.
  if (getCurrentUser()?.uid !== uid) {
    await new Promise((resolve) => {
      const unsub = onAuthChanged((u) => {
        if (u && u.uid === uid) { unsub(); resolve() }
      })
      // Fallback: jangan gantung selamanya kalau callback tak cetus
      setTimeout(() => { unsub(); resolve() }, timeoutMs)
    })
  }
  // Pastikan token segar tersedia untuk permintaan Firestore seterusnya
  try { await getCurrentUser()?.getIdToken() } catch { /* bukan kritikal */ }

  return uid
}

// Pembalut nipis: suntik primitif Firebase sebenar ke resolveAnonAuth.
async function ensureAnonAuth() {
  return resolveAnonAuth({
    getCurrentUser: () => auth.currentUser,
    signOut:        () => firebaseSignOut(auth),
    signInAnon:     () => signInAnonymously(auth),
    onAuthChanged:  (cb) => onAuthStateChanged(auth, cb),
  })
}

// Ralat permission Firestore → mesej ramah pengguna (bukan teks mentah SDK)
function isPermissionError(err) {
  return err?.code === 'permission-denied'
    || /insufficient permissions|permission-denied/i.test(err?.message || '')
}

// Tulis session doc anon dengan guard auth + retry SEKALI bila permission ditolak.
// buildData(uid) mesti pulangkan objek session (path uid & data sentiasa selari).
// Pulangkan uid anon yang BERJAYA ditulis.
async function writeSessionAnon(schoolId, buildData) {
  let uid = await ensureAnonAuth()
  try {
    await setDoc(doc(db, 'tenants', schoolId, 'sessions', uid), buildData(uid))
    return uid
  } catch (err) {
    if (!isPermissionError(err)) throw err
    // Token mungkin belum selari — sahkan auth semula & cuba SEKALI lagi.
    uid = await ensureAnonAuth()
    try {
      await setDoc(doc(db, 'tenants', schoolId, 'sessions', uid), buildData(uid))
      return uid
    } catch (err2) {
      if (isPermissionError(err2)) {
        throw new Error('Sesi tidak dapat disahkan. Sila muat semula halaman (tekan F5) dan cuba log masuk sekali lagi.')
      }
      throw err2
    }
  }
}

// ── Pulih sesi anon (pencatat/PP) bila token hilang ──────────────────────────
//
// Dipanggil oleh useSessionGuard bila token Firebase tidak lagi selari dengan
// `anonUid` dalam `gp_session` (token luput, tab didua-kan, peranti tidur lama).
// Ia sign-in anon SEMULA, tulis session doc baharu, dan kemas kini `gp_session`
// dengan anonUid terkini — pengguna terus bekerja tanpa taip PIN lagi.
//
// PIN tidak disemak semula di sini dengan sengaja: sesi asal SUDAH disahkan
// dengan PIN, dan `gp_session` per-tab tidak boleh dicapai oleh tenant lain.
// Rules tetap menguatkuasakan kesahihan — untuk pencatat, `userDocId`+`kodAkses`
// mesti wujud dalam tenant; untuk PP, `kodSekolah` mesti wujud. Sesi yang telah
// dipadam pentadbir akan GAGAL di rules, jadi tiada laluan pintas keselamatan.
export async function pulihSesiAnon(sesi) {
  if (!sesi?.schoolId || !sesi?.role) throw new Error('Sesi tidak lengkap.')

  const { schoolId, role } = sesi
  const lapan = () => Timestamp.fromMillis(Date.now() + 8 * 60 * 60 * 1000)

  let anonUid
  if (role === 'pencatat') {
    if (!sesi.userDocId && !sesi.uid) throw new Error('Sesi pencatat tidak lengkap.')
    anonUid = await writeSessionAnon(schoolId, () => ({
      role:      'pencatat',
      schoolId,
      kodAkses:  sesi.kodAkses || '',
      userDocId: sesi.userDocId || sesi.uid,
      ...(sesi.pinHash ? { pinHash: sesi.pinHash } : {}),
      createdAt: serverTimestamp(),
      expireAt:  lapan(),
    }))
  } else if (role === 'pengurus') {
    if (!sesi.kodSekolah) throw new Error('Sesi pengurus tidak lengkap.')
    anonUid = await writeSessionAnon(schoolId, () => ({
      role:       'pengurus',
      schoolId,
      kodSekolah: sesi.kodSekolah,
      ...(sesi.pinHash ? { pinHash: sesi.pinHash } : {}),
      createdAt:  serverTimestamp(),
      expireAt:   lapan(),
    }))
  } else {
    throw new Error('Peranan tidak menyokong pemulihan sesi anon.')
  }

  // Selaraskan gp_session dengan anonUid baharu — kalau tidak, logout nanti
  // cuba padam session doc lama yang sudah tiada.
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (raw) {
      const s = JSON.parse(raw)
      s.anonUid  = anonUid
      s._savedAt = Date.now()
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
    }
  } catch { /* bukan kritikal */ }

  return anonUid
}

// ── Login — Email + Password (Firebase Auth) ──────────────────────────────────

export async function loginWithEmail(email, password) {
  const emailClean = email.trim().toLowerCase()
  const attemptKey = `email_${emailClean}`

  await checkRateLimit(attemptKey)

  let cred
  try {
    cred = await signInWithEmailAndPassword(auth, emailClean, password)
  } catch (err) {
    await recordFailedAttempt(attemptKey, emailClean)
    throw err
  }

  // Baca role dari Firestore
  const userSnap = await getDoc(doc(db, 'users', cred.user.uid))
  if (!userSnap.exists()) {
    // First-run superadmin: rekod Firestore belum wujud — redirect ke setup
    if (SUPERADMIN_EMAIL && emailClean === SUPERADMIN_EMAIL.toLowerCase()) {
      const session = {
        uid:      cred.user.uid,
        email:    emailClean,
        name:     '',
        role:     'pending_setup',
        schoolId: '',
        isAktif:  true,
      }
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
      return session
    }
    await firebaseSignOut(auth)
    throw Object.assign(new Error('User record not found.'), { code: 'auth/user-not-found' })
  }

  const userData = userSnap.data()

  // Superadmin WAJIB guna butang Google (rules hanya terima akaun Google emel superadmin)
  if (userData.role === 'superadmin') {
    await firebaseSignOut(auth)
    throw Object.assign(new Error('Superadmin sila guna butang "Log masuk dengan Google".'), { code: 'superadmin-google' })
  }

  if (userData.isAktif === false) {
    await firebaseSignOut(auth)
    throw Object.assign(new Error('Account is inactive. Contact admin.'), { code: 'auth/user-disabled' })
  }

  // Semak expiry langganan (admin sahaja, superadmin tidak kena had)
  if (userData.role === 'admin' && userData.schoolId) {
    try {
      const tenantSnap = await getDoc(doc(db, 'tenants', userData.schoolId))
      if (tenantSnap.exists()) {
        const tenant = tenantSnap.data()
        const expiry = tenant.tarikhExpiry?.toMillis?.() || 0
        if (expiry > 0 && expiry < Date.now()) {
          // Auto-suspend supaya public landing + pencatat + PP juga terus block
          if (tenant.status !== 'suspended') {
            updateDoc(doc(db, 'tenants', userData.schoolId), { status: 'suspended', autoSuspendPada: serverTimestamp() }).catch(() => {})
            if (tenant.slug) {
              updateDoc(doc(db, 'slugIndex', tenant.slug), { aktif: false }).catch(() => {})
            }
          }
          await firebaseSignOut(auth)
          throw Object.assign(
            new Error('Langganan sistem telah tamat. Sila hubungi Gold Podium untuk memperbaharui.'),
            { code: 'auth/account-expired' }
          )
        }
        if (tenant.status === 'suspended') {
          await firebaseSignOut(auth)
          throw Object.assign(
            new Error('Akaun sekolah telah digantung. Sila hubungi Gold Podium.'),
            { code: 'auth/account-suspended' }
          )
        }
      }
    } catch (err) {
      if (err.code === 'auth/account-expired' || err.code === 'auth/account-suspended') throw err
      // Firestore error — biarkan login teruskan
    }
  }

  // Semak superadmin — alert jika device baru
  if (userData.role === 'superadmin') {
    const lastDevice = userData.lastDevice || ''
    const thisDevice = navigator.userAgent.slice(0, 100)
    if (lastDevice && lastDevice !== thisDevice) {
      alertSuperadminNewDevice(emailClean)
    }
    // Simpan device semasa
    try {
      await updateDoc(doc(db, 'users', cred.user.uid), {
        lastDevice: thisDevice,
        lastLogin: serverTimestamp(),
      })
    } catch { /* bukan kritikal */ }
  }

  await clearAttempts(attemptKey)

  const session = {
    uid:                cred.user.uid,
    email:              cred.user.email || emailClean,
    name:               cred.user.displayName || '',
    role:               userData.role,
    schoolId:           userData.schoolId || '',
    isAktif:            userData.isAktif !== false,
    mustChangePassword: userData.mustChangePassword === true,
  }

  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  return session
}

// ── Login — Superadmin (Google sahaja) ────────────────────────────────────────
// Akaun Google mesti = SUPERADMIN_EMAIL (rules: isEmelSuperadmin). Akaun lain → log keluar.
// Firebase satu-akaun-satu-emel: akaun emel+kata laluan lama dipaut ke Google → uid kekal.

export async function loginSuperadminGoogle() {
  let u
  try { u = (await signInWithPopup(auth, new GoogleAuthProvider())).user }
  catch (e) {
    if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') throw new Error('Log masuk dibatalkan.')
    if (e?.code === 'auth/popup-blocked') throw new Error('Tetingkap Google disekat oleh pelayar. Benarkan pop-up untuk laman ini, kemudian cuba lagi.')
    if (e?.code === 'auth/operation-not-allowed') throw new Error('Log masuk Google belum dihidupkan di Firebase Console (Authentication → Sign-in method → Google).')
    if (e?.code === 'auth/network-request-failed') throw new Error('Tiada sambungan internet. Cuba lagi.')
    throw new Error('Log masuk Google gagal. Cuba lagi.')
  }

  const emel = (u.email || '').toLowerCase()
  if (!SUPERADMIN_EMAIL || emel !== SUPERADMIN_EMAIL.toLowerCase() || !u.emailVerified) {
    await firebaseSignOut(auth)
    throw new Error(`Akaun ${emel || 'ini'} bukan superadmin. Admin sekolah sila guna emel + kata laluan.`)
  }

  const ref  = doc(db, 'users', u.uid)
  let snap = await getDoc(ref)
  if (!snap.exists()) {
    // uid Google baharu (akaun lama tidak dipaut) — cipta doc superadmin (rules: emel superadmin sahaja)
    await setDoc(ref, {
      uid: u.uid, email: emel, name: u.displayName || emel,
      role: 'superadmin', schoolId: '', isAktif: true, createdAt: serverTimestamp(),
    })
    snap = await getDoc(ref)
  }
  const userData = snap.data()
  if (userData.role !== 'superadmin') {
    await firebaseSignOut(auth)
    throw new Error('Akaun ini bukan superadmin.')
  }

  const lastDevice = userData.lastDevice || ''
  const thisDevice = navigator.userAgent.slice(0, 100)
  if (lastDevice && lastDevice !== thisDevice) alertSuperadminNewDevice(emel)
  try {
    await updateDoc(ref, { lastDevice: thisDevice, lastLogin: serverTimestamp() })
  } catch { /* bukan kritikal */ }

  const session = {
    uid:      u.uid,
    email:    emel,
    name:     u.displayName || userData.name || '',
    role:     'superadmin',
    schoolId: '',
    isAktif:  true,
  }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  return session
}

// ── Logout ────────────────────────────────────────────────────────────────────

// Log keluar TAB INI sahaja.
// Firebase Auth guna browserSessionPersistence (lihat firebase/config.js), jadi
// firebaseSignOut hanya menyentuh sesi tab semasa — tab lain (peranan/tenant
// berbeza) tidak terjejas. JANGAN kembalikan persistence ke localStorage; kalau
// dikembalikan, logout di sini akan membunuh sesi semua tab serentak.
export async function logoutAll() {
  // Padam session doc dulu (sebelum sign out — perlu request.auth untuk delete)
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (raw) {
      const s = JSON.parse(raw)
      if (s.anonUid && s.schoolId) {
        await deleteDoc(doc(db, 'tenants', s.schoolId, 'sessions', s.anonUid))
      }
    }
  } catch { /* abaikan — session doc mungkin dah expired via TTL */ }

  sessionStorage.removeItem(SESSION_KEY)
  sessionStorage.removeItem('gp_kej_aktif')
  sessionStorage.removeItem('gp_view_school')
  try { await firebaseSignOut(auth) } catch { /* abaikan */ }
}

// ── Claim superadmin (first run) ──────────────────────────────────────────────

export async function claimSuperadmin(uid, email, name) {
  const snap = await getCountFromServer(
    query(collection(db, 'users'), where('role', '==', 'superadmin'))
  )
  if (snap.data().count > 0) throw new Error('Superadmin already exists.')

  // Sahkan email betul — kena match VITE_SUPERADMIN_EMAIL
  if (SUPERADMIN_EMAIL && email.toLowerCase() !== SUPERADMIN_EMAIL.toLowerCase()) {
    throw new Error('This email is not authorized as superadmin.')
  }

  const data = {
    uid, email, name: name || email,
    role: 'superadmin',
    schoolId: '',
    isAktif: true,
    createdAt: serverTimestamp(),
  }
  await setDoc(doc(db, 'users', uid), data)
  return data
}

// ── Generate password sementara ───────────────────────────────────────────────

export function generateTempPassword() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let pass = ''
  for (let i = 0; i < 10; i++) {
    pass += chars[Math.floor(Math.random() * chars.length)]
  }
  return `GP-${pass}`
}

// ── Superadmin create akaun admin sekolah ────────────────────────────────────

// Jana slug dari nama sekolah (cth: "SK Astana" → "sk-astana")
function janaSlug(nama) {
  return nama
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')   // buang aksara khas
    .replace(/\s+/g, '-')        // spasi → tanda sempang
    .replace(/-+/g, '-')         // double sempang → satu
    .replace(/^-|-$/g, '')       // buang sempang tepi
    .slice(0, 30)                 // had 30 aksara
}

// Semak jika slug sudah digunakan — doc ID = slug, getDoc lebih cepat
// Laluan sistem — tidak boleh jadi slug sekolah (bertembung dengan route App.jsx)
const SLUG_DIKHASKAN = ['admin', 'login', 'superadmin', 'dashboard', 'pengurus', 'tukar-password', 'privasi', 'syarat', 'demo']

async function slugUnik(slug) {
  const snap = await getDoc(doc(db, 'slugIndex', slug))
  if (!snap.exists()) return slug

  for (let i = 2; i <= 99; i++) {
    const percubaan = `${slug}-${i}`
    const s = await getDoc(doc(db, 'slugIndex', percubaan))
    if (!s.exists()) return percubaan
  }
  return `${slug}-${Date.now()}`
}

// ── Superadmin: edit maklumat sekolah (SuperadminPanel → ⋯ → Edit Maklumat) ──

export async function kemaskiniMaklumatSekolah(schoolId, { namaSekolah, daerah, namaAdmin }) {
  await updateDoc(doc(db, 'tenants', schoolId), {
    namaSekolah: namaSekolah.trim(),
    daerah:      daerah.trim(),
    namaAdmin:   namaAdmin.trim(),
    dikemaskinPada: serverTimestamp(),
  })
}

// Tukar URL sekolah. slugIndex/{lama} DIPADAM — pautan/QR lama terus mati (pengguna sudah
// diberi amaran dalam modal). Batch: slugIndex baharu + padam lama + tenants.slug serentak.
export async function tukarSlugSekolah(schoolId, slugLama, slugInput) {
  const slugBaru = janaSlug(slugInput || '')
  if (!slugBaru) throw new Error('Slug tidak sah — guna huruf kecil, angka dan sempang sahaja.')
  if (slugBaru === slugLama) return slugBaru
  if (SLUG_DIKHASKAN.includes(slugBaru)) throw new Error(`"${slugBaru}" dikhaskan untuk sistem. Pilih slug lain.`)
  if ((await getDoc(doc(db, 'slugIndex', slugBaru))).exists()) throw new Error(`Slug "${slugBaru}" sudah digunakan sekolah lain.`)

  const lamaSnap = slugLama ? await getDoc(doc(db, 'slugIndex', slugLama)) : null
  const batch = writeBatch(db)
  batch.set(doc(db, 'slugIndex', slugBaru), {
    schoolId,
    aktif:     lamaSnap?.exists() ? lamaSnap.data().aktif !== false : true,
    createdAt: serverTimestamp(),
  })
  if (lamaSnap?.exists()) batch.delete(doc(db, 'slugIndex', slugLama))
  batch.update(doc(db, 'tenants', schoolId), { slug: slugBaru, slugLama: slugLama || null, dikemaskinPada: serverTimestamp() })
  await batch.commit()
  return slugBaru
}

// Tukar e-mel log masuk admin. Pelanggan TIDAK boleh tukar e-mel Firebase Auth akaun lain
// (perlu Admin SDK) — jadi cipta akaun BAHARU (kata laluan sementara, wajib tukar) dan
// matikan akaun lama (users.isAktif=false → login.js tolak). Akaun Auth lama kekal wujud
// (e-mel lama tidak boleh didaftar semula). Cipta dulu: gagal = tiada apa-apa berubah.
export async function tukarEmelAdmin(schoolId, emelInput) {
  const emelBaru = emelInput.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emelBaru)) throw new Error('Format emel tidak sah. Contoh: admin@sekolah.edu.my')

  const privRef  = doc(db, 'tenants', schoolId, '_private', 'admin')
  const privSnap = await getDoc(privRef)
  const priv     = privSnap.exists() ? privSnap.data() : {}
  if (priv.emelAdmin === emelBaru) throw new Error('Emel baharu sama dengan emel semasa.')

  // Admin lama: adminUid dalam _private; tenant lama tanpa medan → cari ikut schoolId
  let uidLama = priv.adminUid ? [priv.adminUid] : []
  if (uidLama.length === 0) {
    const snap = await getDocs(query(collection(db, 'users'), where('schoolId', '==', schoolId), where('role', '==', 'admin')))
    uidLama = snap.docs.map(d => d.id)
  }

  const tempPassword = generateTempPassword()
  let cred
  try {
    cred = await createUserWithEmailAndPassword(secondaryAuth, emelBaru, tempPassword)
  } catch (err) {
    if (err.code === 'auth/email-already-in-use') throw new Error('Emel ini sudah didaftarkan. Guna emel lain.')
    throw err
  }
  const uidBaru = cred.user.uid
  await firebaseSignOut(secondaryAuth)

  await setDoc(doc(db, 'users', uidBaru), {
    uid: uidBaru, role: 'admin', schoolId, isAktif: true, mustChangePassword: true,
    menggantikan: uidLama, createdAt: serverTimestamp(),
  })
  for (const uid of uidLama) {
    if (uid === uidBaru) continue
    await updateDoc(doc(db, 'users', uid), { isAktif: false, digantiOleh: uidBaru, dinyahaktifPada: serverTimestamp() }).catch(() => {})
  }
  await setDoc(privRef, {
    adminUid: uidBaru, emelAdmin: emelBaru, emelLama: priv.emelAdmin || null, emelDitukarPada: serverTimestamp(),
  }, { merge: true })

  return { email: emelBaru, tempPassword }
}

export async function createAdminAccount({ namaSekolah, emelAdmin, namaAdmin, daerah, tarikhMula, tarikhExpiry, slugCustom }) {
  const emailClean = emelAdmin.trim().toLowerCase()

  // Jana schoolId unik
  const schoolId = `skl_${Date.now()}`

  // Jana slug unik
  const slugAsas = slugCustom ? janaSlug(slugCustom) : janaSlug(namaSekolah)
  const slug = await slugUnik(slugAsas)

  // Jana password sementara
  const tempPassword = generateTempPassword()

  const mula   = tarikhMula   ? new Date(tarikhMula)   : new Date()
  const expiry = tarikhExpiry ? new Date(tarikhExpiry) : (() => { const d = new Date(mula); d.setFullYear(d.getFullYear() + 1); return d })()

  // Cipta Firebase Auth user guna secondaryAuth (superadmin tidak log keluar)
  let cred
  try {
    cred = await createUserWithEmailAndPassword(secondaryAuth, emailClean, tempPassword)
  } catch (err) {
    if (err.code === 'auth/email-already-in-use') {
      throw new Error('Emel ini sudah didaftarkan. Guna emel lain.')
    }
    throw err
  }

  const uid = cred.user.uid

  // Log keluar dari secondaryAuth (jaga keselamatan)
  await firebaseSignOut(secondaryAuth)

  // Simpan dalam Firestore — users doc
  await setDoc(doc(db, 'users', uid), {
    uid,
    role:               'admin',
    schoolId,
    isAktif:            true,
    mustChangePassword: true,
    createdAt:          serverTimestamp(),
  })

  // Simpan dalam Firestore — tenants doc
  await setDoc(doc(db, 'tenants', schoolId), {
    schoolId,
    namaSekolah:  namaSekolah.trim(),
    daerah:       daerah.trim(),
    namaAdmin:    namaAdmin.trim(),
    slug,
    tarikhMula:   Timestamp.fromDate(mula),
    tarikhExpiry: Timestamp.fromDate(expiry),
    status:       'active',
    createdAt:    serverTimestamp(),
  })

  // Data sensitif admin — subcollection private (rules: superadmin sahaja)
  await setDoc(doc(db, 'tenants', schoolId, '_private', 'admin'), {
    adminUid:  uid,
    emelAdmin: emailClean,
    createdAt: serverTimestamp(),
  })

  // slugIndex — pointer sahaja, tiada data redundant
  await setDoc(doc(db, 'slugIndex', slug), {
    schoolId,
    aktif:     true,
    createdAt: serverTimestamp(),
  })

  // Jenis institusi dinamik — tenant baru mula KOSONG (urus jenis 100% sendiri).
  // Doc WUJUD (walau list:[]) = penanda tenant baru → tiada fallback SR/SM/PPKI.
  // Tenant lama (doc TIADA) kekal guna fallback — jangan tulis doc ini untuk mereka.
  await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'jenisSekolah'), {
    list:      [],
    createdAt: serverTimestamp(),
  })

  // Tenant baru daftar murid TANPA No KP (PDPA) — Nama · Jantina · Tahun Lahir, ID automatik.
  // Tenant lama (doc TIADA) kekal wajib No KP — lihat utils/tetapanMurid.js.
  await setDoc(doc(db, 'tenants', schoolId, 'tetapan', 'pendaftaran'), {
    pakaiNoKP: false,
    createdAt: serverTimestamp(),
  })

  return {
    uid,
    schoolId,
    slug,
    email:        emailClean,
    tempPassword,
    loginUrl:     `${APP_URL}/${slug}`,
    tarikhMula:   mula.toLocaleDateString('ms-MY'),
    tarikhExpiry: expiry.toLocaleDateString('ms-MY'),
  }
}

// ── Login Pencatat — kodAkses + PIN + Anonymous Auth ─────────────────────────

export async function loginPencatat(slug, kodAkses, pin) {
  // 1. Resolve slug → schoolId
  const slugSnap = await getDoc(doc(db, 'slugIndex', slug))
  if (!slugSnap.exists() || !slugSnap.data().aktif) {
    throw new Error('Kod sekolah tidak dijumpai. Semak ejaan dengan pentadbir.')
  }
  const schoolId = slugSnap.data().schoolId

  // 2. Rate limit per kodAkses
  const attemptKey = `pencatat_${schoolId}_${kodAkses}`
  await checkRateLimit(attemptKey)

  // 3. Cari user — indeks `kodAkses/{KOD}` (get sahaja, TIADA pinHash). Tenant yang belum
  //    diindeks (admin belum buka Pengurusan Pengguna) → cara lama: query koleksi users.
  let userDocId = null
  let userData  = null
  const idx = kodAksesSah(kodAkses)
    ? await getDoc(doc(db, 'tenants', schoolId, 'kodAkses', kodAkses)).catch(() => null)
    : null
  if (idx?.exists()) {
    userDocId = idx.data().userDocId
    userData  = { nama: idx.data().nama, role: idx.data().role, isAktif: idx.data().isAktif }
  } else {
    const usersSnap = await getDocs(
      query(collection(db, 'tenants', schoolId, 'users'), where('kodAkses', '==', kodAkses))
    ).catch(() => null)
    if (usersSnap && !usersSnap.empty) {
      userDocId = usersSnap.docs[0].id
      userData  = usersSnap.docs[0].data()
    }
  }
  if (!userDocId) {
    await recordFailedAttempt(attemptKey)
    throw new Error('Kod akses tidak dijumpai.')
  }

  if (userData.isAktif === false) {
    throw new Error('Akaun ini tidak aktif. Hubungi pentadbir sekolah.')
  }

  // 4. Verify PIN — semak di klien bila doc users masih boleh dibaca; bila rules sudah
  //    menutup bacaan users, rules sesi yang membanding pinHash (lihat firestore.rules).
  const pinHash = await hashPin(pin)
  if (!userData.pinHash) {
    const u = await getDoc(doc(db, 'tenants', schoolId, 'users', userDocId)).catch(() => null)
    if (u?.exists()) userData = { ...userData, ...u.data() }
  }
  if (userData.pinHash && pinHash !== userData.pinHash) {
    await recordFailedAttempt(attemptKey)
    throw new Error('PIN tidak betul.')
  }

  // 5+6. Sign in anonymously (buang sesi bukan-anon dulu + tunggu token selari)
  // & tulis session doc dengan retry — elak race "Missing or insufficient
  // permissions". Tiap pencatat dapat token unik walaupun kongsi PIN yang sama.
  //    Path: tenants/{schoolId}/sessions/{anonUid}
  //    Rules cegah cross-tenant: anonUid dari Sekolah A tak boleh cipta session di Sekolah B
  let anonUid
  try {
    anonUid = await writeSessionAnon(schoolId, () => ({
      role:      userData.role || 'pencatat',
      schoolId,
      kodAkses,
      userDocId,
      pinHash,
      createdAt: serverTimestamp(),
      expireAt:  Timestamp.fromMillis(Date.now() + 8 * 60 * 60 * 1000),
    }))
  } catch (e) {
    // PIN tidak dapat disemak di klien → penolakan rules bermaksud PIN salah
    if (!userData.pinHash) { await recordFailedAttempt(attemptKey); throw new Error('PIN tidak betul.') }
    throw e
  }

  await clearAttempts(attemptKey)

  // 7. Bina session
  return {
    uid:        userDocId,
    anonUid:    anonUid,
    pinHash,                 // pulihSesiAnon perlu bila rules sesi menyemak pinHash
    email:      userData.email || '',
    name:       userData.nama  || kodAkses,
    role:       userData.role  || 'pencatat',
    schoolId,
    schoolSlug: slug,
    kodAkses,
    isAktif:    true,
    _savedAt:   Date.now(),
  }
}

// ── Login Pengurus Pasukan (kodSekolah + PIN, tanpa Firebase Auth) ─────────────

export async function loginPengurus(schoolId, kodSekolah, pin, schoolSlug = '') {
  const kodBersih = kodSekolah.trim().toUpperCase()

  // 1. Rate limit
  const attemptKey = `pengurus_${schoolId}_${kodBersih}`
  await checkRateLimit(attemptKey)

  // 2. Cari sekolah doc
  const sekolahSnap = await getDoc(doc(db, 'tenants', schoolId, 'sekolah', kodBersih))
  if (!sekolahSnap.exists()) {
    await recordFailedAttempt(attemptKey)
    throw new Error('Kod sekolah tidak dijumpai.')
  }

  const sekolahData = sekolahSnap.data()

  if (sekolahData.isAktif === false) {
    throw new Error('Sekolah ini tidak aktif. Hubungi pentadbir.')
  }

  // 3. Verify PIN — di klien selagi sekolah.pinHash masih wujud (fasa A). Selepas migrasi
  //    (fasa B) hash hanya dalam `pinPP/{kod}` (admin sahaja) → rules sesi yang membanding.
  const pinHash = await hashPin(pin)
  if (sekolahData.pinHash && pinHash !== sekolahData.pinHash) {
    await recordFailedAttempt(attemptKey)
    throw new Error('PIN tidak betul.')
  }

  // Sign in anonymously (buang sesi bukan-anon dulu + tunggu token selari) —
  // elak race "Missing or insufficient permissions" pada write session di bawah.
  // Tulis session doc — Firestore rules sahkan kodSekolah wujud dalam tenant
  //    Path: tenants/{schoolId}/sessions/{anonUid}
  let anonUid
  try {
    anonUid = await writeSessionAnon(schoolId, () => ({
      role:       'pengurus',
      schoolId,
      kodSekolah: kodBersih,
      pinHash,                  // rules fasa B banding dengan pinPP/{kod}
      createdAt:  serverTimestamp(),
      expireAt:   Timestamp.fromMillis(Date.now() + 8 * 60 * 60 * 1000),
    }))
  } catch (e) {
    // PIN tidak dapat disemak di klien → penolakan rules bermaksud PIN salah / belum ditetapkan
    if (!sekolahData.pinHash) {
      await recordFailedAttempt(attemptKey)
      throw new Error('PIN tidak betul atau belum ditetapkan. Hubungi pentadbir sekolah jika lupa PIN.')
    }
    throw e
  }
  await clearAttempts(attemptKey)

  // schoolSlug disimpan dalam session — digunakan oleh RequirePengurus untuk
  // semak URL slug match session sekolah (cegah konflik multi-tenant)
  return {
    uid:         `pengurus_${schoolId}_${kodBersih}`,
    anonUid:     anonUid,
    email:       sekolahData.email || '',
    name:        sekolahData.namaSekolah || kodBersih,
    role:        'pengurus',
    schoolId,
    schoolSlug:  schoolSlug.toLowerCase().trim(),
    kodSekolah:  kodBersih,
    namaSekolah: sekolahData.namaSekolah || kodBersih,
    pinHash,                 // pulihSesiAnon perlu bila rules sesi PP menyemak pinHash
    isAktif:     true,
    _savedAt:    Date.now(),
  }
}

// ── Tukar password (first login) ──────────────────────────────────────────────

export async function hantarResetPassword(email) {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase())
}

export async function changePasswordFirstTime(currentPassword, newPassword) {
  const user = auth.currentUser
  if (!user) throw new Error('Tiada sesi aktif.')

  if (newPassword.length < 8) throw new Error('Password baru mesti sekurang-kurangnya 8 aksara.')
  if (newPassword === currentPassword) throw new Error('Password baru mesti berbeza dari password lama.')

  // Reauth dulu sebelum tukar password
  const cred = EmailAuthProvider.credential(user.email, currentPassword)
  await reauthenticateWithCredential(user, cred)

  // Tukar password dalam Firebase Auth
  await updatePassword(user, newPassword)

  // Kemaskini Firestore — padam flag mustChangePassword
  await updateDoc(doc(db, 'users', user.uid), {
    mustChangePassword: false,
    passwordChangedAt:  serverTimestamp(),
  })
}
