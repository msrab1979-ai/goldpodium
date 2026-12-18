# KAJIAN — Sistem ID Murid Tanpa No KP (PDPA)

Tarikh: 2026-12-18 · Status: **F0 + F1 + F2 + F3 SIAP (deployed)** · F4 (BIB), F5 (pilot) belum
Skop: dari PP daftar murid → acara → start list → keputusan → pingat → sijil → olahragawan → rekod → majlis tamat.

---

## 0. Ringkasan eksekutif

1. **Identiti murid sudah bertukar di tengah aliran.** Bahagian *daftar* (atlet,
   pendaftaran, gate) guna `noKP`. Mulai **heat**, semuanya guna `noBib`
   (heat, medal_tally, mata_olahragawan, sijil pencapaian, rekod). Maknanya
   **separuh belakang sistem (keputusan → majlis) hampir tidak tersentuh.**
   Zon perubahan sebenar = Zon A (daftar) + beberapa "jambatan" noKP→noBib.
2. **Risiko PDPA hari ini lebih besar dari yang disangka:** koleksi `atlet` dan
   `pendaftaran` `allow read: if true` — No KP + nama + tarikh lahir boleh dibaca
   tanpa log masuk. Ini boleh ditutup **berasingan dan segera**.
3. Kajian menjumpai **10 isu sedia ada** (bahagian 3) — sebahagian perlu dibaiki
   walaupun projek ID tidak diteruskan.
4. Cadangan: `atletId = {kodSekolah}-{nombor counter}`, medan baharu `atletId`,
   helper `idAtlet()` serasi belakang, `tahunLahir` sahaja. Tenant lama kekal No KP.

---

## 1. DEEP CHECK — peta aliran identiti murid

```
ZON A (guna noKP — PERLU DIUBAH)            ZON B (guna noBib — TIDAK DIUBAH)
──────────────────────────────────          ─────────────────────────────────
atlet/{noKP}                                heat.peserta[].noBib
  ↓                                         medal_tally contrib (noBib)
pendaftaran/{noKP}  (medan noKP)            mata_olahragawan/{noBib}_{kejId}
  ↓                                         sijil pencapaian (mata_olahragawan)
validasiPendaftaran gate 1/4/6/7, override  rekod tuntutan, CetakanHadiah
  ↓                                         SchoolLanding, CetakKeputusan
StartList  atletBibMap[noKP] → noBib ════▶  pencatat InputKeputusan
           (JAMBATAN)
```

### Inventori (25 fail, ~330 rujukan `noKP`)

| Fail | Rujukan | Zon | Jenis kesan |
|---|---|---|---|
| `pengurus/PengurusDashboard.jsx` | 129 | A | **Kritikal** — doc ID atlet & pendaftaran, borang, import Excel, auto jantina/tarikh dari KP, pilih acara, daftar inline, relay, PDF senarai (lajur No KP) |
| `utils/validasiPendaftaran.js` | 23 | A | **Kritikal** — `where('noKP','==')` gate 1/6/7/override; gate 4 baca `atlet/{noKP}` |
| `admin/PendaftaranSetup.jsx` | 17 | A | **Kritikal** — admin tambah atlet, doc ID = KP **tanpa sempang** |
| `admin/HealthCheck.jsx` | 26 | A/B | Sederhana — C4 "rekod tidak lengkap" WAJIBKAN noKP; alat "Buang by noKP"; borang rekod |
| `admin/StartList.jsx` | 9 | Jambatan | Sederhana — `atletBibMap` (doc ID → noBib); reset heat tulis `pendaftaran/{p.noKP}` |
| `admin/Olahragawan.jsx` | 15 | B | Sederhana — pilihan olahragawan banding `noKP` (lihat isu B2) |
| `admin/Rekod.jsx` | 19 | B | Rendah — borang rekod manual ada medan No KP; selebihnya noBib |
| `admin/SijilPengurus.jsx`, `pengurus/SijilPenyertaanPP.jsx`, `admin/MuatTurunSijil.jsx` | 19 | A | Rendah — guna `d.id` sebagai kunci React/nama sahaja |
| `admin/InputKeputusan.jsx`, `LaporanCetakan.jsx`, `MedalTallySetup.jsx` | 12 | B | Rendah — fallback `atletMap[p.noKP]` → sudah ada `atletId` fallback |
| `utils/postRasmiUtils.js` | 7 | B | **Tiada** — komen PDPA, `noKP: null` |
| `utils/kelasUtils.js` | 3 | A | Rendah — peta `noKP → kelas` |
| `utils/sijilPencapaianUtils.js` | 5 | B | Tiada — sumber mata_olahragawan |
| `AnalisisPendaftaran`, `AnalisaPingat`, `BukuKejohanan`, `CetakAcara`, `SijilPencapaianPP`, `ResetSistem`, `SchoolLanding` | 15 | B | Tiada/kunci React sahaja |
| `admin/StartListSetup.jsx` | 9 | — | **Kod mati** (tiada route) — tapi TULIS noKP ke heat (lihat B7) |
| `Home.jsx`, `Dashboard.jsx` | 6 | — | **Kod mati** (tidak diimport di App.jsx) |
| Skrip root `*.cjs/*.mjs` | 27 fail | — | Skrip operasi/baiki lama — tidak dijalan automatik |

### Logik umur — kesan buang tarikh lahir penuh

`layakUmurMSSM` / `gate3` / `semakKelasUmur` guna tarikh lahir penuh dengan
potongan **2 Januari** (`tarikhTerawal = (tahunKej − umurHad)-01-02`).

**Idea serasi (blind check):** simpan `tahunLahir` + jana `tarikhLahir = "{tahun}-07-01"`
(tengah tahun) + bendera `tarikhLahirAnggaran: true`. Tengah tahun SENTIASA jatuh
dalam julat yang betul → **kategoriUtils, gate 3, kelasUtils, kuota, Terbuka tidak
perlu diubah langsung.** Cuma mesej gate 3 ("Lahir 2014-07-01…") perlu papar
"Tahun lahir 2014". Kes tepi: murid lahir 1 Januari → diabaikan (sangat jarang,
pegawai boleh guna `kategoriOverride` sedia ada).

---

## 2. Semakan semula: 4 digit akhir KP (TOLAK)

Digit terakhir KP = jantina (ganjil L / genap P) → hanya **5,000 kombinasi** sejantina.
Kebarangkalian sekurang-kurangnya 2 murid sejantina berkongsi 4 digit (dikira):

| Murid sejantina dalam satu sekolah/rumah | Peluang clash |
|---|---|
| 50 | **22%** |
| 100 | **63%** |
| 200 | **98%** |
| 300 | ~100% |

*(Pembetulan: jadual dalam perbincangan awal guna 10,000 — terlalu optimis.)*
Masih perlu kutip KP → PDPA tidak selesai. **Ditolak.**

---

## 3. BLIND CHECK — isu sedia ada yang dijumpai

| # | Isu | Bukti | Tahap |
|---|---|---|---|
| **B1** ✅ | **Format ID tidak konsisten**: PP simpan `atlet/030405-11-1234` (bersempang), admin `PendaftaranSetup` simpan `atlet/030405111234` (tanpa). Murid sama boleh wujud **2 doc** → BIB berbeza, kuota dikira berasingan | `PengurusDashboard.jsx:336,371` vs `PendaftaranSetup.jsx:142,167` | **Tinggi** |
| **B2** ✅ | **Pilih Olahragawan**: `mata_olahragawan` tiada medan `noKP` (dibuang untuk PDPA). `Olahragawan.jsx` banding `pilihan.noKP === atlet.noKP` → `undefined === undefined` = **semua sepadan** → klik atlet lain mungkin *padam* pilihan, `live` boleh ambil atlet salah | `Olahragawan.jsx:1090,1278,1317…` vs `postRasmiUtils.js:185` | **Tinggi — DISAHKAN di browser (butang Pilih tidak berbuat apa-apa)** |
| **B3** | `atlet` + `pendaftaran` dibaca awam → No KP, nama, tarikh lahir terdedah | `firestore.rules:153-155, 206-208` | **Tinggi (PDPA)** |
| **B4** | `bibPrefix` unik hanya **dalam kategori sama** → tenant daerah: sekolah SR & SM boleh dapat prefix sama → BIB kembar | `SekolahSetup.jsx:527-534` | Sederhana |
| **B5** | `bibSeterusnya()` = "max + 1" dari senarai skrin, bukan transaction → 2 peranti serentak sekolah sama → BIB sama | `PengurusDashboard.jsx:298,698` | Sederhana |
| **B6** | HealthCheck C4 tandakan pendaftaran **tanpa noKP = "tidak lengkap"** → murid baharu (tanpa KP) akan jadi amaran palsu | `HealthCheck.jsx:1304-1309` | Sederhana (kalau projek diteruskan) |
| **B7** ✅ | `StartListSetup.jsx` (kod mati) tulis `noKP` ke **heat** (awam) — kalau route dihidupkan semula, PDPA bocor | `StartListSetup.jsx:262,543` | Rendah — cadang padam fail |
| **B8** | Dua fail rules berbeza: `firestore.rules` (deploy) vs `src/firebase/rules/firestore.rules` | `firebase.json:27` | Rendah — kekeliruan |
| **B9** | Sync nama/BIB ke pendaftaran baca **seluruh** koleksi pendaftaran setiap kali edit atlet | `PengurusDashboard.jsx:377-391` | Rendah — kos |
| **B10** | Edit atlet: `sensitiveChanged` (jantina/tarikh lahir) **padam semua pendaftaran** murid itu tanpa semak heat | `PengurusDashboard.jsx:344-351` | Sederhana — perlu semak gate |

---

## 4. Reka bentuk dicadangkan

### 4.1 ID
```
atletId = {kodSekolah}-{NNNN}
  Daerah/Negeri : TBB2024-0001
  Rumah Sukan   : BIRU-0001 · BENDAHARA-0001 · MAHARAJALELA-0001
```
- `kodSekolah` sudah **unik** (`SekolahSetup.jsx:517`) dan **dikunci** selepas ada atlet (`:547`).
- Counter: `tenants/{id}/atlet_counter/{kodSekolah}` dalam `runTransaction`. **Rules baharu perlu** (canWriteTenant).
- Nombor **tidak diguna semula** selepas murid dipadam.
- Pindah rumah → ID kekal; `kodSekolah` medan = sumber kebenaran.

### 4.2 Serasi belakang (TIADA migrasi)
- Medan baharu `atletId` dalam atlet + pendaftaran.
- Helper tunggal `idAtlet(x) = x.atletId || x.noKP || x.id` (corak sama `noAcaraPapar`).
- Data lama: atletId = noKP (doc ID) → semua laluan baca melalui helper.
- **JANGAN** simpan atletId dalam medan bernama `noKP` (shim) — label/eksport "No KP" akan papar nilai salah.

### 4.3 Mod tenant
- `tetapan/pendaftaran.pakaiNoKP` (peringkat **tenant**, sebab atlet di peringkat tenant).
- Tiada doc / `false` untuk tenant baharu → tanpa KP. Tenant lama (mssdppki dll) → `true` ditetapkan sekali.
- Borang tanpa KP: **Nama · Jantina (wajib pilih) · Tahun Lahir · Kelas (mod rumah)**.

### 4.4 Pengganti fungsi yang hilang bila tiada KP
| Dulu (KP) | Pengganti |
|---|---|
| Duplikasi dikesan automatik | Amaran lembut: nama + tahun + jantina sama dalam sekolah; HealthCheck semak silang sekolah |
| Import Excel kemas kini ikut KP | Templat eksport ada lajur `ID`; ada ID = kemas kini, kosong = baharu + amaran nama |
| Auto jantina & tarikh lahir | Pilih manual (dropdown + tahun) |
| Bukti umur | Akuan PP semasa Sahkan Peserta: "Umur mengikut rekod APDM sekolah" |
| Hash KP | **TIDAK** — ruang KP kecil, hash boleh dipecah |

---

## 5. PELAN UJIAN

### 5.1 Deep check — ujian automatik (emulator)
**Unit (skrip node):**
- `idAtlet()` — data lama / baharu / campur / kosong
- Counter — 20 transaksi serentak → 20 nombor unik, tiada lompong berganda
- Kategori — `tarikhLahir` anggaran `-07-01` × semua umurHad/umurMin × SR/SM/PPKI/rumah = sama dengan tarikh sebenar (kecuali 1 Jan)
- Parse import Excel — dengan/tanpa lajur ID, nama sama, baris kosong

**E2E rantaian penuh (emulator, `runPostRasmi` SEBENAR) — jalan 3 kali:**
tenant lama (KP) · tenant baharu (ID) · tenant **campur** (murid lama KP + murid baharu ID dalam acara sama)
1. Cipta sekolah/rumah → cipta murid (borang + import)
2. Daftar acara individu + relay + Terbuka + kategoriOverride → semua 8 gate
3. Jana heat → `atletBibMap` betul untuk kedua-dua jenis ID
4. Pencatat input → Simpan & Hantar → `runPostRasmi`
5. Medal tally · mata_olahragawan · rekod tuntutan
6. Jana Final → keputusan final → pingat
7. Sijil penyertaan + pencapaian (individu + relay)
8. Pilih Olahragawan (sahkan B2)
9. Edit keputusan rasmi → rollback → tiada double
10. Reset heat · padam atlet · padam acara berantai
11. **Imbasan PDPA**: baca SEMUA koleksi awam tanpa auth → assert tiada corak `\d{6}-?\d{2}-?\d{4}`

**Regresi wajib (sedia ada):** test-had-acara · test-pembina-acara · test-jadual ·
test-final-auto · test-bib · test-acara-simpan-e2e · test-kddk-sahaja-e2e ·
test-fasa-medal-e2e · test-grantmedal · test-multitenant-rules · test-pulih-sesi-rules ·
test-anon-race · test-r1-race · test-matriks-ubah

### 5.2 Blind check — senario "orang biasa buat silap"
| Senario | Jangkaan |
|---|---|
| 2 PP sekolah sama tambah murid serentak (2 peranti) | ID berbeza, BIB berbeza |
| Kembar nama sama, tahun sama | Amaran, BUKAN sekatan; dua-dua boleh didaftar |
| PP tukar tahun lahir selepas daftar acara | Gate umur semak semula; heat dijana → disekat (B10) |
| Murid pindah rumah Biru → Merah | ID kekal, medal masuk Merah |
| Padam murid, tambah semula nama sama | ID baharu (tiada guna semula); tiada pendaftaran yatim |
| Import Excel 2 kali fail sama | Tiada ganda (dengan lajur ID) / amaran (tanpa) |
| Admin tambah murid (PendaftaranSetup) + PP tambah sama | Satu format ID (B1 dibaiki) |
| Superadmin "Masuk sebagai PP" | Counter & ID betul |
| `pakaiBib === false` | ID & BIB dalaman tidak bertembung |
| Tenant lama togol `pakaiNoKP` → false di tengah kejohanan | Murid lama kekal; baharu guna ID — **atau dikunci bila ada pendaftaran** (perlu keputusan) |
| Buka Daftar selepas heat | GATE 8 kekal berfungsi |
| Kategori PPKI (BDL12) + Terbuka | Kelayakan sama seperti sekarang |

### 5.3 Smoke test — senarai semak 15 minit selepas deploy (tenant `demo` + satu tenant lama)
1. Landing awam buka, keputusan/medal tally papar
2. PP log masuk → tambah 1 murid tanpa KP → ID `XXX-0001` muncul
3. Pilih Acara murid itu → berjaya
4. Admin StartList → Jana Heat → nama + BIB betul
5. Pencatat → masukkan keputusan → Simpan & Hantar
6. Medal tally naik · Sijil penyertaan PP muat turun · Pilih Olahragawan
7. Tenant lama (mssdppki): buka Atlet PP, StartList, Medal Tally — **tiada perubahan**
8. Konsol browser: tiada ralat merah / `permission-denied`

### 5.4 Pilot test
| Peringkat | Tenant | Kriteria lulus |
|---|---|---|
| P0 | Tenant ujian baharu (bukan ppkikmn/mssdppki) — data dummy penuh 1 kejohanan | Semua 5.1 + 5.2 lulus |
| P1 | **Satu** sekolah sebenar, mod Rumah Sukan, kejohanan kecil | 0 ralat data, PP tidak keliru, medal & sijil tepat |
| P2 | Satu tenant daerah baharu (antara sekolah) | Tiada duplikasi murid merentas sekolah tidak dikesan |
| Umum | Lalai untuk semua tenant baharu | — |

**Pelan undur (rollback):** set `pakaiNoKP = true` → borang kembali minta KP.
Murid yang sudah dicipta dengan ID baharu **kekal sah** sebab semua kod baca melalui
`idAtlet()`. Tiada data perlu dipulihkan.

---

## 6. Fasa pelaksanaan (cadangan)

| Fasa | Isi | Bergantung | Risiko |
|---|---|---|---|
| **F0** | Baiki isu sedia ada: B1 (format ID), B2 (olahragawan), B7 (padam kod mati), B8 | — | Rendah |
| **F1** | Tutup baca awam `atlet` + `pendaftaran` (helper `canReadTenant` = admin ATAU sesi PP/pencatat). Halaman awam tidak baca koleksi ini (Home/Dashboard = kod mati) | — | Sederhana — uji emulator semua peranan |
| **F2** | Helper `idAtlet()` + medan `atletId` — tukar semua laluan baca (tiada perubahan tingkah laku) | F0 | Sederhana |
| **F3** | Counter + borang tanpa KP + `tahunLahir` + tetapan `pakaiNoKP` + import Excel + amaran nama sama + HealthCheck C4 | F2 | Tinggi |
| **F4** | B4/B5 (BIB unik seluruh tenant + atomik) | — | Sederhana |
| **F5** | Pilot P0 → P1 → P2 | F3 | — |

Setiap fasa: ujian → deploy → smoke test → baru fasa seterusnya.

---

## 7. Keputusan diperlukan dari user
1. Setuju format `{kodSekolah}-{NNNN}`?
2. Tenant lama: kekal KP selamanya, atau boleh tukar (dan bila — dikunci bila ada pendaftaran)?
3. Tahun lahir sahaja + `tarikhLahir` anggaran tengah tahun — OK abaikan kes 1 Januari?
4. Mulakan dengan **F0 + F1** (baiki isu + tutup kebocoran) sebelum F2–F3?

---

## 8. Log F0 (2026-12-18)
- **B2** `Olahragawan.jsx`: helper `samaAtlet(a,b)` — padan `noBib` dulu, `noKP` hanya bila
  kedua-dua ada (data lama). Pilihan baharu simpan `noBib` (noKP null). Diuji browser
  (localhost + emulator): pilih / tukar / batal / kekal selepas muat semula / tab Terbaik
  Kejohanan / P12; DB: noBib betul, tiada noKP; 0 ralat konsol.
- **B1** `PendaftaranSetup.jsx` (halaman TIDAK dipautkan dari menu — URL terus sahaja):
  doc ID ikut format PP bersempang; Edit tulis doc asal (dulu cipta doc pendua tanpa
  sempang); semakan duplikat banding tanpa sempang; toggle acara `setDoc` **merge**
  (dulu padam kodSekolah/namaAtlet/jantina/pasukanRelay dari doc PP). Diuji browser 4 kes.
- **B7** `StartListSetup.jsx` dipadam + import mati di App.jsx dibuang.
- Alat ujian: `VITE_USE_EMULATOR=1 npm run dev` → Firestore 8080 + Auth 9099 (firebase.json).
  Tiada kesan pada build produksi (disahkan: dist tiada rujukan 9099).
- Regresi lulus: grantmedal 26 · no-papar 31 · sesi-multitab 20 · bib 10 · had-acara 26 ·
  pembina-acara 40 · jadual 19 · final-auto 26 · matriks-ubah 22 · multitenant-rules 30 ·
  pulih-sesi-rules 24 · anon-race 11. `test-r1-race` perlu emulator rules terbuka (seperti
  didokumen) — postRasmiUtils tidak disentuh.

---

## 9. Ujian E2E browser — murid TANPA No KP (2026-12-18, emulator, tiada kod diubah)
Data: 2 sekolah, 12 murid L12 (6 ber-KP kawalan, 6 ID `SKA-0001` tanpa medan noKP),
100M saringan_sf (3 heat × 4 lorong) → Final #103, Lompat Jauh #102 terus final.

| Langkah | Ber-KP | Tanpa KP | Bukti |
|---|---|---|---|
| PP senarai atlet | ✅ | ⚠️ amaran React "unique key" (`key={a.noKP}`) | konsol TabAtlet |
| PP Pilih Acara (modal) | ✅ | 🔴 CRASH `doc()` undefined — `PengurusDashboard.jsx` `simpan` | konsol, butang tersangkut "Menyimpan…" |
| PP Daftar Acara (tab) | ✅ | 🔴 tanda 1 → SEMUA murid tanpa KP ikut ditanda; Daftar → ralat `indexOf` | skrin merah |
| PP paparan acara murid | ✅ | 🔴 AIMAN/AZRI papar acara ADAM (`find(p.noKP === a.noKP)`) | skrin |
| Admin StartList kira + Jana Heat | ✅ | ✅ 12 peserta, 3 heat, nama/BIB/sekolah betul | DB heat: tiada noKP |
| Pencatat keputusan 3 heat | ✅ | ✅ | — |
| Pilih finalis + Jana Final | ✅ | ✅ (overflow "TIADA LORONG" berfungsi) | — |
| Keputusan Final + Lompat Jauh | ✅ | ✅ | — |
| medal_tally + mata_olahragawan | ✅ | ✅ tepat 100% (SKA 1E1P2G, SKB 1E1P; ADAM 8, BUDI 5, BOB 4, ALI 4) | DB, tiada noKP |
| Rekod (RBK) | ✅ | ✅ lencana RBK BUDI ID | halaman awam |
| Olahragawan ranking + Pilih | ✅ | ✅ | skrin |
| Halaman awam keputusan + pingat | ✅ | ✅ | skrin |
| Sijil PP | — | belum diuji (tenant ujian tiada templat) — kod guna doc id / noBib | — |

**Kesimpulan:** ZON B (heat → majlis) LULUS penuh untuk murid tanpa KP. ZON A (PP daftar) GAGAL —
4 isu di `PengurusDashboard.jsx` (+ `validasiPendaftaran.js` where noKP) = skop sebenar F2.

**Penemuan lain (tiada kaitan KP):** `Login.jsx` pautan "Log masuk sebagai Pencatat" → `/login/pencatat`
tetapi route itu sudah dibuang (737b126) → kembali ke `/login`. Pencatat sebenar log masuk melalui
modal Login Staff di landing tenant.

---

## 10. Log F2 (2026-12-18) — zon daftar guna ID murid
- `src/utils/atletIdUtils.js`: `idAtlet` (atletId → noKP → doc id), `samaIdAtlet` (kosong ≠ kosong),
  `medanCariAtlet` (query pendaftaran: noKP jika ada, else atletId), `medanIdAtlet` (tulis atletId +
  noKP HANYA jika wujud). Data lama: idAtlet = noKP = doc ID → tingkah laku sama.
- `validasiPendaftaran.js`: param baharu `atletId`; gate 1/6/7/override query ikut `medanCariAtlet`,
  gate 4 baca `atlet/{idAtlet}`, kuota banding `idAtlet`.
- `PengurusDashboard.jsx`: semua padanan `p.noKP === a.noKP` → `samaIdAtlet`; senarai pilihan, peta
  pendaftaran, doc ID pendaftaran, kunci React → `idAtlet`; pendaftaran baharu tulis `medanIdAtlet`.
  AtletModal: murid tanpa KP → medan "ID Murid" (baca sahaja), tiada semakan KP, doc ID kekal.
  Padam murid guna doc id. Import Excel KEKAL ikut KP (F3).
- `StartList.jsx` atletBibMap + `kelasUtils.js` peta kelas → `idAtlet`.
- Pautan "Log masuk sebagai Pencatat" (Login.jsx) → `/{slug}` + `state.bukaPencatat` → SchoolLanding
  buka borang Pencatat terus. Tanpa slug → teks panduan.
- **Ujian E2E browser ulangan (emulator):** Pilih Acara murid tanpa KP ✅ (dulu crash) · tab Daftar
  Acara tanda 1 = 1 ✅ (dulu semua) · paparan acara murid betul ✅ · edit murid tanpa KP (tiada pendua,
  nama selaras) ✅ · padam murid tanpa KP (hanya miliknya) ✅ · tiada amaran React key ✅ · gate 7
  kesan konflik untuk kedua-dua jenis ✅ · murid ber-KP modal + tab ✅ · Jana Heat dari pendaftaran PP ✅
  · pautan pencatat ✅. DB: pendaftaran tanpa KP tiada medan noKP.
- Ujian: `test-atlet-id.mjs` 21/21 + regresi 285 + rules 65 lulus. Lint: tiada isu baharu.

---

## 11. Log F3 (2026-12-19) — borang & import tanpa No KP
Keputusan user (2026-12-18): format `{kodSekolah}-{NNNN}` ✓ · tenant lama kekal KP ✓ ·
tahun lahir sahaja (abaikan 1 Jan) ✓ · tenant baharu tanpa KP secara lalai ✓.
- `utils/tetapanMurid.js`: `bacaPakaiNoKP` (doc `tetapan/pendaftaran` TIADA = true), `simpanPakaiNoKP`,
  `tempahIdMurid(schoolId, kod, n)` — kaunter `pendaftaran_counter/atlet_{kod}` dalam transaction,
  langkau ID wujud. Rules sedia ada mencukupi (tiada perubahan rules).
- `atletIdUtils`: `formatIdMurid`, `tarikhDariTahun` (→ `YYYY-07-01`), `paparTarikhLahir`.
- `auth.createAdminAccount`: tenant baharu tulis `pakaiNoKP:false`.
- Admin Tetapan → "Pendaftaran Murid" suis auto-simpan.
- PP AtletModal: mod tanpa KP = Nama · Jantina (wajib pilih) · Tahun Lahir (senarai) · ID automatik.
  Doc atlet: `atletId`, `tahunLahir`, `tarikhLahirAnggaran:true`, TIADA noKP.
- `ImportMuridTanpaKPModal` (berasingan — import KP tidak disentuh): templat berisi murid sedia ada +
  id; id = kemas kini, kosong = baharu; pendua nama+jantina+tahun ditolak; jantina/tahun murid sedia
  ada TIDAK diubah via import (guna Edit — boleh padam pendaftaran).
- Paparan: tahun sahaja untuk murid tanpa KP, ID di bawah nama, PDF lajur "ID Murid", carian ID.
- HealthCheck C4 terima atletId. Panduan PP dikemas kini.
- **Ujian:** test-atlet-id 33/33 (termasuk 11,781 kes: kategori tahun-sahaja == tarikh sebenar,
  kecuali 1 Jan) · kaunter 8/8 (20 serentak unik, blok+tunggal, langkau wujud) · E2E browser: tambah
  tanpa KP (validasi jantina/tahun, SKA-0004 langkau 0001–0003), daftar acara, import 6 kes, edit tahun
  (amaran + padam pendaftaran), suis admin → borang KP kembali, tambah ber-KP tidak berubah ·
  regresi 285 + rules 65 lulus. Tidak diuji browser: cipta tenant baharu (SuperadminPanel).
- Nota dev: tulisan pertama selepas login dalam emulator kadang lambat ~10s (bukan bug live).

---

## 12. Log F1 (2026-12-19) — tutup baca awam data murid (rules)
- `canReadTenant(schoolId)` = `canReadSchool` (admin/superadmin/guru) ATAU `sessionExists` (PP/pencatat).
- `atlet` + `kejohanan/*/pendaftaran` read → `canReadTenant`. Tulis TIDAK berubah.
- **Penemuan kritikal:** catch-all `kejohanan/{kejId}/{subcol}/{docId}` + `{path=**}` (read: true) turut
  padan pendaftaran — rules OR → ubah rule spesifik sahaja TIDAK menutup apa-apa. Dikecualikan
  (`subcol != 'pendaftaran'`, `path[0] != 'pendaftaran'`). Kawalan negatif membuktikan: tanpa kecualian,
  6 ujian gagal (pendaftaran kekal terbuka).
- Ujian: `test-baca-murid-rules.cjs` 32/32 (awam/anon ditolak; PP, pencatat, admin, superadmin tenant
  sama boleh; silang tenant ditolak; heat/acara/kategori/medal_tally/tetapan/sekolah kekal awam) +
  multitenant 30 · pulih-sesi 24 · anon-race 11 tiada regresi. E2E browser (rules sebenar): awam,
  PP (senarai + Pilih Acara), admin (StartList jana heat), pencatat (dashboard, Input Keputusan, StartList).
- **Live disahkan** (API tanpa token, mssdppki): atlet 403 · pendaftaran 403 · heat/acara/medal_tally/
  kategori 200. Halaman awam live normal.
- **Bug sedia ada ditemui (BUKAN F1 — berlaku sama dengan rules lama, ujian A/B):** StartList pencatat
  papar "Tiada acara." selepas muat semula penuh dalam tab yang pernah melawat `/login` (laluan pautan
  "Log masuk sebagai Pencatat"). Navigasi sidebar / F5 berikutnya OK. Perlu siasat berasingan.
- **Penemuan lain (belum dibaiki):** `tenants/{id}/users` (kodAkses + pinHash pencatat) baca awam —
  diperlukan login pencatat sebelum sesi wujud; perlu Cloud Function untuk tutup. `mata_olahragawan`
  rule `canReadSchool` tidak berkesan (catch-all buka) — tiada KP (noBib), PP sijil pencapaian bergantung.

## 13. F5 Pilot — senarai semak (disediakan 2026-12-19, belum dijalankan)
Prasyarat siap: F0–F3, F1 rules, B4/B5 BIB (6da8fb3), indeks login pencatat fasa A (b0a9019).

**P0 — SK Sultan Ismail (tenant ujian user, wajib KP asal):**
1. Admin → Tetapan → Pendaftaran Murid → matikan suis No KP.
2. Daftar Sekolah: semak TIADA banner amber "Prefix BIB bertindih" (jika ada → edit prefix dulu).
3. PP: tambah 2 murid tanpa KP (borang) + import 3 murid (templat tanpa KP) → ID `{kod}-000N`, BIB unik.
4. PP: cuba BIB yang dipegang sekolah lain → mesti ditolak "Nombor Badan sudah digunakan".
5. Murid KP lama + murid ID baharu → Pilih Acara → admin Jana Heat → pencatat keputusan → Final → pingat.
6. Halaman awam: keputusan/medal tally betul; tiada No KP di mana-mana paparan awam.
7. Pencatat: F5 + tutup/buka tab → kekal log masuk (pemulihan sesi dibaiki b0a9019).

**P1 — 1 sekolah rumah sukan sebenar** (tenant baharu, mod rumah, terus tanpa KP): ulang 3–7 dengan
data sebenar; minta guru sahkan kelas/tahun lahir. **P2 — 1 daerah**: selepas P1 tanpa isu kritikal.
Kriteria lulus setiap peringkat: tiada BIB/ID bertindih, pingat tepat, tiada ralat merah konsol.
