# Prompt: KOAM — buang No KP, ID murid sistem + tarikh lahir + BIB (DRAF 2026-12-20)

Fakta KOAM (semakan pantas): satu daerah (bukan multi-tenant) · `atlet/{noKP}` doc ID = KP ·
~608 rujukan `noKP` dalam 23 fail (termasuk postRasmi, finalist, olahragawan, sijil) ·
rules PP sudah hadkan sekolah sendiri (`kodSaya`) · ada Cloud Functions.

Keputusan BELUM dimuktamadkan user: (1) data lama A/B, (2) BIB taip PP atau auto prefix,
(3) format ID `{kodSekolah}-{NNNN}`.

```
Projek: KOAM (/Users/msrab/Desktop/olahragaKemaman). Baca CLAUDE.md + memori dulu.

MATLAMAT: Buang No KP murid. Identiti murid = ID sistem + tarikh lahir + BIB.
Aliran lain KEKAL (kategori/peringkat, heat, keputusan, pingat, rekod, olahragawan,
sijil, laporan/PDF). Jangan tambah ciri lain.

REKA BENTUK:
- ID murid dijana sistem: {kodSekolah}-{NNNN} (cth TBA2001-0001).
  Kaunter per sekolah dalam transaction (pendaftaran_counter/atlet_{kodSekolah}),
  BUKAN max+1 di skrin. ID = kunci tetap, tidak pernah berubah, tidak boleh ditaip.
- PP isi: nama, jantina, TARIKH LAHIR PENUH, BIB. Kod sekolah dari sesi PP.
- Kategori umur dikira dari tarikh lahir (dulu dari KP).
- BIB wajib + unik SELURUH kejohanan — semak di pelayan (getDocsFromServer) sebelum simpan.
  BIB = medan, boleh dibetulkan admin tanpa putus rujukan ID.
- Amaran (bukan blok) jika nama + jantina + tarikh lahir sama sudah wujud.
- Heat / keputusan / pingat / olahragawan / rekod / sijil: padan murid guna
  atletId (dalaman) atau noBib — TIDAK lagi noKP. Satu helper identiti sahaja;
  jangan banding a.noKP === b.noKP di mana-mana.
- No KP TIDAK disimpan, dipapar, dicetak atau dieksport lagi.

PERKARA KHUSUS KOAM (kaji dulu, laporkan):
- atlet/{noKP}: doc ID = KP. Murid baharu = atlet/{atletId}. Rules + semua
  getDoc/setDoc atlet ikut ID baharu.
- Senarai SEMUA guna noKP (~608 rujukan, 23 fail): mana zon daftar (perlu ID),
  mana zon pertandingan (BIB cukup), mana yang tulis KP ke doc AWAM (heat, medal,
  rekod, olahragawan, sijil) — itu isu PDPA, keutamaan.
- Fungsi Cloud (functions/index.js) yang sentuh KP.
- Import/eksport Excel + templat: lajur KP dibuang; templat baharu: nama, jantina,
  tarikh lahir, BIB.

DATA LAMA: [PILIH SATU]
  (A) Migrasi semua murid sedia ada ke ID baharu + buang noKP (dry run dulu,
      tunjuk jumlah, baru tulis; heat/pingat/olahragawan dikemas kini sekali).
  (B) Murid lama kekal ber-KP (helper baca kedua-dua); hanya murid baharu guna ID.

RUJUKAN CORAK (salin corak, BUKAN ciri): /Users/msrab/Desktop/goldpodium —
src/utils/atletIdUtils.js (idAtlet/samaIdAtlet/medanIdAtlet),
tetapanMurid.js (tempahIdMurid), bibTempah.js (tempahBib/semakBibBertindih),
bacaPelayan.js, KAJIAN-ID-MURID.md.

LANGKAH:
1. KAJIAN (jangan ubah kod): peta penggunaan KP + rancangan + soalan (maks 3).
   Tunggu "ok" aku SEKALI — lepas itu buat semua tanpa tanya lagi.
2. BINA: helper identiti → kaunter ID → borang PP + admin → import/eksport →
   heat/pingat/olahragawan/rekod/sijil → rules.
3. UJI (wajib sebelum deploy):
   - unit + rules emulator
   - pilot browser emulator rules sebenar: daftar → BIB → heat → keputusan →
     pingat/rekod/olahragawan → sijil → laporan/PDF → halaman awam
   - 2 PP daftar serentak → ID tidak kembar; BIB tindih → ditolak
   - REST tanpa login: tiada KP boleh dibaca
   - build + lint tiada isu baharu
4. DEPLOY: rules → functions (jika berubah) → hosting → pilot di kejohanan ujian
   live (aku log masuk di tab Chrome, kau guna sesi itu) → commit kecil → push →
   kemas kini CLAUDE.md + memori.

LAPORAN AKHIR: apa siap, apa diuji, apa BELUM diuji (jujur), bug lain dijumpai.
GAYA: BM ringkas, kerja terus. Kata laluan/PIN aku taip sendiri.
```
