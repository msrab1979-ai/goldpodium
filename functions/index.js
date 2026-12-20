// Cloud Functions Goldpodium — operasi yang TIDAK boleh dibuat dari klien.
// padamTenant: padam sekolah SEPENUHNYA (Firestore + akaun Firebase Auth admin).
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { setGlobalOptions, logger } from 'firebase-functions/v2'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore, FieldPath } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'

// Firestore di nam5 (US) — function sewilayah: kurang kelewatan + tiada caj rentas wilayah
setGlobalOptions({ region: 'us-central1', maxInstances: 2 })

initializeApp()
const db = getFirestore()
const auth = getAuth()

const EMEL_SUPERADMIN = 'msrab1979@gmail.com'   // sama dengan firestore.rules isEmelSuperadmin()
// Rekod bayaran (Tab Akaun superadmin) SENGAJA dikekalkan walau sekolah dipadam
const SUBKOL_KEKAL = ['langganan_sejarah']

async function pastikanSuperadmin(req) {
  const t = req.auth?.token
  if (!t || t.email !== EMEL_SUPERADMIN || t.email_verified !== true || t.firebase?.sign_in_provider !== 'google.com') {
    throw new HttpsError('permission-denied', 'Superadmin sahaja.')
  }
  const u = await db.doc(`users/${req.auth.uid}`).get()
  if (u.data()?.role !== 'superadmin') throw new HttpsError('permission-denied', 'Superadmin sahaja.')
}

// login_attempts akar: `pencatat_{sid}_*`, `pengurus_{sid}_*` (+ `email_{emel}` admin)
async function refCubaanLogin(sid) {
  const refs = []
  for (const awalan of [`pencatat_${sid}_`, `pengurus_${sid}_`]) {
    const snap = await db.collection('login_attempts')
      .where(FieldPath.documentId(), '>=', awalan)
      .where(FieldPath.documentId(), '<', awalan + '')
      .select().get()
    snap.docs.forEach(d => refs.push(d.ref))
  }
  return refs
}

// Satu sekolah → kosong. Selamat diulang (idempoten): tenant doc tiada pun tetap bersihkan sisa.
async function bersihSatuTenant(sid) {
  const lapor = { schoolId: sid, subkoleksi: 0, akaunAuth: 0, users: 0, slug: 0, cubaanLogin: 0 }
  const tenantRef = db.doc(`tenants/${sid}`)

  // 1. Kumpul uid + emel akaun Auth SEBELUM data dipadam
  const uids = new Set()
  const emel = new Set()
  const usersSnap = await db.collection('users').where('schoolId', '==', sid).get()
  const usersAkar = usersSnap.docs.filter(d => d.data().role !== 'superadmin')
  usersAkar.forEach(d => { uids.add(d.id); if (d.data().email) emel.add(String(d.data().email).toLowerCase()) })
  const priv = await tenantRef.collection('_private').doc('admin').get()
  if (priv.exists) {
    const p = priv.data()
    if (p.adminUid) uids.add(p.adminUid)
    ;[p.emelAdmin, p.emelLama].filter(Boolean).forEach(e => emel.add(String(e).toLowerCase()))
  }
  emel.delete(EMEL_SUPERADMIN)

  // 2. Akaun Firebase Auth (uid + emel → uid). JANGAN sentuh superadmin.
  for (const e of emel) {
    try { uids.add((await auth.getUserByEmail(e)).uid) } catch { /* tiada akaun */ }
  }
  const uidPadam = []
  for (const uid of uids) {
    try {
      const u = await auth.getUser(uid)
      if ((u.email || '').toLowerCase() === EMEL_SUPERADMIN) continue
      uidPadam.push(uid)
    } catch { /* sudah tiada */ }
  }
  if (uidPadam.length) {
    const r = await auth.deleteUsers(uidPadam)
    lapor.akaunAuth = r.successCount
    r.errors.forEach(e => logger.warn('deleteUsers', sid, e.error?.message))
  }

  // 3. Semua subkoleksi tenant (senarai DINAMIK — termasuk koleksi lama/tanpa rules) kecuali rekod bayaran
  const bulk = db.bulkWriter()
  for (const col of await tenantRef.listCollections()) {
    if (SUBKOL_KEKAL.includes(col.id)) continue
    await db.recursiveDelete(col, bulk)
    lapor.subkoleksi++
  }

  // 4. Doc akar berkaitan
  usersAkar.forEach(d => bulk.delete(d.ref)); lapor.users = usersAkar.length
  const slugSnap = await db.collection('slugIndex').where('schoolId', '==', sid).select().get()
  slugSnap.docs.forEach(d => bulk.delete(d.ref)); lapor.slug = slugSnap.size
  const cubaan = await refCubaanLogin(sid)
  for (const e of emel) cubaan.push(db.doc(`login_attempts/email_${e}`))
  cubaan.forEach(r => bulk.delete(r)); lapor.cubaanLogin = cubaan.length
  bulk.delete(tenantRef)
  await bulk.close()

  logger.info('padamTenant', lapor)
  return lapor
}

// { schoolId } → padam satu sekolah.  { yatim: true } → cari sisa sekolah yang sudah dipadam
// (doc users admin/guru yang tenantnya tiada) dan bersihkan.
export const padamTenant = onCall({ timeoutSeconds: 540, memory: '512MiB' }, async req => {
  await pastikanSuperadmin(req)
  const { schoolId, yatim } = req.data || {}

  if (yatim) {
    // Sumber 1: users admin/guru yang tenantnya tiada. Sumber 2: doc tenant "hantu" (doc sudah
    // dipadam tapi subkoleksi tertinggal, cth `sessions` — padam klien lama melangkaunya).
    const snap = await db.collection('users').where('role', 'in', ['admin', 'teacher']).select('schoolId').get()
    const sids = new Set(snap.docs.map(d => d.data().schoolId).filter(Boolean))
    for (const ref of await db.collection('tenants').listDocuments()) sids.add(ref.id)
    const hasil = []
    for (const sid of sids) {
      if ((await db.doc(`tenants/${sid}`).get()).exists) continue
      const h = await bersihSatuTenant(sid)
      // Hantu yang tinggal rekod bayaran SAHAJA (sengaja dikekalkan) — bukan sisa
      if (h.subkoleksi || h.akaunAuth || h.users || h.slug || h.cubaanLogin) hasil.push(h)
    }
    return { hasil }
  }

  if (typeof schoolId !== 'string' || !schoolId || schoolId.includes('/')) {
    throw new HttpsError('invalid-argument', 'schoolId tidak sah.')
  }
  return { hasil: [await bersihSatuTenant(schoolId)] }
})
