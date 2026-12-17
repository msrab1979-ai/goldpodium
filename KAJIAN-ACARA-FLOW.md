# Kajian Mendalam — Aliran Acara (KOAM → GP)
_Disediakan 2026-12-17 · kajian sahaja, TIADA kod diubah_

Skop: corak peringkat (Terus Final / Saringan→Final / QF→SF→Final), Tetapan Final,
jantina campuran, had acara individu/kumpulan, acara Terbuka, jadual yang sync.
Rujukan KOAM: `/Users/msrab/Desktop/olahragaKemaman/src/`.

---

## 0. Keputusan user (2026-12-17)
1. **Corak peringkat — ADMIN putuskan** (sistem tidak tentukan sendiri ikut bilangan peserta).
2. **Tetapan Final = pilihan B** — auto ikut standard; tetapan per-acara disorok bawah "mahir".
3. **Senarai acara asas boleh — DAN admin boleh tambah acara sendiri.**

---

## 1. Aliran keseluruhan & kebergantungan

```
Kategori → Acara (+corak) → Jadual → [Tetapan Final] → Pendaftaran PP
        → Jana Heat → Keputusan saringan → Jana Final → Keputusan Final → Pingat
```

| Langkah | Perlukan | Kenapa |
|---|---|---|
| Acara | Kategori | `acara.kategoriKod` mesti wujud |
| Jadual | Acara | tarikh/masa disimpan DALAM doc acara |
| Tetapan Final | Acara bersaringan | BH/BT disimpan ikut `aceraId`; standard ikut bilangan heat |
| Pendaftaran | Acara | `pendaftaran.acaraIds[]` |
| Jana Heat | Pendaftaran | GATE 8 tutup pendaftaran bila heat wujud |
| Jana Final | Heat saringan rasmi + Tetapan Final | `selectFinalists()` |

**Kunci:** Tetapan Final DIKUNCI bila 0 acara bersaringan (mockup `Kunci`).
Kalau semua acara Terus Final, papar "Tiada apa perlu diset ✓".

**Tetapan Final kini ada di 2 tempat** (`KategoriSetup` tab + `AcaraSetup` tab
`final`, komponen sama `TetapanFinal`). Cadangan: kekal di Acara & Jadual SAHAJA.

---

## 2. Corak peringkat

### KOAM (lebih mudah — salin)
`AcaraSetup.jsx` ~baris 465 — SATU dropdown **"Corak Acara"**, 3 pilihan:
| Pilihan | `peringkat` disimpan | Rantaian auto-cipta |
|---|---|---|
| Terus Final | `akhir` | — |
| Saringan → Akhir | `saringan_sf` | Final (`akhir`, `parentAcaraId`=saringan) |
| Saringan-QF → SF → Akhir | `saringan_qf` | SF (`separuh_akhir`, parent=QF) **dan** Final (`akhir`, parent=SF) |

- Pilih corak saringan → toggle "auto-cipta" HIDUP sendiri + nombor dicadang
  (`max(noAcara)+1`), admin boleh isi tarikh/masa Final.
- `separuh_akhir` / `final_p` hanya dipapar untuk acara LAMA (sambungan sedia ada).
- KOAM simpan jadual di 2 tempat (doc acara + `jadual_acara`) → perlu "Semak Padanan".
  **GP JANGAN tiru ini** — GP guna doc acara sahaja (lihat §6).

### GP sekarang
- Dropdown 4 pilihan (Saringan/QF, Saringan/SF, **Final (ada parent)**, Terus Final)
  + toggle "Tambah Final Serentak" (tidak auto hidup).
- "Final (ada parent)" manual = punca rantaian putus (HealthCheck flag "parent putus").

### Data yang MESTI kekal (jangan pecah)
- Saringan → Final: saringan `saringan_sf`; Final `akhir` + `parentAcaraId`.
- QF: `saringan_qf` → `separuh_akhir` (parent QF) → `akhir` (parent SF).
- `heat.fasa`: `heat` | `separuh_akhir` | `final` — WAJIB selaras dengan `peringkat`.
- `finalDijanaKe` ditulis pada induk bila Jana Final.
- `grantMedal` = peringkat final **dan** `heat.fasa` final.
- `separuhKeAkhirByAcara` dikunci ikut **SF aceraId** (bukan QF).

### Cadangan pembina baru
- Setiap baris acara ada pilihan corak (3 pilihan KOAM). **Default: Terus Final.**
- Pilih saringan → Final (dan SF) dicipta automatik dalam batch yang sama. Tiada
  pilihan "Final (ada parent)" untuk pemula.
- Kes peserta ≤ lorong pada acara saringan → amaran semasa Jana Heat + butang sedia
  ada HealthCheck "⚡ Terus Final".

---

## 3. Tetapan Final (BH/BT)

| Medan `kejohanan/{kejId}/tetapan/finalSetup` | Kunci | Kegunaan |
|---|---|---|
| `overrideByAcara` | aceraId saringan | Saringan → Final |
| `sukuKeSeparuhByAcara` | aceraId QF | QF → SF |
| `separuhKeAkhirByAcara` | aceraId **SF** | SF → Final |

- **FALLBACK sekarang (GP & KOAM) = 1 + 3** (`finalistUtils.js` ~baris 30) bila tiada
  tetapan. 2 heat → 5 finalis (3 lorong kosong), 3 heat → 6 (2 kosong).
- KOAM ada `standardKelayakan.js` (TIADA dalam GP):
  - SR: 8 masa terbaik dari semua heat.
  - SM: 1 heat 8+0 · 2 heat 3+2 · 3 heat 2+2 · 4 heat 1+4 · 5 heat 1+3 · 6 heat 1+2.
  - Disimpan `tetapan/standardKelayakan` (global KOAM → GP: per kejohanan).
  - KOAM ada butang "Auto-set Standard" + "Guna standard" + panel Ringkasan Semakan.

### Pelan B (keputusan user)
- Bawa `standardKelayakan.js` ke GP (per-tenant/per-kejohanan).
- `getFinalistSetup`: tiada override **dan** kejohanan baru → `standardUntuk(nHeat)`
  ganti FALLBACK 1+3. Tenant/kejohanan lama → FALLBACK 1+3 kekal (zero regresi).
  Penanda dicadang: `kej.finalAutoStandard = true` (ditulis bila kejohanan dicipta).
- UI: kad hijau "Finalis dipilih automatik" + "Perlu perhatian" + bahagian "mahir"
  (isi KOAM: ayat "Ambil [x] teratas + [y] masa terbaik = 8 ✓").
- **SOALAN TERBUKA:** QF→SF — KOAM guna standard yang sama (sasaran 8 = 1 heat SF).
  GP label sasaran gandaan 8 (16 = 2 heat SF). Perlu user putuskan sasaran QF→SF.

---

## 4. Jantina campuran (L + P dalam satu acara)

### Keadaan sekarang
- `acara.jantina = 'C'` / `'Campuran'`. GP Gate 4 terima `['C','Campuran','campuran']`.
- **KOAM ada bug:** AcaraSetup simpan `'Campuran'` tapi Gate 4 semak `'campuran'`
  (huruf kecil) → acara campuran KOAM tolak semua atlet. GP sudah dibaiki.
- **TIADA kuota L/P** di mana-mana (KOAM pun tiada). Satu sekolah boleh hantar 2L+0P.

### Perangkap penting (ditemui dalam kajian)
`PengurusDashboard.jsx` ~baris 921: atlet layak = `katLayak.includes(acara.kategoriKod)`.
Acara campuran dengan `kategoriKod:'L12'` → atlet perempuan dapat `katLayak=['P12']`
→ **tersingkir walaupun acara campuran**. Jadi acara campuran MESTI:
- `isTerbuka: true` + `kategoriTerbuka: ['L12','P12']`, ATAU
- kategori unisex (kod tanpa `[LP]\d`, `jantinaKategori()` pulang `null`).

### Reka bentuk dicadang
```js
acara.kuotaJantina = null              // BEBAS — mana-mana campuran L/P
acara.kuotaJantina = { L: 1, P: 1 }    // individu: per sekolah/rumah
acara.kuotaJantina = { L: 2, P: 2 }    // relay: per PASUKAN (cth 4x100 campuran)
```
- Gate baru (selepas Gate 4) dalam `validasiPendaftaran.js` + penapis
  `PengurusDashboard` (inline + tab Daftar Acara) + import Excel.
- Pembina acara: tanda "Campuran" → sistem auto set Terbuka + `kategoriTerbuka`
  `[L{u}, P{u}]` + pilihan "Bebas / Tetap [L] [P]".
- Start list / heat / keputusan TIDAK berubah (satu senarai bercampur).
- **SOALAN TERBUKA:** keputusan campuran = satu kedudukan gabungan? pingat ke sekolah
  seperti biasa? (andaian: ya).

---

## 5. Had acara — individu, kumpulan, sekolah/rumah

| Had | Disimpan | Dibaca oleh |
|---|---|---|
| Maks acara individu seorang atlet | `kategori.hadAcaraIndividu` (lalai 3) | Gate 1 — dari kategori **ATLET**, bukan acara |
| Maks acara kumpulan seorang atlet | `kategori.hadAcaraBeregu` (lalai 2) | Gate 1 |
| Maks atlet sekolah per acara | `acara.hadAtletPerSekolah` (lalai 2) | Gate 2 |
| Relay | GP: `acara.hadAtletPerSekolah` = bil. **pasukan** × `kategori.saizPasukan` | Gate 2, `hadRelayInfo` |

- Acara Terbuka DIKIRA dalam poket yang sama (Peraturan MSSD Kemaman 3.1).
- Individu/kumpulan ikut `acara.isIndividu`.

### Beza / bug kecil ditemui (GP)
1. **Fallback `isIndividu`**: GP Gate 1 kira `undefined` → individu, walaupun relay.
   KOAM guna `acaraIsKumpulan()` (relay tanpa tag = kumpulan). Acara relay lama
   tanpa medan → tersalah masuk poket individu. Cadang: guna corak KOAM.
2. **Relay dua tetapan bercanggah**: kategori ada `hadPasukanL/P` (diisi dalam modal
   kategori) TETAPI GP relay guna `acara.hadAtletPerSekolah` sebagai bil. pasukan —
   `hadPasukanL/P` tidak dibaca. KOAM baca dari kategori. Admin keliru.
3. **Pemain simpanan**: KOAM ada `kategori.simpananPasukan` (4 lari + 2 simpanan).
   GP tiada.
4. **Relay Terbuka**: GP Gate 2 ambil `saizPasukan` dari `katSnap.docs[0]` (kategori
   rawak). KOAM pilih had terbesar dalam `kategoriTerbuka`.
5. **Gate 7 konflik jadual GP baca koleksi `jadual`** — kosong untuk tenant GP, jadi
   konflik masa TIDAK pernah dikesan (bug sama keluarga StartList Tab Hari/CetakAcara).
   Patut baca `acara.tarikhAcara` + `acara.masa`.

### Cadangan UI pemula
Satu kotak di atas pembina acara (bukan dalam setiap kategori):
"Seorang murid maks **[3]** individu + **[2]** kumpulan ·
Setiap rumah/sekolah maks **[2]** atlet satu acara ·
Relay **[1]** pasukan × **[4]** (+**[0]** simpanan)".
Nilai ditulis ke semua kategori/acara serentak. Mod rumah: label "setiap rumah".

---

## 6. Acara Terbuka
- `isTerbuka: true`, `kategoriKod: 'TERBUKA'`, `kategoriTerbuka: []` (= semua
  kategori) atau senarai kod. GP & KOAM sama corak.
- GATE_TERBUKA: sekurang-kurangnya satu kategori layak atlet mesti dalam senarai.
- Kegunaan: acara campuran (§4), acara jemputan, 4x400 terbuka.
- Pembina baru: lajur "Terbuka" dalam matriks → pilih kategori yang boleh masuk.

---

## 7. Jadual yang SYNC
- **Satu sumber sahaja: doc acara** (`tarikhAcara`, `masa`, `lokasi`). StartList Tab
  Hari, CetakKeputusan, CetakAcara, SchoolLanding sudah baca dari sini.
  Slot rehat/solat/perasmian: `jadualKhas`. JANGAN wujudkan semula koleksi `jadual`.
- **Kekangan besar:** `noAcara` = doc ID. Tidak boleh tukar selepas ada pendaftaran
  atau heat (dirujuk 6 tempat). Maka:
  - Susun automatik (nombor 101, 102… + masa ikut selang) dibenarkan HANYA sebelum
    pendaftaran/heat wujud (gate sama seperti Sisip Acara).
  - Selepas itu: ubah masa/tarikh sahaja; susunan paparan guna `noAcaraPapar`.
- Final diletak selepas saringan (tarikh/masa sendiri — sudah wujud sebagai doc acara).

---

## 8. Pelan pembinaan berperingkat (cadangan — tunggu kelulusan)
| # | Kerja | Risiko | Tenant lama |
|---|---|---|---|
| P1 | Kunci tab Tetapan Final + buang dari Setup Kategori | Rendah (UI) | Tiada kesan |
| P2 | Pembina Acara matriks: templat SR/SM/rumah + "tambah acara sendiri", corak 3 pilihan (default Terus Final), rantaian auto, campuran → Terbuka auto, `isIndividu` auto | Sederhana | Hanya bila acara kosong |
| P3 | Jadual auto (hari, mula, selang) + slot khas sebaris; kunci renombor bila ada pendaftaran | Sederhana | Hanya sebelum pendaftaran |
| P4 | Tetapan Final B (`standardKelayakan` + `finalAutoStandard`) | Sederhana (logik finalis) | Kejohanan baru sahaja |
| P5 | Kuota jantina campuran (gate baru) | Sederhana (validasi) | Medan baru, null = bebas |
| P6 | Bug §5: fallback isIndividu, relay hadPasukan, relay Terbuka, Gate 7 jadual | Rendah–sederhana | Perlu ujian emulator |

### Soalan untuk user sebelum bina
1. Sasaran QF→SF: 8 (1 heat SF, ikut KOAM) atau 16 (2 heat SF)?
2. Acara campuran: satu kedudukan gabungan + pingat ke sekolah seperti biasa?
3. Had relay: ikut kategori (`hadPasukanL/P`, KOAM) atau ikut acara (GP sekarang)?
4. Tambah "pemain simpanan" relay?
5. Senarai acara asas SM (cadangan: 100M, 200M, 400M, 800M, 1500M, 4x100M, 4x400M,
   Lompat Jauh, Lompat Tinggi, Lompat Kijang, Lontar Peluru, Lempar Cakera, Rejam Lembing)?
