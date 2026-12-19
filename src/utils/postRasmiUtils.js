/**
 * postRasmiUtils.js
 * ─────────────────
 * Logic post-rasmi yang dikongsi antara KeputusanRasmi (admin) dan
 * InputKeputusan (pencatat).
 *
 * Fungsi utama:
 *   runPostRasmi(db, heatDoc, acaraDoc, kejId, config)
 *
 * Config:
 *   schoolId          — tenant ID (WAJIB untuk GP multi-tenant)
 *   mataPingat        — { 1: 5, 2: 3, 3: 2, 4: 1 }  (dari kejohanan doc)
 *   bilanganKedudukan — bilangan kedudukan yang dapat medal_tally (default 8)
 *   peringkatKej      — 'S' | 'D' | 'N' | 'K'  (peringkat kejohanan)
 *   grantMedal        — boolean (adakah heat ini layak bagi medal)
 *   isRelay           — boolean
 *   onPesertaPatch    — callback(pesertaPatched) untuk update UI state (optional)
 *
 * GP Paths (multi-tenant):
 *   tenants/{schoolId}/kejohanan/{kejId}/heat/{heatId}          — heat FLAT
 *   tenants/{schoolId}/kejohanan/{kejId}/mata_olahragawan/{id}  — mata atlet
 *   tenants/{schoolId}/kejohanan/{kejId}/medal_tally/{id}       — tally sekolah
 *   tenants/{schoolId}/rekod/{rekodKey}                         — rekod kejohanan
 */

import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, increment, writeBatch, runTransaction,
} from 'firebase/firestore'
import { resolveIsLompatTinggi } from './startListPdfUtils'
import { getDocsPelayan, luarTalian } from './bacaPelayan'

// ─── Konstanta ────────────────────────────────────────────────────────────────
const NAMA_PINGAT = { 1: 'emas', 2: 'perak', 3: 'gangsa', 4: 'tempat4', 5: 'tempat5' }
const DEFAULT_MATA_PINGAT = { 1: 5, 2: 3, 3: 2, 4: 1 }

// ─── Keputusan "kedudukan sahaja" (tanpa masa/jarak) ──────────────────────────
// Kejohanan rumah sukan / kanak-kanak kadang tiada jam — pencatat pilih Kddk sahaja.
// Sah di SEMUA peringkat. Saringan: atlet Kddk sahaja layak via Best Heat sahaja
// (wildcard perlukan masa — finalistUtils). Rekod tetap perlukan masa.
// Atlet ada keputusan: masa/jarak > 0, ATAU Kddk diisi
export function adaKeputusan(p) {
  if (['DNS', 'DNF', 'DQ'].includes(p.status)) return false
  if (p.keputusan != null && Number(p.keputusan) > 0) return true
  return Number(p.kedudukan) > 0
}

// Pembanding awal untuk sort finishers: atlet tanpa masa diletak SELEPAS atlet
// bermasa, sesama mereka ikut Kddk. Pulang null bila kedua-dua ada masa
// (caller teruskan sort ikut masa/jarak seperti biasa).
export function bandingTanpaMasa(a, b) {
  const aAda = Number(a.keputusan) > 0
  const bAda = Number(b.keputusan) > 0
  if (aAda && bAda) return null
  if (aAda !== bAda) return aAda ? -1 : 1
  return (Number(a.kedudukan) || 0) - (Number(b.kedudukan) || 0)
}

export function rekodKeyStr(namaAcara, jantina, kategoriKod, peringkat) {
  // Normalize nama acara supaya format konsisten:
  // "5000 METER" → "5000M", "5000 M" → "5000M", "5000METER" → "5000M"
  // Elak duplicate rekod sebab format penulisan berbeza
  const normalized = String(namaAcara || '')
    .toUpperCase()
    .replace(/(\d)\s*METER\b/g, '$1M')   // "5000 METER" / "5000METER" → "5000M"
    .replace(/(\d)\s+M\b/g, '$1M')        // "5000 M" → "5000M"
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_]/g, '_')
  return [normalized, jantina, kategoriKod, peringkat]
    .join('_').toUpperCase().replace(/[^A-Z0-9_]/g, '_').replace(/_+/g, '_')
}

/**
 * Jalankan proses selepas keputusan RASMI:
 *   1. Kira rank + mata olahragawan
 *   2. Kemas kini medal_tally
 *   3. Detect rekod baru (tuntutan)
 *   4. Patch peserta dalam heat doc dengan pecahRekod flag
 */
export async function runPostRasmi(db, heatDoc, acaraDoc, kejId, config = {}) {
  const {
    schoolId          = '',
    mataPingat        = DEFAULT_MATA_PINGAT,
    bilanganKedudukan = 8,
    peringkatKej      = 'D',
    grantMedal        = false,
    isRelay           = acaraDoc.isRelay || acaraDoc.jenisAcara === 'relay',
    onPesertaPatch    = null,
  } = config

  // ── Path helpers (GP multi-tenant) ──────────────────────────────────────────
  // schoolId WAJIB ada — jika kosong, postRasmi tidak akan tulis apa-apa ke Firestore
  const tPath  = (col, id)      => doc(db, 'tenants', schoolId, 'kejohanan', kejId, col, id)
  const rekodP = (key)          => doc(db, 'tenants', schoolId, 'rekod', key)

  const pecahRekodMap      = {} // noBib     → peringkat (individu) — pecah rekod
  const pecahRekodRelayMap = {} // kodSekolah → peringkat (relay) — pecah rekod
  const samaiRekodMap      = {} // noBib     → peringkat (individu) — samai rekod
  const samaiRekodRelayMap = {} // kodSekolah → peringkat (relay) — samai rekod

  // namaSekolah — cuba peserta doc, fallback ke sekolah collection map (fetched di bawah).
  // Kalau peserta relay tak simpan namaSekolah, kod fallback ke kodSekolah (TBA2001) tak elok
  // untuk rekod display. Sekolah map load once, cache per postRasmi call.
  const sekolahNamaMap = {}
  try {
    const { collection: coll, getDocs: gd } = await import('firebase/firestore')
    const sekSnap = await gd(coll(db, 'tenants', schoolId, 'sekolah'))
    sekSnap.docs.forEach(d => { sekolahNamaMap[d.id] = d.data().namaSekolah || d.data().nama || d.id })
  } catch { /* fallback ke kodSekolah */ }
  const getNamaSekolah = p => p.namaSekolah || sekolahNamaMap[p.kodSekolah] || p.kodSekolah || ''

  // Kira rank dari keputusan (on-the-fly — lebih tepat dari rankDalamHeat yang mungkin lapuk)
  const isPadang = ['padang_lompat', 'padang_balin'].includes(acaraDoc.jenisAcara)
  const semua    = heatDoc.peserta || []
  const isLompatTinggi = resolveIsLompatTinggi(acaraDoc)
  const finishers = semua
    .filter(p => adaKeputusan(p))
    .sort((a, b) => {
      const tm = bandingTanpaMasa(a, b)
      if (tm !== null) return tm
      if (isPadang) return Number(b.keputusan) - Number(a.keputusan)
      const diff = Number(a.keputusan) - Number(b.keputusan)
      if (diff !== 0) return diff
      // Masa bundar sama — tiebreak 1: masaSebenar
      const aHT = Number(a.masaSebenar) || null
      const bHT = Number(b.masaSebenar) || null
      if (aHT !== null && bHT !== null) return aHT - bHT
      if (aHT !== null) return -1
      if (bHT !== null) return 1
      // Tiebreak 2: kedudukan manual pencatat
      const aK = Number(a.kedudukan) || null
      const bK = Number(b.kedudukan) || null
      if (aK !== null && bK !== null) return aK - bK
      if (aK !== null) return -1
      if (bK !== null) return 1
      return 0
    })
  // Relay guna kodSekolah+pasukanRelay sebagai key; individu guna noBib (bukan noKP — PDPA)
  const pKey = p => isRelay
    ? `${p.kodSekolah || p.lorong}_${p.pasukanRelay || 'A'}`
    : (p.noBib || p.noKP)
  const computedRankMap = new Map()
  // Lompat Tinggi: guna kedudukan manual jika ada (count-back MSSM),
  // fallback auto-suggest (rank sama untuk tinggi sama) bila pencatat tak override.
  // Lain: sequential auto dengan tiebreak masaSebenar → kedudukan manual
  if (isLompatTinggi) {
    // Auto-suggest: rank sama untuk keputusan sama (tie kekal)
    let curRank = 1
    finishers.forEach((p, i) => {
      const suggested = (i > 0 && Number(finishers[i - 1].keputusan) === Number(p.keputusan))
        ? computedRankMap.get(pKey(finishers[i - 1]))
        : curRank
      curRank = i + 2  // next slot ambil kira posisi seterusnya
      // Manual override menang atas auto
      computedRankMap.set(pKey(p), p.kedudukan ? Number(p.kedudukan) : suggested)
    })
  } else {
    // Sequential auto — manual kedudukan override kalau ada (untuk tie custom rank)
    finishers.forEach((p, i) => {
      computedRankMap.set(pKey(p), p.kedudukan ? Number(p.kedudukan) : i + 1)
    })
  }

  // ── Loop peserta ─────────────────────────────────────────────────────────────
  for (const p of semua) {
    const rank      = computedRankMap.get(pKey(p)) || p.rankDalamHeat || null
    const isFlagged = ['DNS','DNF','DQ'].includes(p.status)
    const hasResult = adaKeputusan(p)
    if (!rank || isFlagged || !hasResult) continue

    // ── Mata olahragawan (individu, bukan relay, top 4, fasa final sahaja) ─────
    // Doc ID guna noBib (bukan noKP — PDPA, mata_olahragawan allow read: if true)
    if (grantMedal && !isRelay && p.noBib && rank <= 4) {
      const mata      = mataPingat[rank] ?? 0
      const pingat    = NAMA_PINGAT[rank]
      const mId       = `${p.noBib}_${kejId}`
      const mRef      = tPath('mata_olahragawan', mId)
      const unitAcara = isPadang ? 'm' : 's'
      const acaraKey  = `acaraDetail_${acaraDoc.id}`
      try {
        // Transaction: baca prevDetail + tulis dalam satu operasi atomik.
        // Cegah double-count bila acara SAMA diproses 2 peranti serentak (R1).
        await runTransaction(db, async (tx) => {
          const existingSnap = await tx.get(mRef)
          const existingData = existingSnap.exists() ? existingSnap.data() : {}
          const prevDetail   = existingData[acaraKey]

          const patch = {
            noBib:       p.noBib       || '',
            namaAtlet:   p.namaAtlet   || '',
            kodSekolah:  p.kodSekolah  || '',
            namaSekolah: getNamaSekolah(p),
            jantina:     acaraDoc.jantina    || '',
            kategoriKod: acaraDoc.isTerbuka ? (p.kategoriKod || acaraDoc.kategoriKod || '') : (acaraDoc.kategoriKod || ''),
            kejohananId: kejId,
            [acaraKey]:  { aceraId: acaraDoc.id, namaAcara: acaraDoc.namaAcara, pingat, mata, rank, prestasi: p.keputusan ?? null, unit: unitAcara },
          }
          if (prevDetail) {
            const prevMata   = prevDetail.mata   || 0
            const prevPingat = prevDetail.pingat  || ''
            if (mata !== prevMata)     patch.jumlahMata           = increment(mata - prevMata)
            if (pingat !== prevPingat) {
              patch[`pingat_${prevPingat}`] = increment(-1)
              patch[`pingat_${pingat}`]     = increment(1)
            }
          } else {
            patch.jumlahMata          = increment(mata)
            patch[`pingat_${pingat}`] = increment(1)
          }
          tx.set(mRef, patch, { merge: true })
        })
      } catch (e) { console.warn('mata_olahragawan:', e.message) }
    }

    // ── Medal tally (per sekolah, fasa final sahaja) ─────────────────────────
    if (grantMedal && p.kodSekolah && rank <= Math.min(bilanganKedudukan, 5) && NAMA_PINGAT[rank]) {
      const pingat     = NAMA_PINGAT[rank]
      const tId        = `${p.kodSekolah}_${kejId}`
      const tRef       = tPath('medal_tally', tId)
      // Relay: guna kodSekolah+pasukanRelay; individu: guna noBib → lorong → rank (bukan noKP — PDPA)
      const contribKey = `contrib_${heatDoc.id}_${isRelay ? `${p.kodSekolah}_${p.pasukanRelay || 'A'}` : (p.noBib || p.lorong || rank)}`
      // Relay guna 'RELAY' sebagai katKey supaya breakdown tally papar row berasingan
      const katKey       = isRelay ? 'RELAY' : (acaraDoc.isTerbuka ? (p.kategoriKod || acaraDoc.kategoriKod || '') : (acaraDoc.kategoriKod || ''))
      const katPingat    = `kat_${katKey}_${acaraDoc.jantina}_${pingat}`
      try {
        // Transaction: baca prevContr + tulis dalam satu operasi atomik.
        // Cegah double-count bila acara SAMA diproses 2 peranti serentak (R1).
        await runTransaction(db, async (tx) => {
          const tSnap    = await tx.get(tRef)
          const tData    = tSnap.exists() ? tSnap.data() : {}
          const prevContr = tData[contribKey]

          // noKP TIDAK disimpan dalam medal_tally — public-readable collection
          const tPatch = {
            kodSekolah: p.kodSekolah, namaSekolah: getNamaSekolah(p), kejohananId: kejId,
            [contribKey]: {
              pingat, noBib: p.noBib || null, rank,
              kategoriKod: katKey, jantina: acaraDoc.jantina, isRelay: !!isRelay,
              namaAcara:       acaraDoc.namaAcara || '',
              namaAcaraPendek: acaraDoc.namaAcaraPendek || acaraDoc.namaAcara || '',
            },
          }
          if (prevContr) {
            const prevPingat   = prevContr.pingat      || ''
            const prevKat      = prevContr.kategoriKod || katKey
            const prevJantina  = prevContr.jantina     || acaraDoc.jantina
            const prevKatField = `kat_${prevKat}_${prevJantina}_${prevPingat}`
            // BUG FIX: kalau pingat/kat/jantina berubah — net jumlahPingat = 0
            // Tapi pingat field & kat field perlu shift (undo lama, apply baru)
            // Field SAMA tidak boleh assign 2x dalam object (yg kedua overwrite yg pertama)
            if (prevPingat !== pingat) {
              tPatch[prevPingat] = increment(-1)
              tPatch[pingat]     = increment(1)
            }
            if (prevKatField !== katPingat) {
              tPatch[prevKatField] = increment(-1)
              tPatch[katPingat]    = increment(1)
            }
            // jumlahPingat tidak berubah — 1 contrib = 1 pingat (cuma tukar jenis)
          } else {
            tPatch[pingat]      = increment(1)
            tPatch.jumlahPingat = increment(1)
            tPatch[katPingat]   = increment(1)
          }
          tx.set(tRef, tPatch, { merge: true })
        })
      } catch (e) { console.warn('medal_tally:', e.message) }
    }

    // ── Rekod detection — individu, tempat 1, HANYA acara final/akhir ──
    // Saringan (qf/sf/separuh_akhir) tidak grant rekod supaya tak salah tag
    // rekod baru dari heat saringan yang sepatutnya tak dikira.
    const isPadangAcara = ['padang_lompat', 'padang_balin'].includes(acaraDoc.jenisAcara)
    const isFinalPeringkat = ['akhir', 'final', 'terus_final'].includes(acaraDoc.peringkat || '')
    if (
      isFinalPeringkat && !isRelay && rank === 1 &&
      p.keputusan != null && p.keputusan !== '' &&
      acaraDoc.jantina && acaraDoc.kategoriKod && (acaraDoc.namaAcaraPendek || acaraDoc.namaAcara)
    ) {
      try {
        const unit      = isPadangAcara ? 'm' : 's'
        const rekodNama = acaraDoc.namaAcaraPendek || acaraDoc.namaAcara

        // Cuba pelbagai key format — sama seperti rekodUtils.cariRekodUntukAcara
        // Format baru: kategoriKod (A/B/C) | Format lama: kelasDariNama (L12/P12)
        const namaPenuh  = (acaraDoc.namaAcara      || '').trim()
        const namaPendek = (acaraDoc.namaAcaraPendek || '').trim()
        const kelasDariNamaI = (namaPenuh && namaPendek && namaPenuh !== namaPendek)
          ? namaPenuh.slice(namaPendek.length).trim() : ''
        const katsToTryI = [...new Set([acaraDoc.kategoriKod, kelasDariNamaI].filter(Boolean))]

        // Cuba pelbagai nama acara — kalau ada variant (cth: namaAcara vs namaAcaraPendek)
        const namaToTry = [...new Set([rekodNama, namaPenuh, namaPendek].filter(Boolean))]

        // Cari key yang wujud dalam Firestore — cuba SEMUA kombinasi nama × kat × peringkat
        // Peringkat: cuba peringkatKej dulu, kemudian D, N, K (yg lebih tinggi guna sbg baseline)
        const peringkatToTry = [...new Set([peringkatKej, 'D', 'N', 'K'])]
        let rKey = rekodKeyStr(rekodNama, acaraDoc.jantina, acaraDoc.kategoriKod, peringkatKej)
        let rekodSnap = null, tuntutanSnap = null
        outer:
        for (const nama of namaToTry) {
          for (const kat of katsToTryI) {
            for (const pr of peringkatToTry) {
              const k = rekodKeyStr(nama, acaraDoc.jantina, kat, pr)
              const [rs, ts] = await Promise.all([getDoc(rekodP(k)), getDoc(rekodP(k + '_tuntutan'))])
              if (rs.exists() || ts.exists()) { rKey = k; rekodSnap = rs; tuntutanSnap = ts; break outer }
            }
          }
        }
        // Jika tiada yang jumpa — fetch primary key (return not-exists snap)
        if (!rekodSnap) {
          const [rs, ts] = await Promise.all([getDoc(rekodP(rKey)), getDoc(rekodP(rKey + '_tuntutan'))])
          rekodSnap = rs; tuntutanSnap = ts
        }
        const primaryKey  = rekodKeyStr(rekodNama, acaraDoc.jantina, acaraDoc.kategoriKod, peringkatKej)
        const rekodRef    = rekodP(primaryKey)
        const tuntutanRef = rekodP(primaryKey + '_tuntutan')
        const newPrestasi = Number(p.keputusan)

        // Semak rekod sedia ada — rekod aktif dulu, fallback ke tuntutan pending
        // Guna rekodSnap tanpa syarat statusRekod — rekod import manual mungkin tiada field itu
        const rekodSedia = rekodSnap.exists()
          ? rekodSnap.data()
          : tuntutanSnap.exists() && tuntutanSnap.data().heatId !== heatDoc.id
            ? tuntutanSnap.data()
            : null

        let isBetter = false
        let isEqual  = false
        if (rekodSedia) {
          // Tak perlu normalise — sistem simpan prestasi terus sebagai saat penuh
          // (contoh: 100M 9.58s → simpan 9.58, 800M 1:52.30 → simpan 112.30)
          // Normalisasi lama (mm.ss < 10) salah untuk larian pendek — buang.
          const oldPrestasi = Number(rekodSedia.prestasi)
          const newR = Number(newPrestasi.toFixed(2))
          const oldR = Number(oldPrestasi.toFixed(2))
          isBetter = unit === 's' ? newR < oldR : newR > oldR
          isEqual  = !isBetter && (newR === oldR)
        } else {
          isBetter = true // rekod pertama untuk acara ini
        }

        // Samai rekod — badge MRKL, tiada tuntutan (rekod tidak berubah)
        if (isEqual && p.noBib) {
          samaiRekodMap[p.noBib] = peringkatKej
        }

        if (isBetter) {
          const today    = new Date().toISOString().split('T')[0]
          if (p.noBib) pecahRekodMap[p.noBib] = peringkatKej

          // Simpan dalam mata_olahragawan untuk paparan Olahragawan
          if (p.noBib) {
            const rekodLama = rekodSedia ?? null
            await setDoc(tPath('mata_olahragawan', `${p.noBib}_${kejId}`), {
              [`rekod_${acaraDoc.id}`]: {
                namaAcara:        acaraDoc.namaAcara,
                namaAcaraPendek:  acaraDoc.namaAcaraPendek || acaraDoc.namaAcara,
                kategoriKod:      acaraDoc.kategoriKod,
                jantina:      acaraDoc.jantina,
                peringkat:    peringkatKej,
                unit,
                prestasiBaru: Number(p.keputusan),
                tarikhBaru:   today,
                prestasiLama: rekodLama ? Number(rekodLama.prestasi) : null,
                tahunLama:    rekodLama ? String(rekodLama.tarikhRekod || '').slice(0, 4) : null,
                namaLama:     rekodLama?.namaAtlet   || null,
                lokasiLama:   rekodLama?.namaSekolah || rekodLama?.namaDaerah || rekodLama?.namaNegeri || null,
                catatanLama:  rekodLama?.catatanKhas || null,
              },
            }, { merge: true }).catch(() => {})
          }

          const rekodData = {
            rekodId:      primaryKey,
            namaAcara:    acaraDoc.namaAcara,
            jantina:      acaraDoc.jantina,
            kategoriKod:  acaraDoc.kategoriKod,
            peringkat:    peringkatKej,
            // noKP TIDAK disimpan — public-readable collection (PDPA)
            // atletId guna noBib sebagai ref (bukan IC)
            atletId:      p.noBib   || '',
            namaAtlet:    p.namaAtlet  || '',
            kodSekolah:   p.kodSekolah || '',
            namaSekolah:  getNamaSekolah(p),
            prestasi:     newPrestasi,
            unit,
            windSpeed:    heatDoc.windSpeed  ?? null,
            isWindLegal:  heatDoc.isWindLegal ?? true,
            jenisRekod:   'elektronik',
            statusRekod:  'aktif',
            tarikhRekod:  today,
            kejohananId:  kejId,
            acaraId:      acaraDoc.id  || null,
            heatId:       heatDoc.id   || null,
            prestasiLama: rekodSedia ? Number(rekodSedia.prestasi) : null,
            tahunLama:    rekodSedia ? String(rekodSedia.tarikhRekod || '').slice(0, 4) : null,
            namaLama:     rekodSedia?.namaAtlet   || null,
            lokasiLama:   rekodSedia?.namaSekolah || rekodSedia?.namaDaerah || null,
            updatedAt:    serverTimestamp(),
          }

          // Tulis ke tuntutan SAHAJA — admin perlu approve sebelum masuk rekod aktif
          await setDoc(tuntutanRef, { ...rekodData, rekodId: primaryKey + '_tuntutan', rekodAsal: primaryKey })

          // Jika tuntutan lama tersimpan di key lain (format lama) — padam untuk elak orphan
          // JANGAN padam rekod/{rKey} — mungkin rekod lama sudah diluluskan admin
          if (rKey !== primaryKey) {
            await deleteDoc(rekodP(rKey + '_tuntutan')).catch(() => {})
          }
        }
      } catch (e) { console.warn('rekod_tuntutan:', e.message) }
    }

    // ── Rekod relay — HANYA acara final/akhir (bukan saringan) ────────────────
    if (
      isFinalPeringkat && isRelay && rank === 1 &&
      p.keputusan != null && p.keputusan !== '' && p.kodSekolah &&
      acaraDoc.jantina && acaraDoc.kategoriKod && (acaraDoc.namaAcaraPendek || acaraDoc.namaAcara)
    ) {
      try {
        const rekodNama = acaraDoc.namaAcaraPendek || acaraDoc.namaAcara

        // Cuba pelbagai key format (sama seperti individu di atas)
        const namaPenuhR  = (acaraDoc.namaAcara      || '').trim()
        const namaPendekR = (acaraDoc.namaAcaraPendek || '').trim()
        const kelasDariNamaR = (namaPenuhR && namaPendekR && namaPenuhR !== namaPendekR)
          ? namaPenuhR.slice(namaPendekR.length).trim() : ''
        const katsToTryR = [...new Set([acaraDoc.kategoriKod, kelasDariNamaR].filter(Boolean))]
        const namaToTryR = [...new Set([rekodNama, namaPenuhR, namaPendekR].filter(Boolean))]
        const peringkatToTryR = [...new Set([peringkatKej, 'D', 'N', 'K'])]

        let rKey = rekodKeyStr(rekodNama, acaraDoc.jantina, acaraDoc.kategoriKod, peringkatKej)
        let rekodSnap = null, tuntutanSnap = null
        outer2:
        for (const nama of namaToTryR) {
          for (const kat of katsToTryR) {
            for (const pr of peringkatToTryR) {
              const k = rekodKeyStr(nama, acaraDoc.jantina, kat, pr)
              const [rs, ts] = await Promise.all([getDoc(rekodP(k)), getDoc(rekodP(k + '_tuntutan'))])
              if (rs.exists() || ts.exists()) { rKey = k; rekodSnap = rs; tuntutanSnap = ts; break outer2 }
            }
          }
        }
        if (!rekodSnap) {
          const [rs, ts] = await Promise.all([getDoc(rekodP(rKey)), getDoc(rekodP(rKey + '_tuntutan'))])
          rekodSnap = rs; tuntutanSnap = ts
        }
        const primaryKeyR = rekodKeyStr(rekodNama, acaraDoc.jantina, acaraDoc.kategoriKod, peringkatKej)
        const rekodRef    = rekodP(primaryKeyR)
        const tuntutanRef = rekodP(primaryKeyR + '_tuntutan')
        const newPrestasi = Number(p.keputusan)

        const rekodSediaRelay = rekodSnap.exists()
          ? rekodSnap.data()
          : tuntutanSnap.exists() && tuntutanSnap.data().heatId !== heatDoc.id
            ? tuntutanSnap.data()
            : null

        let isBetter = false
        let isEqual  = false
        if (rekodSediaRelay) {
          const newR = Number(newPrestasi.toFixed(2))
          const oldR = Number(Number(rekodSediaRelay.prestasi).toFixed(2))
          isBetter = newR < oldR
          isEqual  = !isBetter && (newR === oldR)
        } else {
          isBetter = true
        }

        // Samai rekod relay — badge MRKL, tiada tuntutan
        if (isEqual && p.kodSekolah) {
          samaiRekodRelayMap[p.kodSekolah] = peringkatKej
        }

        if (isBetter) {
          const today     = new Date().toISOString().split('T')[0]
          // Tandakan pasukan ini untuk patch pecahRekod dalam heat doc
          pecahRekodRelayMap[p.kodSekolah] = peringkatKej
          const rekodLama = rekodSediaRelay ?? null
          const relayData = {
            rekodId:      primaryKeyR,
            namaAcara:    acaraDoc.namaAcara,
            jantina:      acaraDoc.jantina,
            kategoriKod:  acaraDoc.kategoriKod,
            peringkat:    peringkatKej,
            noKP:         null,
            namaAtlet:    getNamaSekolah(p),
            kodSekolah:   p.kodSekolah || '',
            namaSekolah:  getNamaSekolah(p),
            prestasi:     newPrestasi,
            unit:         's',
            isRelay:      true,
            windSpeed:    null,
            isWindLegal:  true,
            jenisRekod:   'elektronik',
            statusRekod:  'aktif',
            tarikhRekod:  today,
            kejohananId:  kejId,
            acaraId:      acaraDoc.id   || null,
            heatId:       heatDoc.id    || null,
            prestasiLama: rekodLama ? Number(rekodLama.prestasi) : null,
            tahunLama:    rekodLama ? String(rekodLama.tarikhRekod || '').slice(0, 4) : null,
            namaLama:     rekodLama?.namaAtlet  || null,
            lokasiLama:   rekodLama?.namaSekolah || null,
            updatedAt:    serverTimestamp(),
          }
          // Tulis ke tuntutan SAHAJA — admin perlu approve sebelum masuk rekod aktif
          await setDoc(tuntutanRef, { ...relayData, rekodId: primaryKeyR + '_tuntutan', rekodAsal: primaryKeyR })
          // Jika tuntutan lama di key format lama — padam untuk elak orphan
          // JANGAN padam rekod/{rKey} — mungkin rekod lama sudah diluluskan admin
          if (rKey !== primaryKeyR) {
            await deleteDoc(rekodP(rKey + '_tuntutan')).catch(() => {})
          }
        }
      } catch (e) { console.warn('rekod_relay:', e.message) }
    }
  }

  // ── Patch peserta dalam heat doc dengan pecahRekod + samaiRekod flag ────────
  const hasIndivRekod = Object.keys(pecahRekodMap).length > 0
  const hasRelayRekod = Object.keys(pecahRekodRelayMap).length > 0
  const hasIndivSamai = Object.keys(samaiRekodMap).length > 0
  const hasRelaySamai = Object.keys(samaiRekodRelayMap).length > 0
  if (hasIndivRekod || hasRelayRekod || hasIndivSamai || hasRelaySamai) {
    try {
      const pesertaPatched = semua.map(p => {
        if (isRelay) {
          const pecah = pecahRekodRelayMap[p.kodSekolah]
          const samai = samaiRekodRelayMap[p.kodSekolah]
          if (pecah) return { ...p, pecahRekod: pecah }
          if (samai) return { ...p, samaiRekod: samai }
        } else {
          const pecah = pecahRekodMap[p.noBib]
          const samai = samaiRekodMap[p.noBib]
          if (pecah) return { ...p, pecahRekod: pecah }
          if (samai) return { ...p, samaiRekod: samai }
        }
        return p
      })
      const hRef = tPath('heat', heatDoc.id)
      await updateDoc(hRef, { peserta: pesertaPatched, updatedAt: serverTimestamp() })
      if (onPesertaPatch) onPesertaPatch(pesertaPatched)
    } catch (e) { console.warn('patch rekod flag:', e.message) }
  }
}

/**
 * Rollback kesan postRasmi untuk heat yang dipadam atau diedit semula.
 * - Padam contrib_{heatId}_* dari medal_tally
 * - Padam acaraDetail + rekod_ field dari mata_olahragawan
 * - Padam rekod/{key}_tuntutan jika ditulis oleh heat ini (dan belum diluluskan admin)
 */
export async function rollbackPostRasmi(db, heatDoc, acaraDoc, kejId, config = {}) {
  const { deleteField, collection } = await import('firebase/firestore')
  const { schoolId = '', isRelay = false, grantMedal = true } = config
  if (!schoolId) return

  const tPath   = (col, id) => doc(db, 'tenants', schoolId, 'kejohanan', kejId, col, id)
  const rekodP  = (key)     => doc(db, 'tenants', schoolId, 'rekod', key)
  const peserta = heatDoc.peserta || []
  const batch   = writeBatch(db)

  // STEP 1: Scan SEMUA medal_tally sekolah — cari contrib_{heatId}_* dan padam.
  // Ini pastikan contrib stale (dari edit lama) juga dibersihkan, bukan hanya
  // peserta yang caller pass (yang mungkin tak match peserta lama).
  if (grantMedal) {
    try {
      const tallyColl = collection(db, 'tenants', schoolId, 'kejohanan', kejId, 'medal_tally')
      const tallySnap = await getDocsPelayan(tallyColl)
      const contribPrefix = `contrib_${heatDoc.id}_`
      tallySnap.docs.forEach(tDoc => {
        const data  = tDoc.data()
        const patch = {}
        Object.entries(data).forEach(([k, v]) => {
          if (!k.startsWith(contribPrefix) || !v) return
          const { pingat, kategoriKod, jantina } = v
          const katPingat = `kat_${kategoriKod || ''}_${jantina || acaraDoc.jantina || ''}_${pingat}`
          patch[k] = deleteField()
          patch.jumlahPingat = increment(-1)
          if (pingat) patch[pingat] = increment(-1)
          if (katPingat) patch[katPingat] = increment(-1)
        })
        if (Object.keys(patch).length > 0) batch.update(tDoc.ref, patch)
      })
    } catch (e) {
      // Luar talian: jangan teruskan rollback separuh — contrib lama akan tertinggal
      if (luarTalian(e)) throw e
      console.warn('rollback scan medal_tally:', e.message)
    }
  }

  // STEP 2: Rollback mata_olahragawan untuk peserta semasa (guna noBib peserta)
  for (const p of peserta) {
    if (['DNS', 'DNF', 'DQ'].includes(p.status)) continue

    // Rollback mata_olahragawan acaraDetail + rekod_ field — hanya jika heat ini grant medal/mata
    if (grantMedal && !isRelay && p.noBib) {
      const mRef     = tPath('mata_olahragawan', `${p.noBib}_${kejId}`)
      const acaraKey = `acaraDetail_${acaraDoc.id}`
      const rekodKey = `rekod_${acaraDoc.id}`
      try {
        const mSnap = await getDoc(mRef)
        if (mSnap.exists()) {
          const data       = mSnap.data()
          const prevDetail = data[acaraKey]
          const patch      = {}
          if (prevDetail) {
            const { mata = 0, pingat = '' } = prevDetail
            patch[acaraKey]  = deleteField()
            patch.jumlahMata = increment(-mata)
            if (pingat) patch[`pingat_${pingat}`] = increment(-1)
          }
          // Padam rekod_ field jika ada (simpan oleh runPostRasmi semasa isBetter)
          if (data[rekodKey] !== undefined) {
            patch[rekodKey] = deleteField()
          }
          if (Object.keys(patch).length > 0) batch.update(mRef, patch)
        }
      } catch (e) { console.warn('rollback mata_olahragawan:', e.message) }
    }
  }

  try {
    await batch.commit()
  } catch (e) { console.warn('rollback batch commit:', e.message) }

  // Rollback rekod tuntutan — padam jika ditulis oleh heat ini dan belum diluluskan admin
  if (acaraDoc.jantina && acaraDoc.kategoriKod && (acaraDoc.namaAcaraPendek || acaraDoc.namaAcara)) {
    try {
      const rekodNama  = acaraDoc.namaAcaraPendek || acaraDoc.namaAcara
      const primaryKey = rekodKeyStr(rekodNama, acaraDoc.jantina, acaraDoc.kategoriKod,
        config.peringkatKej || 'D')
      const tuntutanRef = rekodP(primaryKey + '_tuntutan')
      const [aktifSnap, tuntutanSnap] = await Promise.all([
        getDoc(rekodP(primaryKey)),
        getDoc(tuntutanRef),
      ])
      // Padam tuntutan hanya jika:
      // 1. Ditulis oleh heat ini (heatId sama)
      // 2. Rekod aktif belum wujud (admin belum luluskan — kalau dah lulus, biar kekal)
      if (
        tuntutanSnap.exists() &&
        tuntutanSnap.data().heatId === heatDoc.id &&
        !aktifSnap.exists()
      ) {
        await deleteDoc(tuntutanRef).catch(() => {})
      }
    } catch (e) { console.warn('rollback rekod_tuntutan:', e.message) }
  }
}
