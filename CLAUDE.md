# Goldpodium — Claude Code Notes

## ▶ STATUS TERKINI & KERJA SETERUSNYA (kemas kini 2026-12-20 — baca dulu selepas /clear)
**SESI 2026-12-20 petang (semua deployed + push, repo bersih):**
- Superadmin **Google SAHAJA** (emel msrab1979@gmail.com) — rules + butang Google di /login; kata laluan
  superadmin ditolak. Lubang "sesiapa boleh cipta doc superadmin" DITUTUP. User uji LULUS.
- Cloud Function `padamTenant` (projek SUDAH Blaze): Padam Sekolah / Hard Delete = kosong (Firestore +
  akaun Auth). Butang **🧹 Bersih Sisa** = sisa sekolah lama + tenant hantu (`sessions` tertinggal).
- SuperadminPanel menu ⋯ baris bawah buka ke atas.
- Kunci Murid Selepas Jana + Senarai Kelas Standard (lihat seksyen masing-masing) — belum uji browser.
- Sesi PP diasingkan dari pencatat (rules, 35a30ff). Draf `PROMPT-KOAM-ID-MURID.md` (KOAM buang KP) — tunggu user pilih data lama A/B, BIB, format ID.
**MENUNGGU USER:** tekan 🧹 Bersih Sisa (hipersis `skl_1797486908775` sessions + SK Sultan Ismail
hanisnabihah69@gmail.com) → semak Firestore Console `skl_1782634121891` (italik) hilang/rekod bayaran sahaja.
Skrip `fix-*.mjs` superadmin (ADMIN_PASSWORD) TIDAK lagi jalan — guna tab Chrome superadmin.
**SESI 2026-12-20 (deployed + push 391de59, repo bersih):** Jana Heat acara SARINGAN bila peserta
≤ lorong → amaran amber + ☑ Jadikan Terus Final (lalai ditanda) di Jana Heat / Jana Pantas / Jana Semua;
padam rantaian Final kosong; notis "⚡ Terus Final — peserta tak cukup" di jadual awam + StartList.
Butiran: seksyen "Jana Heat → Jadikan Terus Final automatik". **MENUNGGU USER:** uji live (belum uji
browser — hanya emulator 29/29). Senarai SETERUSNYA di bawah masih terpakai.
**RINGKAS SESI 2026-12-19 (semua deployed + push, repo bersih):**
- Fasa B login LIVE (pencatat + PP): `users` & `pinPP/{kod}` baca admin sahaja, sesi sahkan pinHash
  di rules, Lupa PIN PP = hubungi pentadbir. Disahkan REST: sesi tanpa/salah PIN ditolak.
- Luar talian LENGKAP: `utils/bacaPelayan.js` — gate = `getDocsPelayan`, paparan = `pastiPelayan`.
- Padam tenant superadmin dibaiki (batch berpecah, subkoleksi lengkap, langkau koleksi tanpa rules).
- Pilot live F1+F3 (tenant hipersis) LULUS — butiran di bawah.
- `PROMPT-BUANG-KP.md` = prompt + pengajaran untuk buang No KP di KOAM & Merentas Desa (projek lain).
**SETERUSNYA:** (1) USER uji login PIN sebenar live (pencatat, PP, Reset PIN) · (2) user mungkin
Hard Delete + cipta semula tenant hipersis (emel admin lama perlu dipadam di Auth Console dulu) ·
(3) F5 pilot ID murid tanpa KP · (4) projek KOAM/Merentas Desa guna PROMPT-BUANG-KP.md.
**Lebih awal:** ID murid tanpa KP F0→F3 (6358319) · F1 rules PDPA (4786deb) ·
Superadmin Edit Maklumat sekolah (84ed710). Butiran: `KAJIAN-ID-MURID.md` §8–§12 + seksyen bawah.
**Disahkan user live:** Edit Maklumat (84ed710) — LULUS.
**Pilot live F1 + F3 LULUS (2026-12-19, Claude via superadmin impersonation, tenant `hipersis`
skl_1797486908775):** suis No KP dimatikan (`pakaiNoKP:false` auto-simpan) · PP MERAH tambah murid ID
(MERAH-0001, tarikhLahir 2015-07-01 anggaran, tiada noKP, BIB MRH001 kaunter) · Pilih Acara #101 (hanya
acara layak) · murid KP sedia ada `ali` (BIRU) daftar #101 · Jana Heat (Preview → Simpan) 101-F1 tanpa
noKP/atletId/tarikhLahir · pencatat isi masa (kelas dipapar, BIB disorok) → SIMPAN & HANTAR → emas MERAH,
perak BIRU, mata ikut BIB · halaman awam: keputusan + pingat, TIADA KP/ID. Data ujian DIBIARKAN dalam
tenant hipersis (murid ujian, pendaftaran, heat rasmi, pingat, tuntutan rekod RBK) — padam bila perlu.
Skrin luar talian diuji (emulator dimatikan → mesej + Cuba Lagi → pulih). Uji login PIN live: MENUNGGU USER.
**Seterusnya (cadangan susunan):**
1. ~~Bug StartList pencatat "Tiada acara."~~ SIASAT 2026-12-19: BUKAN bug live — artifak EMULATOR.
   Emulator Firestore = HTTP/1.1 long-poll; Chrome had 6 sambungan/host. Tab pencatat lain (listener
   `PencatatLayout`/`useLesen`) pegang sambungan → query acara beratur ~40s → UI papar "Tiada acara."
   (tiada state loading). Diulang dgn 2 tab pencatat lain terbuka (tanpa /login); tutup tab → terus
   selesai. Live guna HTTP/2 → tiada had ini. Uji emulator: buka ≤2 tab aplikasi serentak.
   StartList kini ada status muat (`muatAcara` memuat/siap/ralat + Cuba Lagi). PENTING: `getDocs`
   luar talian pulang cache KOSONG (bukan ralat) → semak `snap.metadata.fromCache` (dulu "Tiada acara."
   palsu bila internet padang lemah — boleh berlaku di LIVE).
   **Luar talian SIAP + deployed 2026-12-19 (a5bf361):** `utils/bacaPelayan.js` — `getDocsPelayan(q)`
   (getDocsFromServer + mesej Melayu, code `unavailable`) untuk gate/rollback/semakan sebelum tulis;
   `pastiPelayan(snap)` untuk paparan. Gate: validasiPendaftaran (semua), semakBibBertindih, acaraSimpan,
   rollbackPostRasmi imbas medal_tally (luar talian → BALING, bukan langkau contrib), PP tulis (sync nama,
   BIB, GATE 8 inline, padam semua), pencatat Jana Final (padam heat lama). Paparan + Cuba Lagi: pencatat
   InputKeputusan / Dashboard / CetakanHadiah, CetakAcara, PP Dashboard (fetchAll/refresh), Sijil PP.
   Ujian `test-baca-pelayan-e2e.mjs` 15/15 (emulator + disableNetwork). Belum: uji browser.
   Admin (94fb3f1): halaman yang menulis/padam/eksport (StartList, HealthCheck, ResetSistem, Backup, Rekod,
   SekolahSetup, AcaraSetup, UserManagement+kodAksesIndex, dll) = getDocsPelayan. Paparan sahaja (AnalisaPingat
   dll) + 5 halaman paparan (CetakKeputusan, BukuKejohanan, MuatTurunSijil, AnalisisPendaftaran, LaporanCetakan)
   juga ditukar. Lengkap 2026-12-19: SEMUA halaman admin + superadmin (SuperadminPanel padam data, TabAkaun
   nombor INV) + AdminLayout guna getDocsPelayan. Pencatat/PP: gate = getDocsPelayan, paparan = pastiPelayan.
   JANGAN guna `getDocs` biasa untuk bacaan yang menentukan tulis — guna `getDocsPelayan`.
2. ~~B4/B5 BIB~~ SIAP 2026-12-19 — lihat seksyen "BIB Unik + Atomik" di bawah.
3. F5 pilot ID murid tanpa KP (1 sekolah rumah sukan → 1 daerah).
4. ~~Fasa B gabungan~~ **DEPLOYED 2026-12-19** (migrasi dijalankan dari tab Chrome superadmin user —
   SDK gstatic + sesi tab, tiada kata laluan ditaip Claude): indeks kodAkses +3, pinPP 89, rules B live,
   sekolah.pinHash dibuang (89). Disahkan REST awam: users/pinPP 403, sekolah tiada pinHash, sesi PP tanpa
   PIN / PIN salah → PERMISSION_DENIED. **Menunggu user:** uji login sebenar pencatat + PP (PIN betul).
**Alat ujian:** `VITE_USE_EMULATOR=1 npx vite --port 5188` + `firebase emulators:start --only firestore,auth`
(Java `/opt/homebrew/opt/openjdk/bin`). Skrip seed (scratchpad sesi lama — tulis semula jika hilang):
tenant `t_e2e` slug `e2e`, 2 sekolah SKA/SKB, 12 murid (6 KP + 6 ID), acara 101/102/103 via
`binaDocAcara`; kej perlu `createdAt` untuk SchoolLanding. Tab Chrome baharu TIDAK kongsi login (per-tab).
Claude TIDAK taip kata laluan/PIN sebenar di live — uji live perlu user log masuk dalam tab kumpulan Claude.

## Superadmin — Google SAHAJA (deployed 2026-12-20, 60afa41 · 9ff8a7e · 08a260d — user uji LULUS)
- Rules `isEmelSuperadmin()`: token emel `msrab1979@gmail.com` + `email_verified` + provider `google.com`.
  `isSuperadmin()`/`canReadSchool` superadmin perlukannya. Kata laluan superadmin DITOLAK rules.
- Lubang ditutup: dulu SESIAPA log masuk (termasuk anon PP) boleh cipta `users/{uid}` role superadmin;
  admin tenant boleh set role superadmin. Kini create = emel superadmin sahaja; admin tak boleh set superadmin.
- UI `/login`: butang "Log masuk dengan Google" (`loginSuperadminGoogle`, auth.js). Borang emel+kata laluan
  tolak superadmin (`superadmin-google`). Admin tenant kekal emel+kata laluan.
- **Skrip `fix-*.mjs` / `migrasi-*.mjs` yang log masuk superadmin guna `ADMIN_PASSWORD` TIDAK lagi berfungsi**
  — guna tab Chrome superadmin (SDK gstatic, macam migrasi Fasa B) atau ubah skrip.
- Ujian rules: token superadmin `{ email, email_verified: true, firebase: { sign_in_provider: 'google.com' } }`.
  Tiada Kod Kecemasan (perlu Cloud Functions) — Google gagal = pulih via Firebase Console.

## Padam Sekolah = KOSONG di pelayan — Cloud Function `padamTenant` (deployed 2026-12-20)
Projek SUDAH pelan Blaze. `functions/index.js` (Node 22, us-central1 = sewilayah Firestore nam5,
maxInstances 2, polisi imej artifact 1 hari). Klien: `src/firebase/fungsi.js` `panggilFungsi` (lazy import).
- `padamTenant({schoolId})`: semak superadmin (token Google emel + users role) → padam akaun Firebase Auth
  admin (users akar schoolId + `_private/admin` adminUid/emelAdmin/emelLama; superadmin tak disentuh) →
  `recursiveDelete` SEMUA subkoleksi tenant (senarai dinamik `listCollections`) KECUALI `langganan_sejarah`
  (rekod bayaran) → users akar, slugIndex (where schoolId), login_attempts akar `pencatat_/pengurus_{sid}_*`
  + `email_{emel}`, doc tenant. Idempoten.
- `padamTenant({yatim:true})`: butang **🧹 Bersih Sisa** (toolbar senarai sekolah) — users admin/teacher
  yang tenant tiada + doc tenant HANTU (`listDocuments`: doc dipadam, subkoleksi cth `sessions` tertinggal
  dari padam klien lama) → bersihkan. Hantu yang tinggal `langganan_sejarah` sahaja tidak dilapor.
- Dipakai: ⋯ Padam Sekolah + Data & Reset → Hard Delete. Soft Reset kekal di klien.
- Ujian: `functions/ujian-padam-tenant.mjs` 22/22 — `firebase emulators:exec --project goldpodium
  --only firestore,auth,functions "node functions/ujian-padam-tenant.mjs"`.

## Kunci Murid Selepas Jana (deployed 2026-12-20, c2ee84d — belum uji browser)
Lubang ditutup: PP boleh BUANG acara yang heatnya sudah dijana (murid kekal dalam heat) → kuota
"kosong" → daftar acara lain → lepasi had individu. Juga padam/ubah identiti murid selepas jana.
- `utils/kunciMurid.js` `selarasKunciAcara(schoolId, kejId, aliasIds, kunci)`: `pendaftaran.acaraKunci[]`
  + `atlet.dikunci`. Dipanggil: StartList GenerateModal / QuickJanaModal / JanaSemuaModal (sekali di hujung),
  auto-daftar finalis (StartList JanaFinal), buka: 3 fungsi reset heat (+ anak `finalDijanaKe`),
  AcaraSetup DeleteModal, Padam Semua Acara + ResetSistem keputusan (`bukaSemuaKunci`).
  Backfill SEKALI per kejohanan bila admin buka StartList (`kej.kunciMuridV1`, tunggu heat dimuat).
- Rules: sesi PP/pencatat — acaraIds mesti `hasAll(acaraKunci)`, acaraKunci tak boleh diubah/dicipta,
  padam pendaftaran/atlet berkunci ditolak, medan identiti (nama/namaAtlet, jantina, tarikhLahir,
  noKP/atletId, noBib, kodSekolah) dikunci; kelas BOLEH. Admin/superadmin bebas. Catch-all
  `kejohanan/{subcol}` + `{path=**}` kini KECUALIKAN pendaftaran untuk tulis juga (rules OR).
- Keputusan user: Buka Daftar TIDAK buka kunci; pembetulan nama = admin sahaja; acara belum dijana bebas.
- UI PP: 🔒 pada cip acara + Pilih Acara; Edit (fieldset dikunci, kelas boleh), Padam, Tukar Kategori,
  Buang dari Acara disekat; Padam Semua langkau murid berkunci.
- Ujian: `test-kunci-murid-rules.cjs` 32/32 · `test-kunci-murid-e2e.mjs` 13/13 (emulator rules terbuka:
  `--config` scratchpad + `node --import ./register-loader.mjs`).
- **Sesi PP vs pencatat diasingkan (deployed 2026-12-20):** `canWriteTenant` = admin/superadmin + sesi
  PENCATAT sahaja (heat, acara, medal_tally, mata, rekod, tetapan, sekolah, kejohanan…). `canWritePP`
  (= canWriteTenant + sesi PP) untuk atlet, pendaftaran, pendaftaran_counter, pengesahan; `milikPP`:
  sesi PP hanya `kodSekolah` sesi sendiri (doc tanpa kodSekolah ditolak; pengesahan docId = kod).
  Ujian `test-kunci-murid-rules.cjs` 55/55 + semua suite lain lulus.

## Senarai Kelas Standard (mod Rumah Sukan, deployed 2026-12-20 — belum uji browser)
- Admin → Rumah Sukan → panel **📚 Senarai Kelas** (`components/SenaraiKelasPanel.jsx`): nama kelas
  (UNTEL, LILI…) + tahun dari–hingga → "1 UNTEL"… ; tambah/buang satu-satu. `tetapan/kelas`
  `{nama, tahunDari, tahunHingga, senarai}` — rules tulis ADMIN sahaja.
- `kelasUtils`: `bacaKelasStandard` (cache), `kelasSah`, `cadanganKelas` (Levenshtein, "4 UNTL" → "4 UNTEL"),
  `mesejKelasTiada`. Senarai kosong/doc tiada = taip bebas (perangai asal).
- PP: Kelas = dropdown; import Excel (KP + tanpa KP) tolak kelas luar senarai + cadangan; jadual ⚠ kelas lama.
  Data lama TIDAK diubah automatik.

## Login Pencatat Tanpa Baca `users` — Fasa A deployed, Fasa B MENUNGGU USER (2026-12-19)
Masalah: `tenants/*/users` (kodAkses + pinHash PBKDF2) baca awam → PIN boleh dibrute luar talian.
Lubang kedua (DITUTUP Fasa A): `users` write = `canWriteTenant` → sesi PP/pencatat boleh tukar
pinHash / cipta pencatat palsu → kini `isSuperadmin() || isAdminOfSchool()` sahaja.
- **Indeks** `tenants/{id}/kodAkses/{KOD}` → `{userDocId, nama, role, isAktif}` (TIADA pinHash).
  Rules: `get` awam, `list`/tulis admin. Util `utils/kodAksesIndex.js` (`binaIndeksKodAkses`,
  `selarasIndeksKodAkses`). UserManagement selaras automatik setiap senarai berubah (hanya bila
  fetch berjaya — `usersSah`; senarai dimuat TANPA `orderBy('createdAt')` supaya pengguna lama ikut).
- **loginPencatat**: indeks dulu (fallback query users lama); PIN disemak di klien bila doc users
  boleh dibaca; `pinHash` dihantar dalam doc sesi + disimpan `gp_session` (pulihSesiAnon guna).
  Bila rules menolak sesi & PIN tak dapat disemak di klien → "PIN tidak betul".
- **Fasa B (BELUM — perlu user):** (1) `ADMIN_PASSWORD=... node --import ./register-loader.mjs
  migrasi-indeks-kodakses.mjs` (DRY RUN) → `--write` → mesti "✅ Semua pengguna berkod ada indeks".
  (2) firestore.rules: `users` read → `isSuperadmin() || isAdminOfSchool(schoolId)`; sesi pencatat
  tambah `&& request.resource.data.pinHash == getUserDoc(...).pinHash` (corak tepat: `janaFasaB`
  dalam test-kodakses-rules.cjs). (3) deploy rules semasa user ada; uji login pencatat live.
  Kesan: tab pencatat yang log masuk SEBELUM Fasa A deploy (gp_session tanpa pinHash) perlu log masuk
  semula jika token hilang. Kod akses huruf kecil dalam users memang tak boleh login (rules banding tepat).
- Bug lama dibaiki: `useSessionGuard` — pemulihan sesi (token hilang/tab pendua) berlumba dengan
  `onAuthStateChanged` sendiri → pemulihan kedua → 'invalid' → pengguna dibuang ke landing walau sesi
  sah. Kini kunci `sedangPulih` + banding `anonUid` dari `gp_session` (bukan context lapuk).
- Ujian: test-kodakses-rules 26/26 (Fasa A + B) · test-kodakses-indeks 11/11 · browser emulator:
  fallback, indeks, nyahaktif, Fasa B (users 403, PIN salah/betul), pemulihan pencatat + PP A/B.
  Skrip migrasi diuji emulator (dry run, tulis, sahkan, idempoten).
- PP: lihat "PIN PP — pinPP" di bawah.

## Pilot Fasa B (emulator, 2026-12-19) — LULUS
Rules Fasa B sebenar + dev server: PP PIN salah ditolak / betul masuk · pemulihan sesi PP (token dibuang
→ UID anon baharu, rules terima pinHash gp_session) · sesi PP dipulihkan boleh tulis atlet · Lupa PIN
modal arahan · pencatat PIN salah/betul · admin Reset PIN → PIN lama ditolak, baharu masuk · Tambah
Sekolah → pinPP dicipta, doc sekolah TIADA pinHash, PP log masuk · Hard Delete tenant 620 atlet.
Dibaiki semasa pilot (SuperadminPanel): padam tenant (Hard Delete / Padam / Soft Reset) dulu satu batch
>500 tulisan GAGAL + subkoleksi tertinggal (pinPP, kodAkses, pendaftaran_counter, jadualKhas,
mata_olahragawan); Soft Reset kini padam medal_tally + mata_olahragawan juga. Koleksi tanpa rules
(cth tenants/*/login_attempts) dulu menggagalkan Hard Delete live → kini dilangkau (`ditolakRules`).
Nota automasi: klik/taip ke medan input tab Claude kadang tidak sampai — guna `form_input` + klik via JS.

## PIN PP — doc peribadi `pinPP/{kod}` (Fasa A deployed 2026-12-19, 0a7fc52 + 4d6c682)
Lubang ditemui: (1) sesi PP rules HANYA semak kodSekolah wujud — PIN disemak di klien sahaja → sesiapa
tahu kod sekolah boleh tulis doc sesi PP terus; (2) "Lupa PIN" awam: anon tukar `sekolah.pinHash`
mana-mana sekolah (emel disemak di klien; emel pun baca awam); (3) `sekolah.pinHash` baca awam.
- `utils/pinPP.js`: `refPinPP`, `dataPinPP`, `medanPinSekolah`. Rules `pinPP/{kod}` baca/tulis admin sahaja
  (deployed). SekolahSetup tulis KEDUA-DUA (tambah, edit, kod berubah, reset PIN, import, rumah pantas, padam).
- `loginPengurus`: PIN disemak di klien bila `sekolah.pinHash` ada; `pinHash` dihantar dalam doc sesi +
  `gp_session` (pulihSesiAnon PP turut hantar). Rules tolak + tiada hash klien → "PIN tidak betul atau belum ditetapkan".
- Lupa PIN (keputusan user): `components/LupaPinPPModal.jsx` arahan sahaja — hubungi pentadbir, admin
  Reset PIN di Daftar Sekolah. Reset sendiri DIBUANG (SchoolLanding, Home, PengurusLogin). JANGAN kembalikan.
- `migrasi-pin-pp.mjs`: dry run → `--write` (salin sekolah.pinHash → pinPP; sekolah menang) → selepas rules B:
  `--buang` (buang sekolah.pinHash + `pin` plain lama). Diuji emulator. Ujian `test-pinpp-rules.cjs` 23/23.

## Fasa B Gabungan — Runbook (SELESAI 2026-12-19 — rujukan sahaja)
1. `! ADMIN_PASSWORD='...' node --import ./register-loader.mjs migrasi-indeks-kodakses.mjs` → `--write`
   → mesti "✅ Semua pengguna berkod ada indeks".
2. `! ADMIN_PASSWORD='...' node --import ./register-loader.mjs migrasi-pin-pp.mjs` → `--write`
   → mesti "✅ Semua sekolah ber-PIN ada pinPP". Sekolah "tiada PIN" → admin tetapkan PIN dulu.
3. Claude: `cp firestore.rules.fasaB firestore.rules` (semak diff = hanya blok Fasa B) + `utils/pinPP.js`
   `medanPinSekolah` → `return {}` (berhenti tulis pinHash ke doc awam) → ujian rules → build →
   deploy rules + hosting SERENTAK → commit.
4. Serta-merta: `migrasi-pin-pp.mjs --buang` (sekolah.pinHash lama yang tertinggal akan menolak PIN
   baharu yang admin reset selepas langkah 3 — sebab itu buang segera).
5. Uji live: login pencatat + PP (PIN betul masuk, salah ditolak), admin Reset PIN PP → PP login PIN baharu.
   Tab yang login sebelum Fasa A (gp_session tanpa pinHash) perlu log masuk semula jika token hilang.

## BIB Unik + Atomik — B4/B5 (2026-12-19)
noBib = identiti murid mulai heat (keputusan/pingat/rekod). Dua lubang ditutup:
- **B4 prefix unik SELURUH tenant** (dulu unik dalam kategori → SR & SM boleh prefix sama → BIB kembar):
  SekolahSetup borang (tambah/edit), import Excel sekolah (`ralatPrefixImport` — fail + sedia ada),
  `CiptaRumahPantas` (`prefixSedia`). Data lama bertindih → banner amber `prefixBertindih(list)`;
  TIADA migrasi automatik (admin edit sendiri).
- **B5 BIB atomik** `utils/bibTempah.js`: `tempahBib(schoolId, kod, sekolahData, n, bibSkrin)` —
  transaction kaunter `pendaftaran_counter/bib_{kod}` `{lastNum, prefix}`; n = max(kaunter jika prefix
  sama, BIB tertinggi di skrin, bibMula−1). Prefix ditukar → kaunter lama diabai. Nombor TIDAK diguna semula.
  `semakBibBertindih(schoolId, bibs, idSendiri)` — query `atlet where noBib in` (≤30/kumpulan) dari
  pelayan, seluruh tenant; mesej `mesejBibBertindih` papar BIB + kod sekolah SAHAJA (tiada nama — PDPA).
- Dipakai: PP AtletModal (auto bila `pakaiBib===false`; semak manual), import KP + import tanpa KP
  (semak manual DULU, baru tempah auto → import dibatalkan tidak bazir kaunter; batal SELURUH import bila
  tindih), admin PendaftaranSetup (semak). Pratonton BIB di import = `bibSeterusnya` (skrin sahaja).
- Bonus: SekolahSetup Edit ranap bila doc tiada `daerah`/`email`/`negeri` (data lama) — dibaiki `|| ''`.
- Ujian: test-bib 27/27 · emulator rules sebenar `test-bib-tempah` 17/17 (scratchpad: 20 serentak unik,
  import+tunggal serentak, tanpa login ditolak, silang sekolah, >30 BIB) · browser E2E PP + admin.

## Superadmin — Edit Maklumat Sekolah (deployed 2026-12-19, 84ed710 — user uji live LULUS)
- SuperadminPanel ⋯ → **✏️ Edit Maklumat** → `ModalEditSekolah`: nama sekolah, daerah, nama admin,
  slug, emel admin.
- `auth.kemaskiniMaklumatSekolah` (updateDoc tenants). `auth.tukarSlugSekolah`: `janaSlug`, tolak
  `SLUG_DIKHASKAN` + slug wujud; batch set slugIndex baharu (salin `aktif`) + padam lama + tenants.slug
  (+ `slugLama`). URL lama MATI — modal wajib tanda kotak faham.
- `auth.tukarEmelAdmin`: Firebase Auth emel akaun lain TIDAK boleh ditukar dari klien → cipta akaun
  BAHARU (secondaryAuth, `generateTempPassword`, `mustChangePassword`), `users/{baru}` admin,
  `users/{lama}.isAktif=false` (+`digantiOleh`), `_private/admin` {adminUid, emelAdmin, emelLama}.
  Akaun Auth lama kekal (emel lama tak boleh didaftar semula). Gagal cipta = tiada perubahan.
  Pulih akaun lama: set `users/{lama}.isAktif=true` (Console).
- Rules sedia ada mencukupi (superadmin tulis users/tenants/_private/slugIndex).

## Jenis Institusi Dinamik (SIAP + deployed 2026-08-02, commit 907b5e8)
Tenant urus jenis institusi sendiri — SR/SM/PPKI TIDAK lagi dipaksa. Kejohanan rumah
sukan boleh guna RUMAH MERAH/BIRU dll.
- **Mekanisme:** doc `tenants/{id}/tetapan/jenisSekolah` TIADA → tenant lama → fallback
  `['SR','SM','PPKI']`. Doc WUJUD (walau `list:[]`) → tenant baru → urus 100% sendiri.
  Syarat load guna `snap.exists()` sahaja (BUKAN `list.length>0` — kalau tidak `list:[]`
  diabai → fallback silap).
- **Tenant baru mula FRESH kosong:** `auth.js createAdminAccount()` tulis
  `jenisSekolah={list:[]}`. Setup Kategori papar amber "⚠ Tiada jenis — cipta di Daftar
  Sekolah dulu"; admin kena cipta jenis sebelum tambah kategori. TIADA SR/SM/PPKI muncul.
- **Field Jenis Institusi** (modal kategori) = `<select>` dari jenisList (dulu input teks
  bebas → punca typo "SEKOLAH RENDAH" vs "SR"). Data lama (nilai luar senarai) kekal via
  `option "(lama)"` + tab `LAIN` — tiada kategori hilang.
- **Cipta/padam jenis:** SekolahSetup → Jenis Sekolah/Kategori. Safety net: tolak padam
  jenis TERAKHIR (`jenisList.length<=1`).
- **Serasi belakang disahkan:** mssdppki + demo (doc TIADA) fallback kekal, ZERO regresi.
- **JANGAN** sentuh data mssdppki; JANGAN ubah kod/doc ID kategori (`BPL12` — putus
  rujukan acara/heat/medal). Detail penuh: memori `project_jenis_institusi_dinamik.md`.

## Mod Rumah Sukan / Antara Sekolah (deployed 2026-12-17)
- Medan `tetapan/jenisSekolah.mod` = `'rumah'` | `'sekolah'`. TIADA = sekolah (tenant lama
  tiada perubahan). Util `src/utils/modTenant.js` (`istilah`, `bacaModTenant`, `setCacheMod`).
- Skrin `PilihJenisKejohanan` (SekolahSetup) muncul HANYA bila doc jenis wujud + tiada `mod`
  + `list:[]` + 0 sekolah. Rumah → `list:['RUMAH SUKAN']` + `CiptaRumahPantas` (kod/BIB/PIN
  auto, PDF PIN sekali papar). Antara Sekolah → `list:['SR','SM']`. PPKI DIBUANG dari pilihan.
- Mod rumah = LABEL sahaja: data kekal `sekolah/{kod}` + `kodSekolah`; tambah medan `warna`.
  Menu "Daftar Sekolah" → "Rumah Sukan" (AdminLayout). Panel jenis disorok.
- Undo: link "↺ Tukar jenis kejohanan" (header SekolahSetup) — HANYA bila 0 sekolah/rumah;
  set `list:[]` + `deleteField(mod)` → skrin pilihan muncul semula.
- Belum: templat acara, label Medal Tally/PP/landing, senarai semak Dashboard.

## Kategori Pantas — satu soalan (deployed 2026-12-17)
- `KategoriSetup.jsx` `KategoriPantas`: ganti empty state bila kategori 0 + doc jenis WUJUD
  (tenant lama tiada perubahan). Rumah: "Tahun berapa?" (Tahun 1–6 / Tingkatan 1–5, semua
  ditanda) → umur = Tahun+6 / Tingkatan+12, jenis `RUMAH SUKAN`, label `L-THN6`/`L-T5`.
  Antara sekolah: "Bawah umur berapa?" SR 10/11/12 · SM 13/15/16/18, lalai 12/15/18 →
  jenis SR ≤12, SM ≥13 (kumpulan dipapar hanya jika jenis ada dalam jenisList).
- Kod SENTIASA `L{umur}`/`P{umur}` (jantinaKategori baca kod), `umurMin:null`, writeBatch.
  Lepas Siap → banner hijau "N kategori siap · Seterusnya: Acara →". Escape: "Bina sendiri".
- Stats/tab jenis disorok bila `jenisValues.length<=1`. User mahu UI SANGAT ringkas
  (tolak versi 3-skrin templat) — satu soalan, satu butang.

## Aliran Acara Pemula P1–P7 (deployed 2026-12-17)
Kajian: `KAJIAN-ACARA-FLOW.md`. Aliran: Kategori → Acara → Jadual → Tetapan Final.
- **P6** `utils/hadAcaraUtils.js` KONGSI validasi + PP: `acaraIsKumpulan` (relay tanpa
  `isIndividu` = kumpulan), `hadRelay` = pasukan(`acara.hadAtletPerSekolah`) × (saiz +
  simpanan) — saiz/simpanan: acara → kategori → 4/0; Terbuka pilih kategori had terbesar.
  Gate 7 baca tarikh/masa DOC ACARA (koleksi `jadual` kosong). Modal kategori: Pasukan L/P
  (tak pernah dibaca) dibuang, tambah `simpananPasukan`.
- **P1** Tetapan Final HANYA di Acara & Jadual; dikunci (`KunciTetapanFinal`) sehingga ada
  acara bersaringan. Dibuang dari Setup Kategori (`TetapanFinal` masih export dari situ).
- **P2** `PembinaAcara.jsx` (acara kosong): matriks acara × kumpulan umur, satu tanda =
  L + P, jantina ikut KATEGORI. Corak admin pilih (tf/sf/qf) → rantaian dicipta serentak.
  Templat SR/SM boleh ubah, diingat `tetapan/templatAcara`. Acara sendiri campuran /
  gabung kumpulan → SENTIASA Terbuka (kategori L12 singkir atlet P). Logik tulen
  `pembinaAcaraUtils.js`; tulis `acaraSimpan.ciptaAcaraPembina` (+ `finalSetup.autoStandard`).
- **P3** tab Jadual `SusunJadual.jsx`: tarikh/hari + mula + minit → masa automatik; slot
  sebaris `jadualKhas` (+ medan `minit`); tulis `acara.masaJangka`. Nombor ikut susunan
  (1xx/2xx) HANYA bila tiada pendaftaran/heat/koleksi `jadual` — `simpanJadual` tulis baharu
  dulu, padam lama kemudian, selaras `parentAcaraId`/`finalDijanaKe`/kunci `finalSetup`.
- **P5** `acara.kuotaJantina {L,P}`: individu MAKS setiap sekolah (GATE_KUOTA + modal/inline
  PP); relay SEKURANG-KURANGNYA setiap pasukan. Tiada medan = bebas.
- **P4** `finalistUtils.standardKelayakan(nHeat, sasaran)`: teratas = (sasaran−2)÷heat,
  baki masa terbaik (= jadual MSSD 8 lorong). Aktif bila `finalSetup.autoStandard`;
  keutamaan: override manual > auto > kategori > 1+3. QF→SF sasaran = heat SF × lorong,
  `finalSetup.bilHeatSFByAcara` (lalai 2) > waConfig. `getFinalistSetup(..., nHeat)` —
  panggil dgn `bilHeatSaringan(heats)`; `denganBilHeatSF` selaras seeding. Simpan Tetapan
  Final guna `mergeFields` (kunci dibuang benar-benar hilang).
- **P7** `kej.pakaiBib === false` → PP tak isi BIB (`bibUtils.bibSeterusnya` jana dalaman),
  start list PDF buang lajur BIB (`buangLajurBib`). noBib KEKAL kunci dalaman.
  Skrin pencatat InputKeputusan: lajur BIB disorok (`PAKAI_BIB` + `gridBib`), carian guna
  nama/kelas (2026-12-18). BIB disorok di SEMUA paparan bila `pakaiBib === false`:
  SchoolLanding, CetakAcara (borang padang), StartList admin (skrin + 4 PDF ikut hari/
  balapan/padang), PP (jadual atlet, import, cip Daftar Acara, tab Start List, PDF senarai),
  Sijil Penyertaan PP, Analisa Pingat, PendaftaranSetup admin, Buku Kejohanan.
  Corak: `let PAKAI_BIB` modul (diset komponen utama) + `buangLajurBib` untuk PDF (padan
  'BIB'/'No. BIB'/'No. Badan'/'Nombor Badan'). CetakKeputusan + slip hadiah memang tiada BIB.
  SENGAJA kekal: HealthCheck (alat teknikal), Backup (eksport data), SekolahSetup (prefix).
- **Belum dibina:** pingat asing (L/P/tahun) untuk acara Terbuka gabungan.
- Ujian: test-had-acara 26 · test-pembina-acara 28 · test-jadual 12 · test-final-auto 26 ·
  test-bib 10 · test-acara-simpan-e2e 18 (emulator, rules terbuka di luar repo).
- Bug lama dibaiki: `QuickJanaModal` (StartList) crash — `kategoriList` tidak dihantar.

## Pembina Matriks B + Panel Terbuka + Jadual Persediaan (deployed 2026-12-17)
Mockup: artifact "Mockup acara Terbuka" (Pilihan B v4 + Tab Jadual) — user pilih B (ringkas).
- **PembinaAcara (matriks B):** setiap baris ada CARA `Ikut umur | Terbuka`, JANTINA
  `LP | L | P | C`, HAD setiap sekolah/rumah (relay: pasukan × orang + simpanan → `acara.saizPasukan`),
  HASIL + ayat biasa bawah baris, Campuran → Komposisi Bebas / Tetapkan (→ `kuotaJantina`;
  individu = MAKS, relay = sekurang-kurangnya). Langkah akhir "Lihat senarai N acara" (nombor sebenar).
  `BorangSendiri` dibuang (terbuka/campuran kini dalam matriks). Had murid (individu/kumpulan)
  kekal global; `hadKategori` TIDAK lagi tulis saiz/simpanan ke kategori.
- `binaDocAcara` baris terima `mod`/`jantina`/`had`/`kuotaJantina` — tanpa medan = perangai asal.
  Terbuka 1 umur = acara biasa. Ikut + C = satu acara campuran setiap umur.
- **PanelTerbuka** (AcaraSetup Tambah/Edit): Satu kategori / Terbuka → Jantina → Umur (kumpulan
  `kumpulanKategori`) → ringkasan; mod Lanjutan (cip kod) untuk data tak boleh dibaca.
  Util `terbukaUtils.js`. Data kekal `kategoriKod:'TERBUKA'` + `kategoriTerbuka[]`. Kelayakan PP =
  kategori TERENDAH atlet dalam senarai — pilih B12 sahaja ≠ "bawah 12".
- **SusunJadual:** mula ikut hari, minit setiap acara (`masaJangka`, "Minit semua" = set semua),
  slot + Rehearsal / Latihan / Lain-lain (warna ikut jenis), hari tanpa acara ("PERSEDIAAN",
  tidak dinombor), hari disusun ikut tarikh (`susunHariIkutTarikh`), `rancangNombor` langkau hari
  tanpa acara (Hari 1 kekal 1xx). Label `latihan` ditambah di SchoolLanding/Home/SlotKhas.
- Ujian: test-pembina-acara 37 · test-jadual 19 · terbukaUtils 21 (skrip scratchpad).
- **Deployed** (e2a4c73 · 36c184c suis Individu/Kumpulan · 829a1fe bar simpan melekat +
  `ModalBelumSimpan`/`useBelumSimpan` — jaga menu sidebar, tukar tab, log keluar, beforeunload).

## Ubah melalui Matriks — CRUD selepas Pembina (deployed 2026-12-17, 6055a37)
- Butang "Ubah melalui Matriks" di Urus Acara → `UbahMatriks.jsx`. `matriksUbahUtils.bacaMatriks`
  baca semula acara (nama = baris; slot `${kunci}|${j}` / `T|${j}` + rantaian anak); data pelik =
  `kompleks` (baca sahaja). `rancangUbahMatriks` → cipta/padam/kemas HANYA sel yang diubah.
- Kunci: acara ada pendaftaran/heat (`bacaAcaraBerkunci`) — umur tak boleh dibuang, baris tak
  boleh dipadam; `simpanUbahMatriks` semak SEMULA sebelum tulis. Nombor sedia ada kekal; baharu
  dari `noSeterusnya`. Cara/Jantina/Corak acara sedia ada diubah melalui edit baris sahaja.
- Ujian: test-matriks-ubah 22/22.
- Mockup semua skrin di atas: artifact kanvas https://claude.ai/artifact/1NTSudyu2LHDPVhY9XpDLk
  (board PembinaB v4, Jadual, MatriksUbah). Belum diuji dengan data tenant sebenar.

## PP: Pilih Acara ikut murid + Kelas murid (deployed 2026-12-17)
- Tab Atlet PP: lajur **Acara** + butang "Pilih Acara"/"Ubah" → `PilihAcaraAtletModal`
  (PengurusDashboard). Hanya acara LAYAK (jantina + kategori) dipapar; tanda = daftar,
  buang tanda = keluarkan. Setiap tambahan lalu `validasiPendaftaran` satu demi satu.
  Relay TIDAK di sini (satu `pasukanRelay` per doc) — kekal di tab Daftar Acara.
  Buang semua + tambah serentak → doc dikekalkan (BIB tidak bertukar).
- **Kelas** (`atlet.kelas`, disalin `pendaftaran.kelas`, uppercase `kemasKelas`): WAJIB bila
  mod rumah, disorok mod sekolah. Cadangan datalist, amaran nama sama, amaran kelas vs umur
  (`semakKelasUmur`). Lajur `kelas` dalam templat/import Excel.
- Paparan kelas: `utils/kelasUtils.js` peta noBib → kelas (`bacaPetaKelas`, mod rumah sahaja).
  Start list PDF (StartList + pencatat) + skrin InputKeputusan pencatat + PDF keputusan pencatat.
  Doc heat TIDAK diubah (`heatsDenganKelas` salinan untuk PDF sahaja). TIDAK di halaman awam.

## Stack
- React + Vite + TailwindCSS
- Firebase Firestore (multi-tenant: `tenants/{schoolId}/...`)
- Firebase Hosting → `goldpodium.web.app`
- jsPDF + autoTable untuk PDF generation
- PWA (Vite PWA plugin)

## Deploy
```
npm run build && firebase deploy --only hosting
```

## Peringkat System (TERKINI)

### Nilai peringkat yang digunakan
| Nilai | Label | Keterangan |
|---|---|---|
| `saringan_qf` | Saringan/QF | Heat pertama, jana SF auto |
| `saringan_sf` | Saringan/SF | Heat terus ke Final |
| `separuh_akhir` | Separuh Akhir | AUTO DIJANA — bukan manual |
| `akhir` | Final/Terus Final | Tanpa heat (terus final) |
| `final_p` | Final | Ada parentAcaraId |

### Flow
- **Flow A**: `saringan_qf` → result → **auto jana** `separuh_akhir` → result → **auto jana** `akhir` → medal
- **Flow B**: `saringan_sf` → result → **auto jana** `akhir` → medal

### fasaJana
- `saringan_qf` → `'sukuKeSeparuh'` → cipta acara separuh_akhir baru
- `saringan_sf` → `'toFinal'` → cipta acara akhir baru
- `separuh_akhir` → `'toFinal'` → cipta acara akhir baru

### Gate Medal
- `grantMedal: true` HANYA pada acara `akhir` (Final)
- Semua peringkat lain = `grantMedal: false`

### Dropdown Manual (AcaraSetup)
Hanya 4 pilihan — `separuh_akhir` TIDAK boleh dibuat manual:
1. Saringan / QF
2. Saringan / SF
3. Final (ada parent)
4. Terus Final

## StartList
- Route: `/admin/kejohanan/:kejId/startlist` → `StartList.jsx` (2-panel KOAM-style)
- Panel kiri: senarai acara dengan badge QF/SF/FINAL/T.FINAL
- Panel kanan: detail heat + butang Cetak/Reset/Jana Heat/Jana Final
- Butang "Jana Heat" sentiasa nampak (disabled bila 0 peserta)
- Heat path Firestore: `tenants/{schoolId}/kejohanan/{kejId}/heat/{heatId}`
- Heat doc ada `aceraId` field untuk link ke acara
- Heat doc simpan `fasa: 'heat'` (bukan `saringan_qf/sf`) — filter `selectFinalists` guna `h.fasa`
- `canJanaFinal`: semua acara yang jana ke acara lain (saringan_qf/sf, separuh_akhir) semak `finalDijanaKe`
- `resolveIsLompatTinggi(acara)` — guna field Firestore `isLompatTinggi` dulu, fallback regex
- `rollbackPostRasmi()` — undo medal_tally + mata_olahragawan bila PADAM keputusan rasmi
- `kejDefaultLorong` — baca dari `kej.defaultLorong`, hantar ke GenerateModal/JanaFinalModal/JanaSemuaModal sebagai fallback jika acara tiada `bilanganLorong`

### Tab Hari — sumber tarikh dari acara (fix 2026-07-23)
- **Bug:** viewMode `'hari'` (butang Acara/Status/Hari di header) papar "Tiada jadual
  ditetapkan" walaupun acara penuh bertarikh — `jadualMap` dibina HANYA dari koleksi
  `jadual` yang kosong untuk tenant GP (bug SAMA yang sudah dibaiki untuk CetakKeputusan
  + CetakAcara, tapi StartList tak disentuh masa tu)
- **Fix:** `jadualMap` kini dibina dari doc acara (`acara.tarikhAcara` + `acara.masa`
  — acara simpan `masa`, jadualMap guna `masaMula`) sebagai SUMBER UTAMA; koleksi
  `jadual` di-overlay atas jika wujud (nilai di situ menang). Tenant lama kekal,
  tenant baru/GP hidup. `jadualMap` dipakai juga oleh PDF Cetak Hari (tarikh/masa/lokasi)
- Tab `'__tba__'` ("⚠ Belum Set Tarikh", dashed amber) auto-muncul di hujung kalau ada
  acara `isAktif !== false` tanpa `tarikhAcara` — admin nampak acara tercicir; butang
  "Cetak Semua Hari Ini" disorok untuk tab ini (`cetakStartListByHari` guna tarikh sebenar)
- Butang cetak per-acara KEKAL gate sedia ada: hidup hanya bila `heatCountMap[aid] > 0`
  (heat dijana) — status pill Dijana/Belum Jana/Tiada Peserta ikut heat+peserta count
- Disahkan live MSSDPPKI (152 acara, 26–27 Julai): Tab Hari papar Hari 1/2 penuh
- **JANGAN** revert ke baca koleksi `jadual` sahaja — ia kosong untuk tenant GP

### Sistem Lorong 4–8 (fix 2026-07-09)
- `kej.defaultLorong` (4–8, set dalam KejohananSetup) kini BENAR-BENAR dipakai:
  AcaraSetup load kej doc → acara baru ditulis `bilanganLorong: kejDefaultLorong` (bukan hardcode 8)
- `assignLorongFinal(..., bilanganLorong = 8)` — param ke-5 baru:
  - `=== 8` → rules WA kekal 100% (kumpulan undian `[3,4,5,6]/[2,7]/[1,8]` + waConfig)
  - `!== 8` → **formula mudah** `lorongUrutanMudah(N)`: rank 1 → lorong 3, 4, ..., N, 2, 1 (deterministik, tiada undian)
- `assignLorongHeat` — bila `!== 8`, urutan kosongkan = songsangan formula (1, 2, N, N-1, ...) ganti jadual WA
- JanaFinalModal papar warning amber bila bilangan finalis > bilangan lorong (finalis lebihan dapat `lorong: null`)
- Acara sedia ada dalam Firestore semua tertulis 8 → laluan WA lama, zero behaviour change
- Test: 66 unit test (4/5/6/7/8 lorong × 4 jenisLorong) — semua lulus
- **JANGAN** ubah rules WA 8-lorong; formula mudah hanya untuk trek bukan-8
- `sekolahList` dibina dari koleksi `sekolah` dulu (ada `namaSekolah` + `bibPrefix`), fallback ke koleksi `atlet`
- Relay PDF "No BIB" guna `bibPrefixMap[kodSekolah]` — bibPrefix sekolah (bukan BIB atlet)
- **Jangan buang orderBy('noHeat')** — sudah dibuang, sort dalam JS: `.sort((a,b) => (a.noHeat??0)-(b.noHeat??0))`

### Heat fasa values
| fasa dalam heat doc | Bermaksud |
|---|---|
| `heat` | Saringan (QF atau SF) |
| `separuh_akhir` | Separuh Akhir (dijana dari QF) |
| `final` | Final atau Terus Final |

### Jana Final gate (canJanaFinal)
- Semak `allHeatRasmi` — semua heat phase selesai + disahkan
- Semak `finalExists` — guna `finalDijanaKe` untuk saringan_qf/sf + separuh_akhir; guna `h.fasa==='final'` untuk terus_final
- Bila jana: tulis `finalDijanaKe` ke acara saringan supaya butang hilang

### Guard Jantina StartList (fix 2026-07-27)
- **Punca:** StartList kumpul peserta 100% ikut `acaraIds` doc pendaftaran, TIADA tapisan
  jantina. Doc pendaftaran rosak (silap tick acara silang jantina / data lama sebelum
  Gate 4 kuatkuasa) → peserta P bocor masuk start list acara L. Kes mssdppki: 100m 209/210.
- **Fix:** helper `tapisPesertaAcara(pesertaAll, acara)` — alias-match (`aceraId`/doc id)
  + guard jantina: peserta `jantina` beza dgn `acara.jantina` (L/P) DIBUANG. Acara campuran
  ('C') tak ditapis; peserta tanpa field jantina dibiar lalu (tenant lama, elak regresi).
  Diguna di 3 tempat StartList kumpul peserta — JANGAN pecah corak.

## Health Check — 3 Panel Scan (2026-07-27)
`admin/HealthCheck.jsx` ada 3 panel scan (semua read-only kecuali butang ⚡ Terus Final):
1. **🟢 Jadikan Terus Final** (`tfScan`/`tfNilaiAcara`) — scan saringan peserta≤lorong,
   ada butang ⚡ apply (tulis). Detail di bawah.
2. **🟠 Scan Acara Tiada Atlet** (`taScan`) — acara aktif, bukan relay, BUKAN anak final
   (`!parentAcaraId`), 0 pendaftaran. AMARAN sahaja (tiada tulis). Papar ada/tiada heat.
3. **🔵 Semak Status Semua Acara** (`ssScan`) — SEMUA acara aktif (bukan relay) +
   peringkat (Saringan/Final(anak)/Terus Final) + peserta/lorong + status heat
   (rasmi/draf/tiada). Flag 4 isu: saringan≤lorong · pendaftaran tanpa heat · terus final
   0 peserta+0 heat · final anak parent putus/heat belum jana. Toggle "Isu sahaja".
   AMARAN sahaja. Heat dibaca SEKALI (map aceraId→{adaHeat,adaKeputusan}), bukan query
   per-acara — jimat. `FINAL_PERINGKAT=['akhir','final','terus_final','final_p']`.
   Disahkan live mssdppki: 149 acara · 105 OK · 44 isu (majoriti terus final 0 peserta).

### Jana Heat → Jadikan Terus Final automatik (deployed 2026-12-20)
Acara SARINGAN (`saringan_qf/sf`, bukan padang/mass) + peserta/pasukan ≤ lorong → Jana Heat
memang tulis 1 heat `fasa:'final'`, tetapi peringkat kekal saringan → pingat tak masuk.
- `utils/terusFinalAuto.js`: `perluTerusFinal`, `cariAnakRantaian` (parentAcaraId/finalDijanaKe,
  QF→SF→Final), `semakRantaianTerusFinal` (pelayan: anak kosong = tiada heat aceraId/acaraId +
  tiada pendaftaran), `tambahTerusFinalKeBatch` (dalam batch heat SAMA — atomik): `peringkat:'akhir'`,
  `terusFinalAuto:true`, `peringkatAsal`; anak dipadam HANYA bila SEMUA kosong → `finalDibatalkan[]`
  `{noAcara,tarikhAcara,masa}` + buang `finalDijanaKe`.
- UI StartList: `AmaranTerusFinal` (kotak lalai DITANDA; buang tanda → amaran merah pingat tak masuk)
  di GenerateModal + QuickJanaModal (individu sahaja); JanaSemuaModal satu kotak global + log ⚡.
  `terapTerusFinal` kemas state skrin. Header acara papar nota + "Final #X dibatalkan".
- Jadual awam (SchoolLanding web + PDF): "⚡ Terus Final — peserta tak cukup, tiada saringan".
- Ujian `test-terus-final-auto-e2e.mjs` 29/29 (emulator, rules terbuka). Belum uji browser.

### Panel "Jadikan Terus Final" — detail
- Masalah: acara di-tag saringan tapi peserta ≤
  bilanganLorong → patut terus final; jika tidak `grantMedal=false` → **medal tak masuk**.
- **🔍 Scan Semua** — auto-cari acara saringan (bukan relay, aktif) yg `0<peserta≤lorong`;
  baris SELAMAT ada butang "⚡ Terus Final", baris SEKAT papar sebab. Atau **taip No Acara**.
- **4 GATE sekat:** bukan saringan · peserta 0 atau >lorong · heat ada `statusKeputusan`
  rasmi/diterima (elak rosak medal) · ada sekolah `bypassDeadline=true` (daftar terbuka).
- Aksi: `peringkat→akhir` + tawar padam anak final KOSONG (parent=acara, tiada heat/pend).
  Heat/peserta/keputusan TAK disentuh. Admin masuk keputusan di InputKeputusan → medal masuk.
- `grantMedal` BUKAN field doc — dikira dari peringkat+fasa masa `runPostRasmi`. Cukup ubah
  `peringkat`. Detail penuh + kes 111/121 di memori `project_saringan_tak_cukup.md`.

### Nombor PAPARAN acara (`noAcaraPapar`) — 2026-08-31
Admin boleh pilih nombor yang DILIHAT orang tanpa menukar ID dokumen.

**Kenapa bukan tukar ID:** `noAcara` ialah doc ID (`acara/101`). Firestore tak
boleh rename doc, dan nombor itu dirujuk 6 tempat — `heat.aceraId`, `heatId`
(`101-H1`), `pendaftaran.acaraIds[]`, `parentAcaraId`, `mata.acaraDetail_101`,
`medal_tally.contrib_101-H1_*`. Tukar ID = semua jadi yatim.

**Mekanisme:** medan PILIHAN `acara.noAcaraPapar`. Util kongsi
`src/utils/acaraPaparUtils.js`:
- `noAcaraPapar(acara)` — nombor untuk PAPARAN (fallback ke `noAcara`)
- `adaNoPapar(acara)` — adakah papar ≠ sebenar (untuk lencana admin)
- `sahkanNoPapar(nilai, acara, acaraList)` — tolak perlanggaran dgn ID sebenar
  atau nombor papar acara lain; kosong = kembali ke nombor sebenar

**PERATURAN:** guna `noAcaraPapar()` HANYA untuk teks yang dilihat pengguna.
JANGAN guna untuk carian, padanan, atau kunci dokumen — itu kekal `acara.id`.

**Disambung:** SchoolLanding (kad + PDF jadual), CetakAcara, CetakanHadiah,
CetakKeputusan, HealthCheck (prompt semasa ⚡ Terus Final + lencana biru),
AcaraSetup (input dalam baris edit, bawah "ID tetap").

**Serasi belakang:** acara tanpa medan ini berkelakuan PERSIS seperti sebelum —
tiada migrasi. Laluan edit AcaraSetup guna `updateDoc` senarai medan tetap, jadi
medan ini tidak terpadam semasa edit biasa. `deleteField()` bila dikosongkan.

**Ujian:** `test-no-papar.cjs` 31/31 (serasi belakang, kes tepi, pengesahan,
kontrak "papar bukan rujukan") · `test-no-papar-selamat.mjs` 19/19 emulator —
disahkan ID doc tak berubah, heat/pendaftaran/parent kekal padan, pingat MASIH
masuk via `runPostRasmi` sebenar, buang medan pulihkan keadaan asal.

### heat.fasa WAJIB selaras dengan peringkat — fix 2026-08-31
**Punca "pingat tak masuk" walau peringkat betul.** `grantMedal` perlukan DUA syarat:
- `admin/InputKeputusan.jsx`: `!isSaringan && (heat.fasa==='final'||'terus_final')`
- `pencatat/InputKeputusan.jsx`: `!isSaringan && (fasaFinal || heats.length===1)`

Acara `peringkat:'akhir'` yang heatnya masih `fasa:'heat'` GAGAL syarat kedua →
pingat TIDAK masuk, dan puncanya tidak jelas kepada pencatat. Rekod TIDAK terjejas
(guna `acaraDoc.peringkat` sahaja, `postRasmiUtils` ~baris 248).

**Fix 1 — panel:** `tfJadikanFinal` (HealthCheck) kini tulis `heat.fasa='final'`
serentak dengan `peringkat='akhir'` (batch). Heat ber-`statusKeputusan` rasmi/diterima
DILANGKAU (pingat sudah dikira — perlu rollback+kira semula, bukan tukar medan).
`tfNilaiAcara` pulangkan `heatFasaSalah[]`; mesej confirm papar bilangan heat terlibat.

**Fix 2 — data sedia ada:** `fix-fasa-heat.mjs` imbas SEMUA tenant, betulkan
`fasa:'heat'` → `'final'` untuk acara berperingkat final. DRY RUN lalai, `--write`
untuk laksana, `--undo` untuk pulih. Cipta sesi anon sementara (rules perlukan
session doc) dan buangnya selepas selesai.

**Dilaksana live 2026-08-31:** mssdppki #108 (5 heat) + #115 (14 heat) = 19 heat.
Disahkan: grantMedal FALSE→TRUE; 143 peserta + lorong + keputusan UTUH; imbasan
ulangan 0 kes tertinggal.

**Ujian:** `test-grantmedal.cjs` 26/26 (formula kedua-dua laluan), 
`test-fasa-medal-e2e.mjs` 13/13 (emulator, panggil `runPostRasmi` SEBENAR —
sebelum fix 0 pingat, selepas fix 3 pingat betul, saringan tetap 0).

**JANGAN** tukar `peringkat` tanpa menyelaraskan `heat.fasa` — itulah puncanya.

### Kaedah SKRIP bila panel SEKAT (heat sudah rasmi) — 2026-07-27
Panel HealthCheck SENGAJA sekat acara yg heat `statusKeputusan` rasmi/diterima (gate ke-3,
elak rosak medal). Untuk kes begini (keputusan DAH masuk, cuma `peringkat` tertinggal
`saringan_sf`), guna skrip node yg import LOGIK SISTEM SEBENAR (bukan tulis medal manual):
- **Corak skrip** (lihat `fix-119-medal.mjs`, `fix-113-medal.mjs` sbg templat): set
  `acara.peringkat='akhir'`, kemudian panggil `runPostRasmi(db, heatDoc, acaraDocBaru, kejId,
  {schoolId, mataPingat, peringkatKej, grantMedal:true, isRelay})` — config SAMA seperti
  `pencatat/InputKeputusan.jsx`. Medal masuk guna logik betul (rank on-the-fly, R1 transaction).
- **DRY RUN dulu** (tiada `--write`) → papar siapa dapat medal → sahkan → jalan `--write`.
- **Auth WAJIB**: rules halang tulis tanpa auth. Skrip `signInWithEmailAndPassword` guna
  `VITE_SUPERADMIN_EMAIL` + `ADMIN_PASSWORD` (env, USER taip password — Claude JANGAN taip).
  Jalan: `ADMIN_PASSWORD='...' node --import ./register-loader.mjs fix-119-medal.mjs --write`
- **Loader ESM untuk import src/**: `package.json` type:module + Vite guna import tanpa `.js`
  dan `import.meta.env`. Node tak boleh. Penyelesaian (fail KEKAL dalam repo root):
  `ext-loader.mjs` (resolve hook: tambah `.js` bila gagal + redirect `firebase/config` →
  `firebase-config-stub.mjs`), `firebase-config-stub.mjs` (bina `db` dari env, ganti
  `import.meta.env`), `register-loader.mjs` (daftar hook via `module.register` — WAJIB guna
  `--import ./register-loader.mjs`, BUKAN `--loader` yg daftar lambat). Guna semula utk mana2
  skrip yg import util src (postRasmiUtils, dll).

### Kes TERUS FINAL yg BELUM rasmi (panel benarkan) — 2026-07-27
Acara saringan peserta ≤ lorong + heat BELUM rasmi (cth 213: 6/8 peserta, `status:—`):
panel papar butang hijau ⚡ Terus Final, admin klik terus. Skrip `fix-213-terusfinal.mjs`
buat perkara sama (set `peringkat=akhir` + padam anak final kosong SELEPAS sahkan 0 heat +
0 pendaftaran + `parentAcaraId` padan). Medal TAK masuk lagi — atlet belum lari; masuk
sendiri bila admin isi keputusan di InputKeputusan (peringkat dah betul → auto grantMedal).

### Pindah peserta silap acara/heat — kes 232A→232B (BIB tak sync) — 2026-07-27
Peserta boleh wujud di heat SALAH (tersalah masuk masa jana) + BIB tak konsisten antara
doc pendaftaran vs heat (BIB pendaftaran ditukar SELEPAS heat dijana → heat lama simpan BIB
lama). SUMBER KEBENARAN = doc pendaftaran. `fix-pindah-232.mjs`: (1) selaras BIB lama→baru
dlm SEMUA heat peserta itu, (2) buang dari peserta[] heat salah, tambah ke peserta[] heat
betul (lorong kosong, kategoriKod ikut acara destinasi). JANGAN buang — pindah sahaja.

## Keputusan Kddk Sahaja (tanpa masa) + Simpan & Hantar — 2026-10-31
**Aduan:** sk-cheneh `KOAM-2026-TMC2` #121/#122 (80M) — selepas Hantar, nama &
keputusan tak keluar, 0 pingat. **Punca:** pencatat pilih Kddk sahaja, masa kosong →
sistem lama WAJIB `keputusan > 0` → status kekal `belum`, `rankDalamHeat=null`,
`runPostRasmi` langkau. Kejohanan rumah sukan/sekolah tak perlu masa.

**Peraturan baru (SEMUA peringkat, semua tenant):** pencatat isi masa, ATAU Kddk,
ATAU kedua-dua. Kddk menang atas rank dari masa (sama seperti dulu).
- Helper kongsi `postRasmiUtils.js`: `adaKeputusan(p)` (masa>0 ATAU Kddk>0, bukan
  DNS/DNF/DQ) + `bandingTanpaMasa(a,b)` (bermasa dulu, sesama tanpa masa ikut Kddk;
  pulang `null` bila dua-dua bermasa → sort asal). Dipakai: `runPostRasmi`, pencatat
  `buildUpdatedPeserta` + `handleSaveSemuaPeserta`, `CetakanHadiah` (4 penapis)
- Saringan tetap TIADA pingat; rekod tetap perlukan masa (Kddk sahaja tak pecah rekod)
- Kddk dikosongkan kini jadi `null` (dulu kembali ke nilai lama — tak boleh padam Kddk)
- Amaran amber bila heat campur "masa tanpa Kddk" + "Kddk tanpa masa" (risiko bertindih)
- SchoolLanding/CetakKeputusan sedia handle (susun ikut kedudukan, masa null → `—`)

**Finalis saringan (`finalistUtils.js`):**
- Best Heat (Q): terima Kddk sahaja. **Wildcard (q): HANYA atlet bermasa** (tanpa masa
  tak boleh banding antara heat) — keputusan user, JANGAN tambah wildcard ikut Kddk
- `toEntry` simpan `keputusan: null` (bukan `Number(null)=0` — dulu atlet tanpa masa
  jadi "paling laju") + `kedudukan`
- `bandingFinalis(a,b,isPadang)` — WAJIB untuk seeding lorong (ganti `(keputusan ?? 999)`
  di pencatat `JanaFinalPanel`/`handleJanaFinal` + admin `JanaFinalModal`): bermasa ikut
  masa; Kddk sahaja → semua Kddk 1 dulu, seri → heat awal
- `infoWildcardTanpaMasa()` → nota "wildcard dilangkau" di panel
- Amaran kapasiti di kedua-dua panel: finalis > lorong (Final) atau > bilHeatSF × lorong
  (QF→SF) → "X tiada lorong. Kurangkan Best Heat atau tambah lorong"

**Lorong tersorok (fix C):** modal Jana Heat benarkan ubah kotak lorong (5→6) tapi
nilai TAK disimpan → pencatat `InputLorong` lukis 1..`acara.bilanganLorong` → atlet
lorong 6 hilang (15 acara sk-cheneh). Fix: (1) `InputLorong`/`InputRelay` guna
`max(bilanganLorong, lorongTertinggi(heat))`; (2) `GenerateModal` + `QuickJanaModal`
papar amaran `AmaranLorongBeza` + tulis `acara.bilanganLorong` bila Jana.
Nota: sk-cheneh #128 ada atlet lorong 23 (data pelik) — admin patut jana semula.

**Parse masa (fix D):** `fmtMasaDisplay` pulang `"12.50s"`; klik semula kotak →
`parseMasaInput` baca `"50s"`=0 → 12.00. Fix: buang suffix `s` sebelum parse.

**Simpan Draf DIBUANG (pencatat):** user keliru. Satu butang **SIMPAN & HANTAR ▶**
(`handleHantar` / `handleSaveSemuaPeserta({danHantar:true})`). `handleSave` dipadam.
EDIT (→ `tidak_rasmi`, label "Sedang Edit") + PADAM kekal. Tab penapis "⏳ Draf" di
senarai acara KEKAL (heat di-EDIT belum hantar semula). Admin InputKeputusan tak disentuh.

**Ujian:** `test-kddk-sahaja-e2e.mjs` 52/52 (emulator, `runPostRasmi` + `selectFinalists`
sebenar, fungsi pencatat diekstrak dari fail). Emulator perlu rules TERBUKA sementara
(config di luar repo) — `test-fasa-medal-e2e.mjs` juga gagal PERMISSION_DENIED dgn
`firestore.rules` sebenar. Data #121/#122 perlu pencatat EDIT → SIMPAN & HANTAR semula.

## Rekod System (TERKINI)

### Peringkat Rekod
| Kod | Label | Keterangan |
|---|---|---|
| `S` | Sekolah | Rekod peringkat sekolah (multi-tenant — per tenant) |
| `D` | Daerah | Rekod peringkat daerah |
| `N` | Negeri | Rekod peringkat negeri |
| `K` | Kebangsaan | Rekod peringkat kebangsaan |

### Key Format
`{NAMAACARA}_{JANTINA}_{KATEGORIKOD}_{S/D/N/K}` — uppercase, non-alphanumeric → `_`

### Flow Pecah Rekod
1. Pencatat/Admin input → `runPostRasmi()` → `peringkatKej` dari `kej.peringkat` (`sekolah→S`, `daerah→D`, dll)
2. Bandingkan prestasi: larian `newR < oldR`, padang `newR > oldR`
3. Pecah → tulis `rekod/{key}_tuntutan` (pending) + simpan `rekod_{acaraId}` dalam `mata_olahragawan`
4. Admin sahkan → `rekod/{key}` aktif

### Syarat Pecah Rekod
- `rank === 1` sahaja
- Bukan relay, ada `keputusan`
- Berlaku di **SEMUA fasa** (saringan, SF, final)

### peringkatKej Mapping (WAJIB)
```js
const PKOD = { sekolah: 'S', daerah: 'D', negeri: 'N', kebangsaan: 'K' }
const peringkatKej = PKOD[(kej.peringkat || '').toLowerCase()] || 'D'
```
- Field Firestore: `kej.peringkat` (string lowercase: `'sekolah'`, `'daerah'`, dll)
- **JANGAN** guna `kej.peringkatKej` — field itu tidak wujud

### Data Rekod — 3 Tempat Paparan
| Tempat | Sumber | Siapa |
|---|---|---|
| SchoolLanding badge RBK | `heat.peserta[].pecahRekod` + fetch `rekod/_tuntutan` | Public |
| Olahragawan badge 🏆R | `mata_olahragawan.rekod_*` | Admin |
| Rekod page Tab Tuntutan | `rekod/{key}_tuntutan` | Admin |

### Rekod — Bug Fixes (2026-07-06)
- `RekodModal` perlu `schoolId` prop — tanpanya throw `indexOf` error (Firebase path undefined)
- Kategori load: wajib `kod: data.kod || d.id` — sama seperti AcaraSetup.jsx
- Sort `localeCompare` perlu null-guard: `(a.namaAcara || '').localeCompare(...)`
- `AnalisisPendaftaran`: sekolahList dari koleksi `sekolah` dulu, fallback ke atlet

## SchoolLanding — Badge & Features
- **RBK badge** — boleh klik → `RekodModal` (rekod lama vs baru + delta)
- **MRKL badge** — menyamai rekod
- **Q/q badge** — finalist layak, disambung ke `finalistUtils.selectFinalists()`
- **Rekod S/D/N/K strip** — bawah setiap heat result (auto-load masa expand)
- **Row highlight biru** — atlet layak final
- `finalSetup` diload dari `tenants/{schoolId}/tetapan/finalSetup`

## TetapanHome — Kawal Tab Halaman Awam (2026-07-09)
- Section "Tab Halaman Awam" dalam `/admin/tetapan` → `TetapanHome.jsx`
- 3 toggle: **showJadual** | **showKeputusan** | **showRekod** — simpan ke `tetapan/home`
- Default semua `true` (dipapar) — field kosong dalam Firestore = papar juga
- `SchoolLanding.jsx` tapis tab pills dengan `.filter(t => t.show)` berdasarkan `cfg` dari `onSnapshot`
- `useEffect` auto-switch `activeTab` ke tab pertama yang ON kalau tab aktif disembunyikan
- `cfg` default kosong (tiada showRekod/showKeputusan/showJadual) → `undefined !== false` = `true` (selamat)
- **JadualSetup.jsx** ada toggle `showJadual` tersendiri — sama field, tiada konflik

## Banner Kejohanan + Hero Landing (2026-07-23)

### Banner tenant ganti hero
- Section "Banner Kejohanan" dalam `/admin/tetapan` → `TetapanHome.jsx` (bawah Logo Kejohanan)
- Tenant upload banner sendiri → simpan `bannerKejohananBase64` dalam `tetapan/home` (base64)
- **Jika ada banner** → `SchoolLanding.jsx` hero papar banner PENUH (lebar penuh, nisbah
  ikut imej) + butang Login Staff SAHAJA. Nama/tarikh/lokasi/status teks TIDAK dipapar
  (tenant letak semua dalam banner)
- **Jika tiada banner** → hero default (nama kejohanan + pills lokasi/tarikh/status)
- `LogoUploader` kini terima prop `maxDim` (default 512 untuk logo) + `previewCls`;
  banner guna `maxDim=1200` `maxKB=350` `previewCls="max-h-40 max-w-full w-full"`
- `mampatkanImej(file, 1200)` — auto-resize agresif ke 1200px WebP (~150–250KB) supaya
  jimat: base64 dalam `tetapan/home` (1 bacaan, tiada query tambahan), doc kekal < 1 MiB.
  Had tolak: fail asal > 8MB, atau > ~350KB selepas mampat
- Kos: banner jadi LCP first-visit (+~0.3s); lawatan ulangan laju (PWA cache).
  **JANGAN** guna Firebase Storage — belum enable untuk projek (base64 cukup)

### Fix hero pengulangan (default)
- **Bug:** hero default papar lokasi + tarikh DUA KALI — sekali dalam pills
  (📍/📅/🟢) dan sekali lagi dalam blok "Tarikh + Lokasi" bawahnya (baris ~1755)
- **Fix:** blok kedua DIBUANG — lokasi/tarikh/status kini muncul sekali (pills sahaja)
- Disahkan live MSSDPPKI (banner ujian → hero jadi banner penuh; buang → hero bersih)

### Banner PENUH LEBAR + perf (2026-07-23)
- **Bug user:** banner nampak "tergantung tak habis" — terkurung `max-w-4xl mx-auto`
  (jalur biru tepi kiri/kanan) + `py-8` section = ruang biru kosong BESAR bawah banner
  sebelum butang Login Staff / bahagian putih
- **Fix (SchoolLanding.jsx hero):** bila ada banner, section jadi `pt-0 pb-4 px-0`
  (bukan `py-8 px-5`); banner `w-full` PENUH (buang `max-w-4xl`), padding sisi dibuang.
  Butang Login Staff tukar `px-2`→`px-5` (section dah `px-0`, butang perlu padding sendiri)
- **Perf (user tak suka load time banner penuh):** banner base64 tersimpan DALAM
  `tetapan/home` doc → tak boleh muat progresif, tunggu `getDoc` habis = LCP lambat.
  Mitigasi TANPA upload semula: (1) `fetchpriority="high"` + `decoding="async"` pada
  `<img>` → browser dahulukan render banner; (2) wrapper `bg-[#003399]` = placeholder
  biru hero semasa imej muat → tiada kosong putih meloncat, terasa lebih laju
- Kekal `object-contain` (BUKAN cover) — tinggi `h-auto` ikut nisbah imej, elak potong
- Cara turunkan saiz fail lagi (perlu upload semula): mampat lebih agresif dalam
  `TetapanHome.mampatkanImej` (q0.9→lebih rendah / had 350KB→lebih kecil) — belum dibuat
- **JANGAN** kembalikan `max-w-4xl` pada banner — user mahu penuh lebar (nampak pro)

## PP (Pengurus Pasukan) — Nav
- Dashboard
- Sijil Penyertaan (`/:slug/pengurus/sijil-penyertaan`) — hide bila `tetapan/sijil.aktif === false`
- Sijil Pencapaian (`/:slug/pengurus/sijil-pencapaian`) — hide bila `tetapan/sijilPencapaian.aktif === false`
- Buku Kongsi (`/:slug/pengurus/buku-kongsi`)

### Toggle Sijil ON/OFF (2026-07-11)
- Admin ESijil + ESijilPencapaian ada toggle `aktif` — **AUTO-SAVE serta-merta**
  (`setDoc(..., { aktif }, { merge: true })` — JANGAN ikat pada butang Simpan, user tolak double kerja)
- `PengurusLayout.jsx` baca 2 doc tetapan (`getDoc` sekali + cache module `sijilShowCache`
  — doc ada base64 template, jangan fetch berulang/onSnapshot) → filter menu sidebar
- Default papar: `aktif === undefined` = ON (selamat tenant lama); hanya `false` yang hide
- Guard URL langsung: `SijilPenyertaanPP` + `SijilPencapaianPP` redirect PP ke dashboard bila OFF
- PP yang sedang login perlu refresh untuk nampak perubahan (cache per sesi)

## Firestore Structure
```
tenants/{schoolId}/
  kejohanan/{kejId}/
    acara/{aceraId}     — setup acara
    heat/{heatId}       — heat (aceraId field untuk link)
    pendaftaran/{docId} — pendaftaran (acaraIds[] field)
    jadual/{docId}      — jadual acara
    kategori/{katId}    — kategori
    pengesahan/{sekolah}
    medal_tally/{kodSekolah}
  atlet/{atletId}
  rekod/{key}           — rekod aktif (key = NAMAACARA_J_KAT_S/D/N/K)
  rekod/{key}_tuntutan  — rekod pending sahkan
  tetapan/home          — logo, tajuk
  tetapan/sijil         — template sijil penyertaan
  tetapan/sijilPencapaian — template sijil pencapaian
  tetapan/finalSetup    — finalist algorithm config
  tetapan/waConfig      — lorong config
  tetapan/aksesPantas   — { items: [{id, emoji, tajuk, url, penerangan, aktif}] } max 6
```

## Panduan 3 Portal (overhaul 2026-07-10)
Konsep seragam admin + PP + pencatat: tab pertama **Menu Sistem** (penerangan 1 ayat
setiap menu sidebar), diikuti tab langkah bernombor. Setiap langkah ada:
📍 lokasi menu · "Cara buat" bernombor · 💡 nota amber · 🖼️ ilustrasi skrin · butang navigasi.

- **`src/components/PanduanVisual.jsx`** — komponen ilustrasi skrin KONGSI (mockup CSS,
  tiada fail imej). Jenis: `borang / senarai / semak / duaPanel / masa / medal / pdf / excel / sijil / toggle`
- **Admin**: `/admin/panduan` → `Panduan.jsx` — 6 tab (Menu Sistem + Setup/Pendaftaran/
  Hari Pertandingan/Hadiah/Tetapan Lanjutan), 22 langkah (termasuk Pengesahan Peserta).
  Butang guna `gp_kej_aktif` sessionStorage untuk resolve kejId. Sistem lorong 4–8
  didokumen di langkah 1, 4, 20
- **PP**: `/:slug/pengurus/panduan` → `PanduanPP.jsx` — 3 tab, 11 langkah.
  Butang tab dashboard hantar `state.tab` — `PengurusDashboard` baca `location.state?.tab`
- **Pencatat**: `/:slug/pencatat/panduan` → `PanduanPencatat.jsx` — 3 tab, 10 langkah.
  Menu 'Panduan' dalam sidebar pencatat (seksyen BANTUAN)

## Butang Kembali — WAJIB ke Landing Tenant (fix 2026-07-10)
Bila tenant ramai, "Kembali" mesti ke `/{slug}`, bukan promo page:
- `PengurusLogin`: guna `slugFromUrl || slug` (ditaip) — JANGAN `navigate(-1)`
- `Login` (admin) + `PencatatLogin`: guna `location.state?.schoolSlug` (dihantar
  SchoolLanding modal Akses Staff); link silang Admin↔Pencatat sambung `state`
- `PencatatLogin`: medan slug pra-isi dari state; fallback slug ditaip dalam borang
- `ErrorBoundary.handleGoHome`: derive slug dari pathname dengan senarai RESERVED
  (admin/login/superadmin/dashboard/pengurus/tukar-password/privasi/syarat)
- Sumber slug MESTI deterministik (URL param / state / input user) — JANGAN localStorage

### Fix slug hilang bila refresh — query param `?from=` (2026-07-23)
- **Bug user:** butang "← Kembali ke Laman Utama" di `/login` (& `/login/pencatat`) ke
  promo page `/` BUKAN landing tenant `/{slug}`. Punca: `slugTenant` dibaca HANYA dari
  `location.state?.schoolSlug` — state HILANG bila user refresh halaman login / buka
  `/login` terus / kembali guna butang browser → slug kosong → butang ke `/`
- **Fix:** tambah query param `?from={slug}` sebagai sumber deterministik yang KEKAL
  selepas refresh (state kekal sebagai sumber utama, URL fallback):
  - `SchoolLanding.jsx`: navigate `/login?from={slug}` (bukan `/login` sahaja) + state
  - `Login.jsx`: `slugTenant = state?.schoolSlug || URLSearchParams(search).get('from')`;
    cross-link ke Pencatat bawa `?from=` juga
  - `PencatatLogin.jsx`: fallback `?from=` sama; cross-link balik ke `/login?from=`
- **Tiada clash antar-tenant:** slug dari `useParams()` (URL `/{slug}`), unik per tenant
  (doc ID `slugIndex/{slug}`). `?from=` per-navigasi, BUKAN storage kongsi — tab tenant
  A & B masing-masing bawa slug sendiri. Ke `/` HANYA bila buka `/login` terus tanpa
  slug (memang betul — tiada tenant untuk dituju)
- Deployed live 2026-07-23

## SchoolLanding — Perf & Kos (2026-07-10) ⚠️ JANGAN REVERT
User arahan tegas: JIMAT KOS FIRESTORE — halaman awam TIADA onSnapshot langsung:
- Medal tally: `getDocs` sekali + butang "🔄 Muat Semula" (state `tick` + `refreshing`)
- Acara/jadual: `getDocs` + `jadualTick`; butang refresh tab turut fetch semula acara
- `tetapan/home` + `aksesPantas`: `getDoc` sekali (bukan listener)
- `toggleAcara`: query `where('aceraId'/'acaraId', '==', key)` selari + dedupe —
  JANGAN muat turun seluruh koleksi heat
- Accordion eksklusif semua tutup default: jadual hari + Kedudukan Pingat —
  buka satu, yang lain tutup (`new Set([key])` / `new Set()`)
- Footer: banner promo gradient biru + butang "Saya Berminat →" (link `/` tab baru)
- `TetapanHome.mampatkanImej(file, maxDim)` — logo auto-resize (512px/header 256px,
  webp/png terkecil, SVG kekal) sebelum simpan base64

## Akses Pantas Home
- Route setup: `/admin/akses-pantas` → `AksesPantasPage.jsx`
- Sidebar: group "Akses Pantas Home" bawah group "Sijil"
- Admin bebas tambah/edit/padam cards (max 6), pilih emoji dari picker, susun ▲▼
- Card "Pengurus Pasukan" kekal tetap — tidak masuk sistem bebas
- Firestore: `tetapan/aksesPantas` → `{ items: [{id, emoji, tajuk, url, penerangan, aktif}] }`
- Auto-migrate dari 3 doc lama (galeri/bukuKejohananLink/bukuProgram) jika ada
- Home.jsx + SchoolLanding.jsx baca real-time dari `tetapan/aksesPantas`
- Animasi icon: pulse scale hover (keyframe `pulse-icon` dalam tailwind.config.js)
- Sidebar admin: "Tetapan" dipindah ke group Utama (bawah Kejohanan)

## AcaraSetup — Sisip Acara & Padam Berantai (2026-07-13)

### Sisip Acara (AddAcaraRow.handleSisip)
- Bila `noAcara` yang ditaip dah wujud → tawar "Sisip" — semua acara ≥ target nombor
  semula +1 (padam doc lama, cipta doc baru — turun dari nombor tertinggi ke bawah
  supaya tiada overwrite), `parentAcaraId` yang terjejas turut diselaraskan
- Gate keselamatan: TOLAK sisip jika mana-mana acara dalam julat yang kena nombor
  semula sudah ada `statusAcara !== 'akan_datang'` ATAU ada atlet berdaftar
  (`acaraIds` dalam koleksi `pendaftaran`) — elak korup rujukan heat/keputusan sedia ada
- Fix 2026-07-13: `createFinalAcara` (nama fungsi tak wujud, typo) → `createNextAcara`
  — punca ralat "createFinalAcara is not defined" lepas sisip berjaya tapi toggle
  "Tambah Final Serentak" gagal cipta Final. Data sisip sendiri (nombor semula + acara
  baru) TETAP selamat walau langkah Final gagal — hanya Final tak tercipta

### Padam Acara Berantai (DeleteModal overhaul)
- `cariRantaianAcara(root, acaraList)` — BFS cari root + semua anak (QF→SF→Final) via
  `parentAcaraId` (anak→induk) ATAU `finalDijanaKe` (induk→anak); padam 1 acara kini
  padam SELURUH rantaian sekali gus (dulu hanya padam 1 doc, tinggalkan heat/anak yatim)
- Scan setiap acara dalam rantaian untuk heat + `bilRasmi` (heat dengan
  `statusKeputusan` rasmi/diterima — dah lalui `runPostRasmi`, ada pingat/mata tercatat)
- **Gate rasmi**: kalau ada heat rasmi DAN bukan superadmin → butang padam DIKUNCI
  (`blokRasmi`), mesej suruh padam keputusan dulu atau hubungi superadmin. Superadmin
  boleh padam terus — rollback pingat/mata jalan automatik dulu (`rollbackPostRasmi`
  per heat rasmi, `grantMedal` ikut peringkat final/terus_final) SEBELUM padam heat+acara
- Urutan padam: rollback dulu (gagal → tiada apa dipadam) → padam heat → padam acara
  (batch 400 write) — kalau proses terganggu separuh jalan, tiada heat yatim tanpa acara
- Induk yang TIDAK ikut dipadam (user padam SF/Final sahaja, bukan dari root QF) →
  `finalDijanaKe` di-clear supaya butang "Jana Final" muncul semula di StartList/pencatat

## Hand Timing (HT) — Paparan Sahaja (2026-07-13)

**Konsep:** acara bertanda HT (jam tangan, bukan photo-finish) papar masa bundar WA
(0.1s naik) sebagai paparan UTAMA, masa asal dalam kurungan — `10.30s (10.21s)`
(format pilihan user 2026-07-13, bundar dipapar 2 titik perpuluhan, tiada suffix 'h').
Kedudukan/ranking/Q/medal/mata/rekod KEKAL guna masa asal (`keputusan`, tidak diubah)
— sengaja begitu supaya tidak clash bila ramai atlet dapat masa bundar sama
(kedudukan tetap ikut jam, cth. 10.21 rank 1 walaupun papar 10.30s sama dgn rank 2).

- `src/utils/htUtils.js` — `bundarHT(val)` (kira integer/sen, elak ralat float:
  `10.30→10.3` tak naik, `10.31→10.4`), `isAcaraHT(acara)` (skip acara padang)
- Flag `acara.adaHandTiming` (boolean, toggle dalam AcaraSetup Semak Acara + modal
  edit acara) — disalin automatik ke acara SF/Final yang dijana (3 titik cipta:
  `createNextAcara` ×2, `buildAcaraDoc`, `buildPayload`)
- Paparan: SchoolLanding + Home (landing lama) + CetakanHadiah PDF + slip inline
  pencatat + InputKeputusan pencatat (badge `HT ⏱` header + preview `→ 10.40h`
  bawah medan input, semua jenis: lorong/mass-start/relay)
- **JANGAN** guna nilai bundar untuk `selectFinalists`, `runPostRasmi`, ranking,
  atau apa-apa gate — HT bukan sumber kebenaran, cuma anotasi paparan
- Field lama `masaSebenar` (photocell tiebreak dalam finalistUtils/postRasmiUtils)
  TIDAK berkaitan dengan HT — jangan gabung/keliru dua konsep ini

## Analisis Pendaftaran — normJenis (2026-07-13)

**Bug:** Tab Analisis Sekolah bandingkan `s.kategori === jenisSekolah` terus — koleksi
`sekolah` simpan kod pendek (`SR`/`SM`) manakala koleksi `kategori` sesetengah tenant
(PPKI) simpan teks penuh (`SEKOLAH RENDAH`/`SEKOLAH MENENGAH`). Mismatch → 0 sekolah,
0 acara dipapar walaupun data lengkap.
- Fix: `normJenis()` (`AnalisisPendaftaran.jsx`, fungsi tempatan bukan-export — Fast
  Refresh perlu fail hanya eksport komponen) normalize kedua-dua format ke `SR`/`SM`,
  nilai custom kekal. Dipakai di tapisan sekolah, tapisan kategori, dan dedupe butang
  toggle (elak papar "SR" + "SEKOLAH RENDAH" berasingan bila data tenant bercampur)

## Slot Khas — Koleksi jadualKhas (2026-07-13)

**Bug:** AcaraSetup (`SlotKhas` component, `slotColPath`) SIMPAN ke koleksi
`jadualKhas` (camelCase). Tapi SchoolLanding tak pernah baca slot langsung, dan
Home.jsx (landing lama) BACA dari `jadual_khas` (snake_case, koleksi lain/kosong) —
slot perasmian/rehat/solat/hadiah tak pernah muncul di paparan public.
- Fix: SchoolLanding.jsx kini turut fetch `jadualKhas` (sekali, bukan listener —
  ikut `jadualTick`) dan selit ke jadual hari ikut masa (baris amber + badge jenis).
  Home.jsx dibetulkan baca `jadualKhas` juga (fetch dua-dua koleksi, gabung, untuk
  data lama). PDF cetak jadual (kedua-dua fail) turut selit slot
- Path: `tenants/{schoolId}/kejohanan/{kejId}/jadualKhas/{docId}`

## AcaraSetup — Tab Semak Acara crash (2026-07-13)

**Bug:** Butang + modal "Padam Semua Acara" dalam tab Semak Acara guna state
`pamadSemua`/`setPamadSemua`/`pamadLoading`/`handlePamadSemua` yang dideklarasi
dalam komponen induk `AcaraSetup`, bukan dalam `SemakAcara` — buka tab terus crash
`pamadSemua is not defined`. Fix: state+handler dihantar sebagai props ke `SemakAcara`.

## Files Penting
- `src/pages/admin/AksesPantasPage.jsx` — setup Akses Pantas Home (sistem bebas)
- `src/pages/admin/AcaraSetup.jsx` — setup acara + peringkat flow + simpan `isLompatTinggi` field
- `src/pages/admin/StartList.jsx` — 2-panel start list (AKTIF)
- `src/pages/admin/Panduan.jsx` — panduan langkah demi langkah untuk tenant baru
- `src/pages/admin/InputKeputusan.jsx` — input result + jana finalis
- `src/pages/admin/Rekod.jsx` — rekod S/D/N/K, tuntutan, semak, PDF
- `src/pages/admin/BukuKejohanan.jsx` — PDF buku kejohanan
- `src/pages/pencatat/InputKeputusan.jsx` — pencatat version (toast, rollback PADAM)
- `src/pages/pencatat/CetakanHadiah.jsx` — sekolahMap dari koleksi 'sekolah'
- `src/pages/pengurus/SijilPenyertaanPP.jsx` — PP muat turun sijil penyertaan
- `src/pages/pengurus/SijilPencapaianPP.jsx` — PP muat turun sijil pencapaian
- `src/pages/SchoolLanding.jsx` — halaman public (jadual/keputusan/rekod)
- `src/utils/postRasmiUtils.js` — rekod detection + medal_tally + mata_olahragawan + rollbackPostRasmi
- `src/utils/rekodUtils.js` — fetch rekod S/D/N/K per acara
- `src/utils/finalistUtils.js` — algoritma pilih finalis (selectFinalists guna h.fasa)
- `src/utils/startListPdfUtils.js` — PDF generation + resolveIsLompatTinggi + assignLorongFinal/Heat
- `src/utils/sijilUtils.js` — penjana PDF Sijil Penyertaan (dikongsi admin preview + PP)
- `src/utils/sijilPencapaianUtils.js` — senarai pencapaian (individu + relay) + penjana PDF Sijil Pencapaian

## E-Sijil (fix 2026-07-09)

**PDF WYSIWYG** — kedua-dua penjana sijil (`sijilUtils.js`, `sijilPencapaianUtils.js`):
- `pdf.text()` guna `baseline: 'middle'` — mesti padan dengan preview drag admin (`translateY(-50%)`)
- Saiz halaman PDF ikut nisbah template (`getImageProperties`), bukan paksa A4 — template bukan-A4 tak herot
- `ESijil.jsx` handlePreview panggil `janaSijilPDF()` yang sama dengan PP — JANGAN tulis logic PDF berasingan

**Fix 2026-07-13 — medan kosong & multi-baris:**
- Preview admin (`handlePreview`) dulu ada fallback dummy (`'15 Jun 2025'`, `'Nama Kejohanan Belum Ditetapkan'`)
  walaupun kolum dikosongkan — preview tak sepadan PDF sebenar (PP). DIBUANG — kini `namaKejohanan`/
  `tarikhKejohanan` dihantar terus tanpa fallback. Medan kosong = `if (!pos || !teks) return` dalam
  `lukis()` = terus tak dicetak, WYSIWYG 100% dengan sijil PP
- **Nama Kejohanan sokong 2 baris** — input jadi `<textarea>`, admin tekan Enter untuk pecah baris
  (cth. baris 1 nama, baris 2 daerah/tahun). `lukis()` dalam kedua-dua util `.split('\n')`, blok
  di-center menegak pada titik y (`y0 = pos.y - (lines.length-1)/2 * lineH`), `lineH` guna unit pt→mm
  (`size * 0.3528 * 1.15`). Preview drag label guna `whiteSpace: 'pre'` + `lineHeight: 1.15` supaya sama

**Kelayakan sijil:**
- Sijil Penyertaan: SEMUA atlet dalam collection `atlet` (kodSekolah match) — TIADA tapisan acara.
  SENGAJA: pemain simpanan pun dapat sijil. Jangan tambah filter pendaftaran/acaraIds.
- Sijil Pencapaian individu: `mata_olahragawan.acaraDetail_*` rank ≤ hadKedudukan
- Sijil Pencapaian relay: scan heat final (`fasa` final/terus_final), `statusKeputusan` dalam
  `['ada_keputusan', 'rasmi', 'diterima']` — `ada_keputusan` = publish admin, `diterima` = publish
  pencatat. Setiap ahli `ahliPasukan[]` dapat sijil individu sendiri (nama sendiri, bukan nama pasukan).

**Relay pasukan tanpa ahli (fix 2026-07-09, commit f92cc7b):**
- `ambilSenaraiPencapaian()` return `{ senarai, pasukanTanpaAhli }` — BUKAN array terus
- `pasukanTanpaAhli` = pasukan relay menang (rank ≤ had) tapi `ahliPasukan[]` kosong/tiada nama —
  dulu dilangkau senyap, sekarang dikesan dan dilaporkan
- `SijilPencapaianPP.jsx` papar kotak amaran amber: senarai acara/pasukan/kedudukan terjejas +
  arahan hubungi admin untuk isi nama ahli dalam heat
- Nota UI dibetulkan: relay dapat sijil individu automatik (nota lama "hubungi admin" mengelirukan)

## Audit Multi-Tenant Menyeluruh (9 Jul 2026)

**Rating sistem keseluruhan: 4.7/5 — SEDIA PRODUKSI peringkat daerah/negeri**

Objektif user: multi-tenant terasing, selamat, laju bila ramai user. Semua fix
di-test emulator + deploy live + push GitHub.

- **Silap masuk tenant lain: MUSTAHIL** — schoolId dalam path, session terkunci, rules halang. Conflict antara tenant takkan berlaku.
- **Skala 10k user: TAHAN** — baca jutaan OK (cost naik, bukan lambat), tulis tersebar per-tenant, `pendaftaran_counter` per-sekolah + transaction (tiada hotspot).
- **Fix siap:** S1 (session pencatat), R1 (double-count medal), S2 (rate-limit), P1 (lazy xlsx) — lihat seksyen bawah.
- **Backup per-tenant: SELAMAT** — semua path `tenants/{schoolId}`, dilindung kod+rules 2 lapis.
- **0.3 yang tinggal:** rate-limit belum kalis-pintas 100% (perlu Cloud Function), tiada backend logik server, medal_tally teori boleh dekati 1 MiB pada kejohanan sangat besar, 11 lint error pre-existing.
- **Jadi 5.0 bila:** tambah Cloud Functions (rate-limit server-side + operasi sensitif + audit log).

## Security — Firestore Rules (SIAP 2026-07-08, S1 fix 2026-07-09)

**Rating keselamatan: 4.8/5 — SIAP untuk deploy peringkat daerah/negeri**

### Multi-Tenant Isolation via Session Doc (commit 6af7947)
- `canWriteTenant(schoolId)` — semua write kena verify:
  - `isSuperadmin()`, ATAU
  - `isAdminOfSchool(schoolId)`, ATAU
  - `sessionExists(schoolId)` — anonymous user dengan session doc valid
- Session doc: `tenants/{schoolId}/sessions/{anonUid}` — dicipta lepas PIN verified
- Rules cegah spoof: `anonUid == request.auth.uid`, schoolId path == data, kodSekolah wujud
- Immutable (create + delete sahaja, no update)
- Auto-expire 8 jam via `expireAt` field

### S1 — Ketatkan session pencatat (commit 46aa4fe, 2026-07-09)
- **Masalah lama:** rules buta percaya client bila `role=='pencatat'` — sesiapa
  boleh cipta session pencatat palsu untuk mana-mana tenant.
- **Fix:** helper `getUserDoc(schoolId, userDocId)` — rules kini sahkan di server:
  - `userDocId` wujud dalam `tenants/{schoolId}/users/`
  - `role == 'pencatat'`, `kodAkses` padan, `isAktif != false`
- Kongsi 1 kodAkses antara banyak pencatat TETAP dibenarkan (userDocId sama sah).
  Tiap peranti dapat anon UID unik → session doc berasingan.
- Disahkan 25/25 test emulator lulus; deployed live.

### TTL Cleanup
- `expireAt` field ditambah ke `sessions` (8 jam) + `login_attempts` (7 hari)
- TTL policy setup di Firebase Console Firestore → TTL (per collection group)
- Firestore auto-padam docs dalam 24 jam selepas expireAt

### Emulator Test
- `test-multitenant-rules.cjs` — 25 test cases, semua pass
- Guna `@firebase/rules-unit-testing` (perlu Java: `/opt/homebrew/opt/openjdk/bin`)
- Jalan: `PATH="/opt/homebrew/opt/openjdk/bin:$PATH" npx firebase emulators:exec --only firestore "node test-multitenant-rules.cjs"`
- Verify cross-tenant write dihalang untuk anon, admin, pencatat, PP
- Termasuk 4 test S1: pencatat sah lulus; palsu (tiada userDocId / userDocId tak wujud / kodAkses salah / cross-tenant) ditolak

### Storage Rules
- Anonymous user TAK boleh upload logos/sijil (size + content-type check)
- Belum enable Firebase Storage untuk projek — rules standby

### Yang Boleh Improved
- ~~Pencatat session — rules tak verify kodAkses~~ ✅ FIXED (S1, commit 46aa4fe)
- ~~R1: `runPostRasmi` medal write guna `getDoc→updateDoc`~~ ✅ FIXED (2026-07-09)
  2 blok kritikal (`mata_olahragawan` + `medal_tally`) dibalut `runTransaction` —
  baca prevDetail/prevContr + tulis dalam satu operasi atomik. Cegah double-count
  bila acara SAMA diproses 2 peranti serentak. Semua logik shift pingat/kat/mata
  dikekalkan. Terbukti: `test-r1-race.cjs` 4/4 lulus (2 proses serentak → kekal 1 emas).
- ~~P1: 4 static import xlsx bengkakkan bundle~~ ✅ FIXED (2026-07-09)
  SekolahSetup, Rekod, Backup, PengurusDashboard tukar `import * as XLSX` →
  `const XLSX = await import('xlsx')` dalam fungsi. xlsx (419 KB) kini chunk
  berasingan, dimuat hanya bila user tekan Template/Import/Backup. Load pertama
  PengurusDashboard turun ~525 KB → 106 KB. Semua rujukan XLSX ada import lokal.
- ~~S2: `login_attempts` public write — rate-limit boleh dipintas~~ ✅ HARDENED (2026-07-09)
  Rules: delete DILARANG; update DITOLAK bila SEDANG terkunci (lockedUntil > now).
  Aliran sah kekal (create + naik attempts + reset selepas lock tamat).
  NOTA: reset penuh kalis-pintas masih perlu Cloud Function — Firestore tanpa
  server tak boleh tahu PIN betul/salah, jadi tulis "attempts:0" tak dapat
  disekat sepenuhnya. Test S2: 5 kes lulus (aliran sah + serangan ditolak).
- Cadangan future: Cloud Function untuk (1) rate-limit server-side penuh (2) audit log

## PP Dashboard — Fixes Kritikal (2026-07-05)

### Pendaftaran Atlet (PengurusDashboard.jsx)
- `handleDaftar` — batch write (1 commit) gantikan sequential await per atlet
- `pendSnap` dalam `handleDaftar` filter `where('kodSekolah', '==', kodSekolah)` — elak pasukan sekolah lain affect label pasukan
- `pasukanUntukBatch` dikira dari `pendSnap` fresh (bukan `pesertaSek` stale) — relay Pasukan B dapat label betul
- Bila relay update (atlet dah ada doc), simpan `pasukanRelay` dalam updateDoc
- Had relay: `hadAcara = hadPasukan × saizPasukan` (bukan raw `hadAtletPerSekolah`)

### Import Excel
- Batch parallel read + batch write (gantikan sequential loop)
- Atlet dah exist + sekolah sama → update (bukan skip)
- Atlet dah exist + sekolah lain → skip + report "X dilangkau (noKP milik sekolah lain)"
- `kodSekolah` dalam atlet doc guna `kodSekolah` dari props (bukan `sekolahData?.kodSekolah`)

### Multi-tenant isolation
- Query `pendaftaranList` filter `where('kodSekolah', '==', kodSekolah)` — PP hanya nampak data sekolah sendiri
- `refreshPend` juga filter by `kodSekolah`

### Tambah button "Padam Semua" dalam Tab Atlet PP
- Hard delete semua atlet + pendaftaran sekolah sendiri (batch delete)
- Confirm dialog sebelum padam

### Admin
- Dashboard: buang button "Sekolah" dan "Buat Kejohanan" — superadmin yang create
- KejohananSetup: create kejohanan terus `statusKejohanan: 'aktif'` (bukan `'persediaan'`)
- KejohananSetup: field `tempoBantahan` + `timerAutoRasmi` telah DIBUANG — tidak dipakai dalam sistem
- KejohananSetup: ada field `defaultLorong` (4–8, default 8) — guna sebagai fallback lorong untuk StartList

### Auth isolation — SESI PER-TAB (fix 2026-08-31)
- **DULU:** PP (Anonymous Auth) dan Admin (Firebase Auth) kongsi localStorage —
  satu identiti Firebase untuk SELURUH browser. Login kedua menimpa yang pertama
  secara senyap; tab lama kekal nampak "login" (sebab `gp_session` sessionStorage)
  tapi setiap tulis Firestore gagal `permission-denied`. Terpaksa guna Incognito.
- **SEKARANG:** `firebase/config.js` set `browserSessionPersistence` — token
  Firebase disimpan dalam **sessionStorage**, skop SAMA dengan `gp_session`.
  Setiap tab dapat identiti sendiri. Admin + pencatat + PP + banyak tenant
  (slug a/b/c/d/e) boleh login SERENTAK. **Incognito tidak lagi diperlukan.**
- Logout kini berskop tab — log keluar satu tab TIDAK membunuh tab lain
- Kesan: tutup tab = log keluar (tiada restore). Sama seperti tingkah laku
  `gp_session` sedia ada, jadi tiada perubahan dari sudut pengguna
- **JANGAN** tukar balik ke `browserLocalPersistence` — clash akan kembali

## finalSetup Path — WAJIB Per-Kejohanan (2026-07-07)

**Path betul:** `tenants/{schoolId}/kejohanan/{kejId}/tetapan/finalSetup`
**JANGAN guna:** `tenants/{schoolId}/tetapan/finalSetup` (global — kosong, salah)

### Fields dalam finalSetup
- `overrideByAcara{}` — key = **acara aceraId**
- `sukuKeSeparuhByAcara{}` — key = **QF aceraId** (untuk QF → SF)
- `separuhKeAkhirByAcara{}` — key = **SF aceraId** (BUKAN QF aceraId!) — untuk SF → Final

### getFinalistSetup lookup
- Semak `separuhKeAkhirByAcara[aceraId]` DAHULU (SF aceraId) sebelum `overrideByAcara`
- `aceraKeys` semak SEMUA — `noAcara`, `aceraId`, `acaraId`, `id`
- Kalau `fasa === 'sukuKeSeparuh'` → guna `sukuKeSeparuhByAcara` sahaja

### KategoriSetup migration
- Bila load `separuhKeAkhirByAcara` dari Firestore, migrate key lama (QF aceraId) → key baru (SF aceraId) guna `sfAceraIdMap`
- Auto-save migration ke Firestore supaya SchoolLanding dapat key betul

### Files yang baca finalSetup (semua per-kejohanan)
| File | Path |
|---|---|
| `admin/KategoriSetup.jsx` | SIMPAN `kejohanan/{kejId}/tetapan/finalSetup` |
| `SchoolLanding.jsx` | BACA — load bila kej bertukar |
| `Home.jsx` | BACA — load bila kejohanan aktif dijumpai |
| `admin/StartList.jsx` | BACA — guna `kejohananId` prop |
| `pencatat/CetakanHadiah.jsx` | BACA — load dari kejohanan aktif |
| `pencatat/InputKeputusan.jsx` | BACA — guna `kejId` dari URL |

### Fix 2026-07-13 — gate simpan `overrideByAcara` + label QF→SF
- **Bug:** `handleSave` (TetapanFinal) ada gate `bestHeat>0||bestTime>0` untuk
  `sukuKeSeparuhByAcara` dan `separuhKeAkhirByAcara`, tapi `overrideByAcara` (→ Final)
  TIADA gate — admin kosongkan kotak BH/BT → tersimpan `{bestHeat:0,bestTime:0}` →
  `getFinalistSetup` terima nilai tu (0 ≠ null) → `selectFinalists` pilih 0 finalis →
  Jana Final kosong. FIXED: gate sama ditambah, kosongkan kotak = balik ke default (1,3)
- **Bug label:** baris QF→SF (UI TetapanFinal) tanda hijau bila jumlah = 8 — tapi QF→SF
  sasaran sebenar ialah GANDAAN 8 (16 tipikal = 2 heat SF × 8 lorong). FIXED: hijau bila
  `total % 8 === 0`, label kini tunjuk maksud terus (`= 16 → 2 heat SF penuh`)

## Cetak Keputusan Admin — Overhaul (2026-07-11, commit 02d3255)
- `/admin/cetak-keputusan` → `CetakKeputusan.jsx`
- **Sumber jadual: `acara.tarikhAcara`** (doc acara sendiri) — BUKAN koleksi `jadual`
  (koleksi tu kosong untuk tenant GP → page kosong "Tiada jadual"). Acara tanpa tarikh → tab "Lain-lain" (`tba`)
- Carian no/nama acara + dropdown filter kategori + butang Padam Tapisan
- Papar SEMUA fasa heat (SARINGAN → SF → FINAL via `sortHeats`/`heatLabel`);
  heat tanpa keputusan berlabel "Belum ada keputusan" (web/PDF/Excel) — JANGAN skip senyap
- PDF ikut hari terpilih + tapisan aktif (dicatat dalam header PDF)
- Excel: **1 sheet per hari**, checkbox ☑ pada tab hari pilih hari mana masuk (default semua)
- `isSelesai(h)` = statusKeputusan dalam `['ada_keputusan','diterima','rasmi']`
- **Menu "Cetak Acara" DIBUANG dari admin** (sidebar/dashboard/route/panduan) —
  Cetak Keputusan rangkum semua. Portal pencatat KEKAL guna `CetakAcara.jsx` (slip hadiah/juruhebah)
- **Fix 2026-07-13:** `CetakAcara.jsx` (portal pencatat) ada bug SAMA — masih baca
  koleksi `jadual` kosong → "Tiada acara untuk hari ini" walaupun acara penuh. Dibaiki
  guna sumber sama (`acara.tarikhAcara`) — fix ni tak dibuat masa overhaul 02d3255 sebab
  fail ni tak disentuh (dikira "portal pencatat, bukan admin")

## Cetak Hadiah Inline dalam InputKeputusan (2026-07-07)

- Butang **"Cetak Keputusan (Juruhebah / Hadiah / Fail)"** muncul dalam pencatat InputKeputusan
- Syarat: `isRasmi && isFinalHeatType && !isSaringanAcara`
- Toggle **3/4/5 pemenang** (default 3, sokong tie via `rank ≤ cetakBilangan`)
- PDF 3 salinan: JURUHEBAH (biru), HADIAH (hijau), FAIL (kelabu)
- Header logo + nama kejohanan + KEPUTUSAN RASMI + tarikh
- Jadual medal (EMAS/PERAK/GANGSA/T4/T5) + Q/q untuk saringan
- Kotak RBK (rekod baru) / rujukan rekod semasa
- Kotak MRKL (menyamai rekod)
- Filename: `Keputusan_No{noAcara}_{kategori}.pdf`
- Load `homeCfg` (logo) dari `tenants/{schoolId}/tetapan/home`
- Load `kategoriMap` dari `tenants/{schoolId}/kejohanan/{kejId}/kategori`

### Cetak Start List Acara Seterusnya (pencatat, 2026-07-26)
- Selepas pencatat tekan "Jana Final" untuk acara saringan, muncul butang
  **"Cetak Start List Acara #{finalDijanaKe} (4 Salinan)"** (putih+border biru, beza
  dari butang hijau Cetak Hadiah) — `pencatat/InputKeputusan.jsx` `handleCetakFinalStartList`
- Guna util KONGSI `buatStartListPDFUnified` (sama admin StartList) → 4 salinan:
  JURUHEBAH / CALL ROOM / TEKNIKAL / FAIL — lorong+nama SAHAJA (tiada keputusan/pingat)
- **READ-ONLY**: hanya baca heat + jana PDF, TIADA tulis Firestore / TIADA sentuh medal_tally
- Gate paparan: `isSaringanAcara && finalDijanaKe` (muncul hanya lepas Final dijana)
- Butang Cetak HADIAH (`handleCetakHasil`) KEKAL gate asal `isRasmi && isFinalHeatType
  && !isSaringanAcara` — cuba longgar utk saringan pernah dibuat tapi DI-ROLLBACK
  (saringan tiada pingat, cetak Hadiah utk saringan mengelirukan). JANGAN buka semula.

## Fixes Kritikal SF/Final (2026-07-07)

### 1. SF heat carry-over keputusan dari QF
- `handleJanaFinal` dalam pencatat: bila tulis heat SF/Final baru, WAJIB reset peserta:
  ```js
  const resetPeserta = p => ({ ...p, keputusan: null, status: 'belum', kedudukan: null,
    rankDalamHeat: null, pecahRekod: null, samaiRekod: null })
  ```
- Admin `StartList.jsx` guna `buatEntryPeserta` yang set `keputusan: null` — betul

### 2. isBetter check untuk rekod
- `rollbackPostRasmi` dan `runPostRasmi`: JANGAN semak `statusRekod === 'aktif'` — rekod lama (manual import) mungkin tiada field ini
- Guna: `rekodSnap.exists()` sahaja

### 3. rollbackPostRasmi lengkap
- Rollback: medal_tally, mata_olahragawan (rekod_ field), tuntutan, badge (pecahRekod/samaiRekod)
- Parameter `grantMedal` — kawal apa yang di-rollback (medal only untuk Final, badge/tuntutan untuk semua fasa)
- Rollback DIPANGGIL bila edit ATAU padam heat rasmi

### 4. buildUpdatedPeserta clear badges
- Tambah `pecahRekod: null, samaiRekod: null` dalam entry — clear badge lama semasa edit

### 5. JanaFinalPanel label BH/BT
- `getFinalistSetup(acara, finalSetup, fasaJana)` — WAJIB pass `fasaJana` supaya label tunjuk nilai yang betul

## AnalisaPingat Sekolah Map (2026-07-07)

- Load `skolMap` dari koleksi `sekolah` dulu, fallback ke `atlet`
- Key = `data.kodSekolah || d.id`, value = `data.namaSekolah || data.nama || kod`

## Lompat Tinggi Auto-Suggest (2026-07-08)

### Logik ranking (`kiraRankLompatTinggi`)
- Sort desc by keputusan (tinggi terbaik dulu)
- Tinggi berbeza → rank sequential (1, 2, 3)
- Tinggi sama → rank sama (tie)
- Manual `p.kedudukan` menang atas auto-suggest
- Return `{ rankMap, tieMap, tieGroups }`

### UI InputPadang
- Board tunjuk badge nombor rank (bulat emas/perak/gangsa) — bukan status "selesai"
- Warning amber untuk tie groups + minta pencatat semak count-back
- **Butang "✎ Edit Manual"** — mode edit, badge circle jadi input number
- Manual override badge "MANUAL" biru
- Auto-uppercase input jenis institusi

### Merentasi tempat
- `postRasmiUtils.runPostRasmi` — auto-suggest jadi rank rasmi bila kedudukan kosong
- `pencatat/CetakanHadiah` PDF + UI preview — sama logic
- Padang biasa (bukan LT) juga terima manual override

## Kategori Utils — Fix PPKI "Di luar julat" (2026-07-13)

**`src/utils/kategoriUtils.js`** — util KONGSI untuk semua logik kategori umur
(PengurusDashboard, PendaftaranSetup admin, validasiPendaftaran). JANGAN tulis
semula `kiraKategori`/`layakUmurMSSM` lokal dalam page baru — import dari sini.

- **Punca bug lama:** penapis jantina `lbl.startsWith('L'/'P')` — kod PPKI seperti
  `BDL12`/`BDP12` (huruf jantina di TENGAH) tersingkir → semua atlet tenant PPKI
  (cth. mssdppki) dapat "Di luar julat kategori"
- `jantinaKategori(k)` — regex `([LP])\d` pada kod/label/nama, fallback huruf pertama,
  tiada penanda → `null` = unisex (layak semua jantina)
- `senaraiKategoriLayak()` — return ARRAY calon tier umurHad terendah sahaja
  (PPKI boleh >1 calon seumur: BDP12/BLP12/BPP12; tenant biasa sentiasa 1).
  Naik kategori KEKAL melalui `kategoriOverride` — julat bertindih 15/19 tak auto-naik
- Semakan kelayakan acara guna `katLayak.includes(acara.kategoriKod)` (bukan `===`
  nilai tunggal); `kategoriKod` yang ditulis ikut kategori acara didaftar jika layak
- TukarKategoriModal kini benarkan kategori SEUMUR (adik-beradik PPKI) + lebih tinggi
- Test: `senaraiKategoriLayak` 16 kes (data sebenar mssdppki + tenant biasa) lulus

### Debug "Tiada atlet layak" (2026-07-22)
- **Corak kod jantina PPKI:** `jantinaKategori()` tafsir jantina dari HURUF SEBELUM
  digit umur (`([LP])\d`). Kod corak `B-[jenis]-[jantina]NN` → huruf KE-3 = jantina.
  Cth `BLP15` → 'P' sebelum '15' → **PEREMPUAN** (pasangan lelaki = `BLL15`).
  Kategori doc TIADA field `jantina` — sistem SENTIASA teka dari kod.
- **Punca "Tiada atlet layak"** (PengurusDashboard inline daftar): field `acara.jantina`
  (dipilih manual di AcaraSetup) TAK PADAN jantina tersirat `acara.kategoriKod`.
  Penapis `senaraiKategoriLayak(...).map(k=>k.kod).includes(acara.kategoriKod)` — bila
  acara set 'L' tapi kategoriKod tafsir 'P', kod tak masuk senarai → 0 atlet layak.
- **Kes sebenar:** acara 123C LOMPAT JAUH `kategoriKod:'BLP15'` tersalah tag `jantina:'L'`
  → 0 atlet. Betulkan `jantina:'P'` (BUKAN tukar kod) → 19 atlet perempuan muncul.
- **Ini silap tag TENANT, bukan bug sistem.** User TOLAK cadangan amaran auto
  (jantina-vs-kod) sebab tenant lain guna corak kod berbeza — amaran keras boleh kacau
  tenant lain. JANGAN tambah gate/amaran jantina-vs-kod global.

## Rekod Detection Gate (2026-07-08)

### HANYA acara akhir/final/terus_final
```js
const isFinalPeringkat = ['akhir', 'final', 'terus_final'].includes(acaraDoc.peringkat || '')
```
- Sebelum: rekod detect di **semua fasa** (saringan_qf/sf, separuh_akhir) → badge RBK muncul di heat saringan
- Sekarang: gate `isFinalPeringkat` untuk individu + relay
- **JANGAN** revert ke "semua fasa" — konfusi audience

### `getNamaSekolah` prefetch sekolah collection
- Fallback: `p.namaSekolah` → `sekolahNamaMap[kodSekolah]` → `p.kodSekolah`
- Rekod relay simpan namaSekolah betul (SK PASIR GAJAH) bukan kodSekolah (TBA2006)

### `isBetter` — buang normaliseSaat buggy
- Prestasi disimpan sebagai saat penuh (100M 9.58s = `9.58`, 800M 1:52.30 = `112.30`)
- Sebelum: `n < 10` dianggap mm.ss format → 5.00s dinormalise jadi 300 → tuntutan 10s "lebih baik"
- Sekarang: bandingkan terus tanpa normalisasi

### `autoCleanKesanRekod` — match variant + loop semua
- Match namaAcara vs namaAcaraPendek dari kedua sisi (rekod ↔ acara)
- Loop **SEMUA** acara match (kalau ada 100M L12A heat + final berasingan)
- Padam badge dari heat + `mata_olahragawan.rekod_{acaraId}` untuk semua

## Medal Tally Rollback + Backfill (2026-07-08)

### `rollbackPostRasmi` scan medal_tally penuh
- Sebelum: loop peserta dari caller (mungkin peserta BARU selepas edit) — miss stale contrib
- Sekarang: STEP 1 scan collection medal_tally, cari `contrib_{heatId}_*` semua, padam
- STEP 2 rollback mata_olahragawan untuk peserta semasa
- Pastikan tally konsisten walaupun peserta ubah kedudukan

### `backfill-medal-tally.cjs` — Nuclear rebuild
- Padam SEMUA medal_tally + mata_olahragawan existing
- Rebuild dari heat rasmi (fasa=`final`/`terus_final` + statusKeputusan=`rasmi`/`diterima`)
- Skip saringan, DNS/DNF/DQ
- Guna admin login (`ADMIN_EMAIL` + `ADMIN_PASSWORD` env vars)
- Jalan bila medal tally salah sync dengan heat

## UX Improvements (2026-07-08)

### Modal Akses Staff (Home.jsx + SchoolLanding.jsx)
- Buang card Pengurus Pasukan (redundan — dah ada di Akses Pantas)
- Ganti footer "Log Masuk Admin" jadi card ADMIN besar
- Modal sekarang: **PENCATAT (hijau) + ADMIN (biru gelap)**

### Lupa Kata Laluan Login Admin (2026-07-12)
- `Login.jsx` ada link "Lupa kata laluan?" bawah medan kata laluan — panggil
  `hantarResetPassword(emel)` (`firebase/auth.js`, `sendPasswordResetEmail`)
- Mesej maklum balas SAMA walau akaun tak wujud — elak user enumeration
- Berfungsi untuk superadmin + semua admin tenant (Firebase Auth email/password)
- Superadmin juga boleh reset via Firebase Console → Authentication → Reset password

### Lupa PIN PengurusLogin
- Fix 2026-07-13: dulu gagal "Ralat sistem" — PP belum login tiada session, rules tolak write.
  Kini: modal `signInAnonymously` dulu; rules `sekolah/{kod}` benarkan update TERHAD
  `hasOnly(['pinHash','pin','updatedAt'])` + `request.auth != null`. PIN = kawalan lembut
  (pinHash public-readable); reset selamat penuh perlu Cloud Function (future)
- Trigger di `PengurusLogin` (page paling logik untuk PP)
- Flow: kod sekolah + e-mel → semak match → jana PIN 6 digit rawak → hash simpan → papar sekali
- Hanya muncul bila schoolId sudah resolved dari slug

### bibPrefix untuk relay
- Row relay tunjuk `namaSekolah` + `bibPrefix` (biru mono) + `Pskmn A/B/C`
- Sebelum: cuma `TBA2001` (kod sekolah teknikal) — susah untuk juruhebah
- `matchCarian` tambah bibPrefix ke carian
- `sekolahMap` + `bibPrefixMap` dua-dua load dari `tenants/{schoolId}/sekolah`

### JanaFinalPanel — Susun Lorong Manual (checkbox)
- Default: **WA seeding auto** — preview tunjuk anggaran WA, jana guna `assignLorongFinal`
- Checkbox **"Susun Lorong Manual"** (hanya untuk `fasaJana !== 'sukuKeSeparuh'` + `isLorongAcara`)
- Tick → ▲▼ aktif, `useEffect` tidak reset susunan, jana guna susunan panel terus
- Untick → reset ke WA preview semula
- QF→SF (serpentine seeding) — checkbox **disembunyikan**, WA auto sahaja
- `handleJanaFinal(finalistList, isManual)` — `isManual=true` skip `assignLorongFinal`
- `lorongKumpulan` prop dipass dari parent untuk WA preview dalam panel
- LT (padang_lompat) — checkbox tidak muncul (`isLorongAcara=false`), lorong tidak diassign

### AcaraSetup — noAcara flexible
- Buang restriction `/\D/g` strip non-digit
- Allow text/number/mix: `101`, `OSSOM-P`, `A1`, `4x100M-FINAL`
- Sistem features `Number(noAcara)` auto-langkau text (NaN filter)

### KategoriSetup cleanup
- Tab filter: whitelist `SR/SM/PPKI` sahaja (buang custom tenant seperti "SEKOLAH RENDAH")
- **Fix 2026-07-12:** kategori jenis custom WAJIB tetap dipapar — dikumpul bawah group/tab
  `LAIN` (`jenisOf(k)` helper). Dulu whitelist buat kategori custom HILANG terus dari
  paparan (page nampak kosong walaupun JUMLAH > 0, cth tenant MSSDPPKI 18 kategori)
- Modal: buang butang preset — input text sahaja + panduan biru
- Modal: buang Bahagian 3 "Kuota Atlet Per Sekolah" — sekolah bebas daftar tanpa had
- Table: buang kolum "Atlet / Sekolah (L | P)"
- Had per acara dikawal oleh `acara.hadAtletPerSekolah` dalam AcaraSetup

### AcaraSetup — buang duplicate butang
- Buang butang top-right "Padam Semua" + "Tambah Acara"
- Kekal butang dalam toolbar tengah + footer jadual

## PP Dashboard — Pautan Kumpulan & Dokumen (2026-07-09)

### TetapanHome — field baru Pautan Kumpulan
- `tajukWasap` + `arahanWasap` — tajuk & arahan untuk card WhatsApp dalam PP
- `tajukTelegram` + `arahanTelegram` — tajuk & arahan untuk card Telegram dalam PP
- **Logik hide:** kalau `tajukWasap` kosong → card WhatsApp TIDAK dipapar (walaupun `linkWasap` ada)
- Sama untuk Telegram — `tajukTelegram` kosong = hide

### PengurusDashboard — card compact 2-kolum
- Card muncul di atas tab bar, betul bawah header
- Grid 2-kolum (sm ke atas), 1-kolum pada mobile
- Icon bulat warna + tajuk tebal + arahan kecil + anak panah hover
- Dokumen muat turun dalam format card yang sama (navy)
- Fetch dari `tetapan/home` dalam `fetchAll` yang sedia ada

### Target user
- Pengurus Pasukan umur 45+, kemahiran ICT sederhana/lemah
- Card compact — bukan butang besar full-width (feedback: terlalu besar)
- Teks tindakan jelas, arahan dari admin boleh customise per kejohanan

## Admin Pengesahan Peserta (2026-07-09)

- Route: `/admin/kejohanan/:kejId/pengesahan-peserta` → `PengesahanPeserta.jsx`
- Sidebar: Group Pengurusan, bawah Start List, label `✅ Pengesahan Peserta`
- Header: counter besar `X / Y Sekolah Disahkan` + badge status keseluruhan
- Filter: `Semua` | `Disahkan` | `Belum Sahkan` dengan counter per tab
- Jadual flat: Bil · Sekolah · Kod · Status (✓ Disahkan / Belum Sahkan / Bypass) · Tarikh Sahkan
- Bypass buka kunci/kunci semula terus dari page ini (dengan confirm dialog)
- PDF ringkas: nama sekolah, status, tarikh — header biru
- Data: `pengesahan/{kodSekolah}` per kejohanan + `sekolah/{kodSekolah}.bypassPengesahan`
- **Tapis sekolah**: baca `pendaftaran` kejohanan → ambil `kodSekolah` unik → match koleksi `sekolah` — sekolah yang tak daftar tidak dipapar (selamat untuk old + new tenant)

## SekolahSetup — Butang Bypass Per Sekolah (2026-07-24)

Admin → Daftar Sekolah, kolum tindakan setiap baris ada **2 butang bypass** (per
sekolah, disimpan dalam doc `tenants/{schoolId}/sekolah/{kodSekolah}`):

### 1. `Buka Daftar` — field `bypassDeadline` (boolean, label lama "Bypass Tarikh")
- Toggle ON/OFF (`doToggleBypass` — SekolahSetup.jsx). Badge amber "BUKA DAFTAR".
- **Nota:** field Firestore kekal `bypassDeadline` (elak migrasi) — cuma label UI je "Buka Daftar".
- **Satu butang buka SEMUA sekatan pendaftaran** untuk sekolah tu:
  1. **Tarikh tutup** (`PengurusDashboard.jsx`): `pendaftaranTutup = tamatDaftarLepas && !sekolahData?.bypassDeadline`
     — ON → boleh add/buang atlet walau `tarikhTamatDaftar` lepas; OFF → ikut tarikh.
     (Butang "Buang" atlet memang guna `!pendaftaranTutup`, jadi turut terbuka.)
  2. **Heat sudah dijana** (GATE 8, add atlet): `if (heatSnap.size > 0 && !bypassAktif)`
     dgn `bypassAktif = sekolahSnap.data().bypassDeadline` — ON → PP boleh add atlet
     walau heat dah dijana untuk acara tu.
- **Aliran:** admin ON Buka Daftar → PP add/edit/buang atlet → admin jana heat SEMULA
  di StartList → admin OFF Buka Daftar (kunci balik). PP tak nampak perubahan start
  list sampai admin jana heat semula.
- PP nampak **banner HIJAU** "Pendaftaran Dibuka Semula oleh Pentadbir" bila
  `tamatDaftarLepas && bypassDeadline` (ganti banner merah "Tempoh Tamat").
- **Fix 2026-07-24:** dulu `bypassDeadline` DITULIS tapi TAK PERNAH DIBACA (butang draf,
  tiada kesan). Kini disambung ke `pendaftaranTutup` DAN GATE 8.

### 2. `Bypass Sahkan` — field `bypassPengesahan` (boolean)
- Toggle ON/OFF. Dikuatkuasa di `PengurusDashboard.jsx:isDikunci` (buka kunci PP yang
  sudah sahkan peserta). Butang sama juga di `PengesahanPeserta.jsx`.

### DIBUANG KEKAL: butang "Buka Acara" (2026-07-24)
- Dulu ada butang ke-3 "Buka Acara" + modal + field `sekolah.pendaftaranBukaAcara.{aceraId}`
  (buka semula pendaftaran per-acara selepas heat dijana). **Dibuang kekal** atas arahan
  user (flow terlalu banyak/rumit). GATE 8 (`heatSnap.size > 0`) memang tak pernah baca
  field ini — jadi butang tu draf tak berfungsi. **JANGAN** tambah balik konsep bypass
  per-acara; guna reset/jana heat semula di StartList kalau perlu ubah peserta selepas heat.

## Pengurusan Pengguna (UserManagement) — Pencatat Login

- Route admin: `/admin/pengurusan-pengguna` → `UserManagement.jsx`
- Firestore path: `tenants/{schoolId}/users/{docId}` — ada `kodAkses`, `pinHash`, `role`, `isAktif`
- Login pencatat guna: **slug sekolah** (bukan schoolId) + **kodAkses** (uppercase) + **PIN 6 digit**

### Debug Pencatat Gagal Login — Semak Urutan
1. **"Kod sekolah tidak dijumpai"** → `slugIndex/{slug}` tiada atau `aktif: false` — berlaku kalau tenat dibuat manual (bukan via SuperadminPanel)
2. **"Kod akses tidak dijumpai"** → `tenants/{schoolId}/users` kosong, atau `kodAkses` tak match (sensitif huruf besar — kod login auto-uppercase, Firestore wajib simpan uppercase juga)
3. **"PIN tidak betul"** → `pinHash` dalam Firestore tak match — berlaku kalau PIN ditukar tapi hash lama masih ada, atau PIN diinput dengan spasi
4. **"Akaun ini tidak aktif"** → `isAktif: false` dalam user doc

### Punca biasa tenat baru gagal
- `slugIndex/{slug}` wujud tapi `aktif: false` — semak Firebase Console → Firestore → `slugIndex`
- User doc ada `pin` field (plain text lama) tapi tiada `pinHash` — wajib ada `pinHash` untuk login berjaya
- Superadmin create tenat via `SuperadminPanel.jsx` → `createAdminAccount()` → `slugIndex` auto-cipta dengan `aktif: true`

## Superadmin Impersonation — Admin / Pencatat / PP (2026-07-11)

### Hook berpusat `src/hooks/useSchoolId.js` — WAJIB untuk page admin baru
- `useSchoolId()` → `{ schoolId, namaSekolah, isSuperadmin }` — resolve `gp_view_school`
  (sessionStorage) untuk superadmin, `userData.schoolId` untuk admin biasa
- **JANGAN** baca `userData?.schoolId` terus dalam page admin — superadmin dapat kosong
  → page tersangkut loading (bug freeze sidebar lama). Guna hook, atau `viewSchool()`
  untuk fungsi bukan-hook (cth. `AdminLayout`, `Panduan.getKejId`)
- Fix freeze 2026-07-11: AdminPanel, AksesPantasPage, BukuKongsiSetup, PengesahanPeserta,
  MedalTally, StartList, Panduan, AdminLayout — semua kini guna hook/helper

### Konteks kejohanan `gp_kej_aktif` — fix stale (2026-07-12)
- Masalah: superadmin masuk Tenant A → `gp_kej_aktif` simpan kejId Tenant A; masuk
  Tenant B pula → menu kejohanan (Kategori/Acara/StartList/Pengesahan) navigate guna
  kejId lama → page kosong / "Sesi Tamat"
- Fix 1: `masukSebagaiAdmin()` (SuperadminPanel) — `removeItem('gp_kej_aktif')` setiap masuk tenant
- Fix 2: `navKejohanan()` (AdminLayout) — cache hanya dipakai bila `kej.schoolId`
  padan tenant semasa (`viewSchool().schoolId` untuk superadmin); tak padan → fallback
  fetch Firestore. Semua penulis `gp_kej_aktif` memang simpan `schoolId` dalam doc

### Shortcut login superadmin dari landing tenant (2026-07-12, fix race 2026-07-15)
- `Login.jsx`: bila role `superadmin` DAN datang dari SchoolLanding (`state.schoolSlug` ada)
  → auto set `gp_view_school` (schoolId dari `state.schoolId`, fallback resolve `slugIndex/{slug}`)
  + `clearViewPortal()` + buang `gp_kej_aktif` → terus ke `/admin` tenant tu
  (sama kesan seperti tekan "Masuk" dalam SuperadminPanel)
- Login superadmin dari `/login` terus (tanpa state slug) → ke `/superadmin` macam biasa
- Admin tenant biasa (role `admin`) tidak terjejas — haluan ikut `HALUAN_PERANAN`
- **Bug fix 2026-07-15**: `handleHantar` (submit borang log masuk) dulu `navigate(HALUAN_PERANAN[role])`
  terus lepas `login()` berjaya — race dengan `useEffect` shortcut di atas (baris ~70) yang
  patut redirect ke `/admin` tenant. Submit borang menang race → superadmin dari landing tenant
  (klik "Login Staff" → "Admin") tersasar ke `/superadmin` walaupun `slugTenant` wujud dalam
  `location.state`. Fix: `handleHantar` kini semak `sesi.role === 'superadmin' && slugTenant` dulu
  — kalau match, biarkan `useEffect` uruskan redirect (jangan navigate terus dalam handler)

### Portal Pencatat & PP untuk superadmin
- SuperadminPanel menu ⋯ → "📝 Masuk sebagai Pencatat" / "👥 Masuk sebagai PP"
- Konteks: sessionStorage `gp_view_portal` = `{ schoolId, schoolSlug, kodSekolah?, namaSekolah?, name }`
  — helper `viewPortal()/setViewPortal()/clearViewPortal()/withPortalView()` dalam useSchoolId.js
- `withPortalView(userData)` — gabung konteks portal ke userData bila role superadmin
  (role KEKAL 'superadmin' supaya semakan bolehEdit dll lulus). Semua page portal
  (pencatat ×5, pengurus ×5) guna pattern `const { userData: authData } = useAuth();
  const userData = withPortalView(authData)`
- Guard `RequirePencatat`/`RequirePengurus` (App.jsx): superadmin lulus jika
  `viewPortal().schoolId` ada; jika tiada → redirect `/superadmin`
- **PP perlu kodSekolah**: `PengurusLayout` papar picker sekolah (`PilihSekolahSuper`)
  bila superadmin belum pilih; banner amber "⚡ Mod Superadmin" ada butang
  Tukar Sekolah + Kembali ke Superadmin; `<main>` di-key `kodSekolah` supaya page remount
- Logout dalam portal (superadmin) = keluar mod sahaja (`clearViewPortal` + `/superadmin`),
  BUKAN logout Firebase
- Firestore rules TIDAK diubah — `isSuperadmin()` memang dah benarkan semua tenant
- `masukSebagaiAdmin` panggil `clearViewPortal()` — elak konteks portal stale

### Fix 2026-07-13 — page dikongsi admin+pencatat (Rekod.jsx, CetakAcara.jsx) tersangkut kosong
- **Bug:** `admin/Rekod.jsx` dan `admin/CetakAcara.jsx` dipakai serentak sebagai page
  admin (`/admin/rekod`) DAN page pencatat (`/:slug/pencatat/rekod`, `/:slug/pencatat/cetak-acara`
  — lihat App.jsx lazy import `PencatatRekod`/`PencatatCetakAcara`). Bila superadmin
  "Masuk sebagai Pencatat", cuma `gp_view_portal` diset — tapi dua fail ni baca
  `gp_view_school` sahaja (konteks mod admin) → `schoolId` kosong → error Firestore
  "Invalid collection reference" (`tenants//rekod`) / page tersangkut "Memuatkan..."
- Fix: `Rekod.jsx` + `CetakAcara.jsx` kini `withPortalView(authData)` macam page portal lain
- Fix tambahan `useSchoolId()` hook sendiri — utamakan `viewPortal()` bila wujud
  (hanya wujud semasa mod portal aktif; `gp_view_school` boleh stale dari tenant admin
  sebelumnya) — ini turut fix `StartList.jsx` pencatat yang guna hook ni terus
- **Pengajaran:** page yang lazy-import dua kali dalam App.jsx (sekali untuk route admin,
  sekali untuk route pencatat/pengurus) WAJIB guna `withPortalView` — jangan baca
  `userData?.schoolId` terus walaupun nampak macam "page admin"

## SuperadminPanel UX Overhaul (2026-07-09)

### Kad Statistik Clickable + Filter
- 4 kad KPI (Jumlah/Aktif/Digantung/Perlu Tindakan) — clickable untuk auto-tapis
- Klik kad → set `tabAktif='sekolah'` + `tapis=<jenis>` dengan ring biru sekeliling kad aktif
- "Perlu Tindakan" kira sekolah baki ≤30 hari (termasuk yang sudah tamat)

### Toolbar Cari + Filter + Susun
- Search box: nama sekolah, daerah, slug, nama admin
- Filter chip: Semua / Aktif / Digantung / Expiry ≤30 (segmented control style)
- Susun dropdown: Nama / Expiry / Status
- Counter "X / Y sekolah" di kanan

### Row Table
- Avatar bulat inisial sekolah dengan warna auto (hash nama) — `warnaAvatar()` + `inisial()`
- Buang prefix `SK/SMK/SR/SM/PPKI/SJK` dari inisial
- Status pill besar dengan dot warna (hijau/merah/kuning)
- Expiry tunjuk tarikh + label baki hari untuk ≤30 hari
- Hover row = highlight biru halus
- Header sticky (`sticky top-0 bg-gray-50`)

### Menu ⋯ Dropdown (fixed position)
- Buang 5 butang inline; kekal butang "Masuk" primary + ikon ⋯
- Dropdown pakai `position: fixed` dengan koordinat dari `getBoundingClientRect()` — supaya tak clipped oleh parent overflow
- Auto tutup bila scroll/resize/click luar
- Items: Reset Password / Perbaharui Langganan / Tangguh/Aktifkan / Data & Reset / Padam
- Header dropdown tunjuk nama sekolah (context)

### Tab Bar
- Underline tebal (`h-0.5 rounded-t`) untuk tab aktif
- Saiz teks `text-sm` (dari `text-xs`)
- Padding `px-6 py-4` untuk sentuh yang lebih besar

### Kolum URL
- Papar URL penuh `goldpodium.web.app/{slug}` (bukan hanya `/slug`)
- Klik terus buka halaman sekolah

## Auto-Suspend Bila Expired / Suspend (2026-07-09)

### Sync `tenants.status` ⇄ `slugIndex.aktif`
- `tangguhSekolah` — update `tenants.status='suspended'` + `slugIndex.aktif=false`
- `aktifkanSekolah` — update `tenants.status='active'` + `slugIndex.aktif=true`
- Public SchoolLanding baca dari `slugIndex.aktif` — sync ini pastikan public block juga

### Auto-suspend bila langganan tamat (cascade)
- `firebase/auth.js` — bila admin cuba login & `tarikhExpiry < now`:
  - Auto set `tenants.status='suspended'` + `slugIndex.aktif=false` + `autoSuspendPada`
  - Throw `auth/account-expired`
- `SchoolLanding.jsx` — first line of defence untuk public:
  - Load tenant → semak `expiryMs`
  - Kalau expired → auto-suspend + tunjuk skrin `tidakAktif`
  - Kalau `status='suspended'` → skrin `tidakAktif`

### Kesan cascade
- Admin login → error
- Admin dah login → `useLesen` hook block dashboard
- Public landing → skrin Tidak Aktif
- Pencatat/PP login → block via `slugIndex.aktif=false`

## Panel Superadmin — Tab Akaun (2026-07-09)

### Purpose
- Track pendapatan langganan Goldpodium (SaaS multi-tenant)
- Superadmin cipta entry manual bila terima bayaran

### Firestore Path
```
tenants/{schoolId}/langganan_sejarah/{docId}
  ├── schoolId, tarikhBayaran, tarikhMula, tarikhTamat (Timestamp)
  ├── pakej: 'free'|'school'|'district'
  ├── jumlahRM: number
  ├── status: 'sah' | 'menunggu'  (Batal DIBUANG — guna Padam)
  ├── noRujukan: 'INV-2026-001' (auto-jana ikut collectionGroup scan)
  ├── nota: string
  └── dicipta, dikemaskinPada (serverTimestamp)
```

### Firestore Rules
- Path spesifik: `match /tenants/{schoolId}/langganan_sejarah/{docId}` — superadmin sahaja
- Collection group: `match /{path=**}/langganan_sejarah/{docId}` — untuk `collectionGroup(db, 'langganan_sejarah')` query dalam Tab Akaun

### Files
- `src/pages/superadmin/TabAkaun.jsx` — komponen utama tab
- `src/pages/superadmin/SuperadminPanel.jsx` — integrate TabAkaun via `<TabAkaun sekolahList={sekolah} />`

### KPI Cards (5)
- Bulan Ini · Tahun Ini · Sepanjang Masa · Menunggu Bayaran · Purata/Bulan

### Carta
- Bar chart 12 bulan terkini (SVG native) — status Sah sahaja
- Pie chart pecahan pakej (Percuma/Sekolah/Daerah)

### Modal Entry (Tambah/Edit)
- Sekolah (dropdown, disabled masa Edit)
- Pakej + Status
- Jumlah RM (input manual)
- 3 tarikh: Bayaran / Mula / Tamat
- No Rujukan — auto-jana `INV-{tahun}-{nnn}` kalau kosong (scan collectionGroup)
- Nota

### Modal Backfill Auto
- Scan semua tenant → cipta entry dari `tarikhMula` + `tarikhExpiry` sedia ada
- Jumlah RM = 0 (edit manual selepas)
- Skip sekolah yang sudah ada entry (idempotent)
- Log real-time

### Cetak Resit (per row — 1 klik)
- Butang **ikon 📄** dalam kolum Tindakan (bukan dalam menu ⋯)
- PDF A4: header biru "GOLD PODIUM" + label "RESIT" kuning
- Butiran: no resit, tarikh, nama sekolah, pakej, tempoh, status, jumlah dalam kotak biru besar
- Signature line, filename `Resit_{noRujukan}_{sekolah}.pdf`

### Cetak Statement Sekolah
- Butang toolbar "📑 Statement Sekolah"
- Modal: search + pilih sekolah + toggle sepanjang masa / Dari-Hingga
- PDF: header, autoTable semua entry, ringkasan (Sah + Menunggu + Jumlah Keseluruhan)

### Export Semua (filtered)
- PDF landscape dengan autoTable (semua entry dipapar)
- Excel dengan xlsx lib (semua entry dipapar, satu sheet)

### Menu ⋯ per entry
- Edit / Tandakan Sah / Tandakan Menunggu / 🗑 Padam
- Status "Batal" DIBUANG — kalau nak buang entry, guna Padam

## Demo Tenant + Promo Page + Footer Kredit (2026-07-09)

### Tenant Demo — goldpodium.web.app/demo
- Tenant dummy SEBENAR untuk butang "Cuba Demo": slug `demo`, schoolId `skl_demo`, kejohanan `KEJ-DEMO-2026`
- Route statik `/demo` (mockup `Demo.jsx`) DIBUANG dari `App.jsx` — URL `/demo` kini ditangkap `/:slug` → SchoolLanding sebenar. `Demo.jsx` DIPADAM terus (2026-07-10, commit 31eed88) — ada harga RM150 yang tak sepatutnya dipapar
- Data fiktif: 6 sekolah (GML/HRJ/SAM/BKI/PEM/TMM), 8 acara — 4 selesai (heat `fasa: 'final'`, `statusKeputusan: 'rasmi'`) + 4 akan datang, medal_tally + contrib, 4 rekod `D` aktif
- Tenant expiry 2099 — takkan kena auto-suspend
- **Reset data demo**: `ADMIN_PASSWORD=... node seed-demo-tenant.cjs` (login superadmin, idempotent — overwrite doc sama)

### Promo Page (Landing.jsx)
- Seksyen baru "Kelebihan Sistem" — 8 kad (Portal PP, Start List Auto, Medal Tally, Rekod S/D/N/K, Multi-tenant Selamat, Cetakan 1 Klik, PWA, Pengesahan Online) — antara banner social proof dan seksyen Harga, guna const `KELEBIHAN`
- Stat bar hero: `7 Ciri` → `15+ Kelebihan`
- Semua butang "Cuba Demo" kekal `<Link to="/demo">` — tak perlu ubah, slug tangkap

### Footer Kredit Tenant (SchoolLanding.jsx)
- Baris footer semua tenant: "Sistem ini dibina oleh **Gold Podium** · **Berminat? →**" — dua-dua link ke `/` (promo page), buka tab baru
- Terpakai automatik semua tenant (hardcoded dalam SchoolLanding, bukan per-tenant config)

## PageSpeed / Perf & A11y (2026-07-11)
Baseline PageSpeed: promo `/` mobile 70 / desktop 96; tenant `/ppkikmn` mobile 56 / desktop 83
(LCP mobile 7.3s — punca: bundle JS + tunggu Firestore; TBT rendah, bukan isu kod berat).
Fix yang dibuat (terpakai semua tenant):
- `index.html`: `preconnect` firestore + identitytoolkit, `lang="ms"`, meta description, title deskriptif
- `SchoolLanding.jsx`: aria-label butang refresh, kontras `white/40→75` (namaAgensi) +
  ikon refresh `white/35→70`, tab pill `gray-500→600`, landmark `<main>` balut kandungan
- Skor 90+ mobile first-visit perlu SSR — TIDAK berbaloi, jangan cadang ubah seni bina
- Lawatan ulangan laju (PWA cache) — skor lab first-visit sahaja

## Dasar Harga (2026-07-10)
- **JANGAN papar sebarang harga (RM)** di promo page, demo tenant, footer atau mana-mana halaman awam
- CTA sentiasa hubungi WhatsApp (`NO_WA` dalam `Landing.jsx`) — seksyen #harga guna kad "Bincang Terus dengan Kami"
- Harga hanya wujud dalam Tab Akaun superadmin (rekod bayaran dalaman)

## Audit 4-Fasa PP→StartList→InputKeputusan→Final (2026-07-14)

User arah audit menyeluruh rantaian pendaftaran→keputusan rasmi guna Explore
subagent (4 fasa), semua fix disahkan dengan data Firestore sebenar (bukan
cuma UI) guna tenant `ppkikmn` sebagai sandbox test — bukan tenant produksi.

### Fasa 1 — PP Pendaftaran (fix, deployed)
- `validasiPendaftaran.js` Gate 4 jantina: check `=== 'campuran'` tapi data
  sebenar simpan `'C'` — acara campuran GAGAL terima sesiapa. Fix: terima
  `['C','Campuran','campuran']`
- `PengurusDashboard.jsx` label pasukan relay A-F: bila 6 pasukan penuh,
  `.find() || 'A'` diam-diam collide pasukan ke-7 dengan Pasukan A. Fix:
  tolak dengan mesej "Had X pasukan sudah penuh", tiada fallback silent
- Path B (tab "Daftar Acara") tak re-check umur/jantina semasa simpan
  (hanya harap filter checkbox awal yang mungkin stale). Fix: tambah Gate 3/4
  re-check dalam `handleDaftar` sebelum queue batch write

### Fasa 2 — StartList/Heat (fix, deployed)
- `pencatat/InputKeputusan.jsx` `initKeputusanDariPeserta`: peserta dengan
  `lorong: null` (overflow bila finalis > bilangan lorong) DIBUANG dari
  `kpMap` — hilang terus dari skrin pencatat, tiada baris, tiada amaran.
  Fix: kunci fallback `overflow_{noBib}`, baris tambahan label "TIADA LORONG"
  di `InputLorong` + `InputRelay`, `buildUpdatedPeserta` guna kunci sama

### Fasa 3+4 — Rollback "Jana Semula"/Reset (fix, deployed, 3 bug berturut)
**Masalah asal**: reset heat saringan clear `finalDijanaKe` senyap → admin
boleh "Jana Final" sekali lagi → heat Final RASMI ditimpa finalis baru
TANPA rollback pingat/mata/rekod lama → data anak yatim/double.

Fix (`StartList.jsx`) — 3 bug ditemui berturut semasa test, semua dibaiki:
1. **Gate role**: admin tenant biasa disekat reset (hanya superadmin) —
   user putuskan admin PATUT boleh reset (dia pemilik tenant sendiri).
   Ubah `userRole !== 'superadmin'` → `!['superadmin','admin'].includes(...)`
   di 2 tempat (`handlePadamSemuaHeat`, `handleResetHeatAcara`)
2. **Rollback tak cover heat "sendiri"**: `rollbackFinalHeatJikaRasmi` cuma
   rollback heat ANAK (Final dijana dari saringan) — acara Terus Final
   (tiada anak) di-reset terus TANPA rollback. Fix: helper baru
   `rollbackHeatRasmiUntukAcara(acara, heatDocs)` dipanggil untuk acara
   semasa DAN acara anak, di ketiga-tiga fungsi reset
   (`handlePadamSemuaHeat`, `handleResetHeatAcara`, `handleResetSemuaHeat`)
3. **`heatList` React state stale** (root cause sebenar): `heatList` diisi
   sekali bila `selectedAcara` dipilih, TIDAK auto-refresh bila keputusan
   rasmi dimasukkan oleh tab/peranti lain. Rollback dipanggil dengan
   snapshot LAMA (peserta kosong) → tiada apa untuk rollback. Fix:
   `handlePadamSemuaHeat` fetch heat TERKINI dari Firestore (`getDocs`)
   sebelum gate/rollback/padam, bukan guna state React yang mungkin lapuk
   (`handleResetHeatAcara`/`handleResetSemuaHeat` memang sudah fetch fresh)

**Bug bonus jumpa semasa test** (bukan dari fix di atas, kod sedia ada):
`GenerateModal` (StartList.jsx baris 539/561) guna `selectedAcara` yang
tak wujud dalam scope komponen (patut `acara` — prop komponen) → crash
"selectedAcara is not defined" bila preview heat untuk acara `isTerbuka`.
Fix: tukar ke `acara`.

**Fix tambahan**: `admin/InputKeputusan.jsx` (`ModalInputLorong`,
`ModalInputPadang`) tak rollback sebelum re-save keputusan rasmi sedia ada
(unlike laluan pencatat yang sudah betul) — risiko double-count bila admin
edit keputusan rasmi terus. Fix: tambah rollback sebelum `updateDoc`,
pattern sama macam pencatat (`['rasmi','diterima'].includes(heat.statusKeputusan)`)

**Disahkan dengan Firestore console** (bukan cuma UI):
- Reset heat: `acaraDetail_*`, `rekod_*` field dalam `mata_olahragawan`
  betul-betul padam selepas fix #3; `jumlahMata`/`pingat_emas` kembali 0
- Edit keputusan rasmi (pencatat): nilai lama ditarik balik SEBELUM nilai
  baru ditulis — `jumlahMata`/`pingat_emas` kekal 1 set (bukan double)
- Atlet Terbaik/Analisa Pingat, Medal Tally, Badge — semua rollback
  serentak (kira on-the-fly dari heat + `mata_olahragawan` fields)
- **Rekod tuntutan** (`rekod/{key}_tuntutan`) HANYA rollback jika belum
  diluluskan admin (`aktifSnap` belum exists) — rekod yang admin dah sahkan
  KEKAL walau keputusan sumber dipadam/edit (sengaja, elak auto-cabut
  keputusan manusia)

### Isu automation ditemui (bukan bug sistem)
- Firebase Auth (admin, email/password) dan Anonymous Auth (pencatat/PP)
  kongsi session dalam TAB/window sama — login pencatat/PP di tab yang
  baru sahaja ada sesi admin → "Missing or insufficient permissions".
  Punca: bukan bug rules, tapi auth state bercelaru. Fix: guna Incognito
  window berasingan untuk pencatat/PP semasa testing (sudah didokumen di
  seksyen "Auth isolation" — CLAUDE.md sedia ada, disahkan semula hari ni)
  **DIBAIKI 2026-08-31**: persistence per-tab — semua peranan boleh login
  serentak dalam browser sama, Incognito tidak lagi perlu untuk ujian

## Sesi Serentak — Banyak Slug / Banyak Peranan (fix 2026-08-31)

**Aduan user:** login serentak banyak slug (a/b/c/d/e), atau admin+pencatat+PP
tenant SAMA, berlaku clash. Target pengguna beginner — tak boleh suruh guna Incognito.

### Punca teras
Sistem ada DUA lapisan sesi dengan SKOP BERBEZA:
| Lapisan | Skop | Lokasi |
|---|---|---|
| Firebase Auth (token) | **localStorage** — SELURUH browser | default `getAuth()` |
| Sesi app (`gp_session`) | **sessionStorage** — per-tab | `AuthContext.jsx` |

Firebase default `browserLocalPersistence` = SATU identiti untuk seluruh browser.
Login kedua menimpa token login pertama. UI tab lama kekal nampak "sudah login"
(sebab `gp_session` per-tab masih ada) tetapi setiap tulis Firestore terus gagal
`permission-denied` — beginner nampak sistem rosak tanpa amaran.

4 senario clash: (1) admin+PP tenant sama — `ensureAnonAuth` signOut paksa buang
token admin; (2) pencatat+PP — UID anon kedua matikan yang pertama; (3) tenant A+B
serentak; (4) logout satu tab membunuh SEMUA tab.

### Fix
1. **`firebase/config.js`** — `setPersistence(auth, browserSessionPersistence)`.
   Token Firebase pindah ke sessionStorage = skop SAMA dengan `gp_session`.
   Setiap tab dapat identiti sendiri. **Ini fix teras.**
2. **`hooks/useSessionGuard.js`** (baru) — sahkan `auth.currentUser.uid` selari
   dengan `userData.anonUid`. Tak selari → pulih SENYAP; gagal → hantar ke login
   dengan mesej faham, bukan `permission-denied` mentah. Guna `onAuthStateChanged`
   supaya F5 tidak tersalah anggap sesi mati.
3. **`firebase/auth.js` → `pulihSesiAnon(sesi)`** (baru) — sign-in anon semula +
   tulis session doc + selaraskan `anonUid` dalam `gp_session` (WAJIB, kalau tidak
   logout cuba padam doc lama). PIN tidak disemak semula (sesi asal sudah sah);
   rules tetap kuatkuasa — userDocId/kodAkses/kodSekolah palsu tetap DITOLAK.
4. **`App.jsx`** — `<JagaSesi>` balut `RequirePencatat` + `RequirePengurus`.
   Hook dipanggil dalam komponen berasingan (peraturan hooks — guard ada
   `return` awal). Skrin "Menyemak sesi anda…" elak kelip ke login.

### Disahkan
- `test-sesi-multitab.cjs` — 20/20 (model browser: mod lama clash vs mod baru bersih)
- `test-pulih-sesi-rules.cjs` — 24/24 emulator (sesi serentak, isolasi tenant,
  pemulihan tidak boleh pintas rules)
- `test-multitenant-rules.cjs` 30/30 + `test-anon-race.cjs` 11/11 — tiada regresi
- **Browser sebenar**: 5 tab serentak, 5 UID berbeza, SEMUA `getIdToken(true)`
  berjaya; tab admin kekal `isAnonymous:false` walau 4 login anon selepasnya;
  logout tab 5 tidak jejas tab 1/3; `localStorage` kosong sepenuhnya

### Nota
- Satu UID anon BOLEH pegang sesi >1 tenant, tetapi hanya dengan kelayakan SAH
  untuk tenant itu (sama seperti login biasa) — tulis data silang-tenant tetap
  DITOLAK kedua-dua arah. Bukan kelemahan; disahkan dalam ujian rules.
- **JANGAN** tukar balik `browserLocalPersistence` — clash kembali serta-merta

## ID Murid Tanpa No KP — Kajian + F0 (2026-12-18)
Kajian penuh: `KAJIAN-ID-MURID.md` (deep/blind check, smoke, pilot, fasa F0–F5).
- Identiti murid: Zon A (atlet/pendaftaran/gate) guna `noKP`; mulai heat SEMUA guna `noBib`.
  Cadangan (BELUM dibina, tunggu keputusan user): `atletId = {kodSekolah}-{NNNN}` counter
  transaction, helper `idAtlet()`, `tahunLahir` + `tarikhLahir` anggaran `-07-01`. 4 digit KP DITOLAK.
- **F0 SIAP:** B2 `Olahragawan.jsx` `samaAtlet()` (padan noBib; dulu banding noKP undefined →
  butang Pilih tak berfungsi). B1 `PendaftaranSetup.jsx` ID bersempang + Edit tulis doc asal +
  toggle acara `merge`. B7 `StartListSetup.jsx` dipadam (kod mati tulis noKP ke heat).
- **F2 SIAP:** zon daftar guna `utils/atletIdUtils.js` — `idAtlet()`/`samaIdAtlet()` (padanan),
  `medanCariAtlet()` (query pendaftaran: noKP jika ada, else atletId), `medanIdAtlet()` (tulis; noKP
  HANYA bila wujud). `validasiPendaftaran` terima `atletId`. AtletModal murid tanpa KP = medan "ID Murid".
  Murid tanpa KP (medan `atletId` sahaja) kini lulus PP → heat → majlis (E2E browser). Import Excel masih KP.
- Pautan "Log masuk sebagai Pencatat" (Login.jsx) → `/{slug}` + `state.bukaPencatat` (SchoolLanding
  buka borang). Route `/login/pencatat` SENGAJA dibuang (737b126) — jangan hidupkan semula.
- **F3 SIAP:** `tetapan/pendaftaran.pakaiNoKP` (doc TIADA = tenant lama = wajib KP; tenant baharu
  `false` dari `createAdminAccount`; suis Admin → Tetapan → Pendaftaran Murid). Tanpa KP: Nama · Jantina ·
  Tahun Lahir, ID `{kodSekolah}-{NNNN}` dari `tetapanMurid.tempahIdMurid` (kaunter
  `pendaftaran_counter/atlet_{kod}`, transaction). `tarikhLahir` = `YYYY-07-01` + `tarikhLahirAnggaran`
  (kategori/gate umur TIDAK diubah). Import tanpa KP = `ImportMuridTanpaKPModal` berasingan (templat
  berisi id murid sedia ada). JANGAN tulis `noKP` untuk murid tanpa KP.
- **F1 SIAP (rules deployed 2026-12-19):** `atlet` + `pendaftaran` baca = `canReadTenant` (admin/
  superadmin/guru ATAU sesi PP/pencatat tenant sama). Catch-all `kejohanan/*` KECUALIKAN pendaftaran
  (rules OR — tanpa ini rule spesifik tiada kesan). Ujian `test-baca-murid-rules.cjs` 32/32. JANGAN
  baca atlet/pendaftaran dari halaman awam (SchoolLanding) — guna heat/medal_tally (noBib).
- **Belum:** B4/B5 BIB unik seluruh tenant + atomik, F5 pilot. Bug sedia ada: StartList pencatat
  "Tiada acara" selepas F5 dalam tab yang pernah melawat /login (bukan F1). `tenants/*/users` baca awam.
- Ujian browser tempatan: `VITE_USE_EMULATOR=1 npm run dev` + `firebase emulators:start
  --only firestore,auth` (Java: `/opt/homebrew/opt/openjdk/bin`). Tab baharu Chrome TIDAK
  berkongsi login (sesi per-tab) — guna emulator + akaun ujian.

## Jangan Buat
- Jangan bina `separuh_akhir` dalam dropdown manual
- Jangan bagi `grantMedal: true` pada bukan acara `akhir`
- Jangan tukar route startlist ke StartListSetup semula
- Jangan ubah logic multi-tenant — HANYA UI/UX boleh diubah
- Jangan guna `h.peringkat` dalam heat doc — field itu tidak wujud, guna `h.fasa`
- Jangan simpan `noKP` dalam heat docs, rekod, medal_tally, tuntutan (PDPA — public readable)
- Jangan deploy ke peringkat daerah/negeri sebelum Firestore rules diketatkan
- Jangan guna `noAcaraPapar()` untuk carian/padanan/kunci doc — paparan sahaja
- Jangan tukar `acara.peringkat` ke final tanpa menyelaras `heat.fasa` — `grantMedal`
  perlukan KEDUA-DUANYA; kalau tidak pingat tak masuk (lihat "heat.fasa WAJIB selaras")
- Jangan tukar Firebase Auth ke `browserLocalPersistence` — punca clash sesi
  banyak slug/peranan (lihat "Sesi Serentak"); kekalkan `browserSessionPersistence`
- Jangan wajibkan masa untuk keputusan — Kddk sahaja sah (guna `adaKeputusan`);
  jangan tambah wildcard (q) untuk atlet tanpa masa; jangan kembalikan Simpan Draf pencatat
- Jangan sort finalis guna `(keputusan ?? 999)` — guna `bandingFinalis`
- Jangan banding atlet ikut `noKP` sahaja dalam data mata_olahragawan/heat — tiada noKP (PDPA);
  guna `noBib` (lihat `samaAtlet` Olahragawan). Zon daftar: guna `samaIdAtlet`/`idAtlet`, JANGAN `a.noKP === b.noKP`
- Jangan tulis BIB baharu guna `bibSeterusnya` (max+1 skrin) — itu pratonton sahaja; tulis guna
  `tempahBib` + `semakBibBertindih` (bibTempah.js). Jangan longgarkan prefix BIB kepada "unik per kategori"
- **Jangan ubah kod tanpa izin user**
