# Prompt: Buang No KP murid (KOAM / Merentas Desa Daerah)

> KOAM: guna draf khusus `PROMPT-KOAM-ID-MURID.md` (fakta KOAM: atlet/{noKP} doc ID, 608 rujukan).

Hasil pengalaman Goldpodium (2026-12-18 → 19: F0–F3, Fasa A/B login, luar talian, pilot live).
Guna SATU sesi untuk SATU sistem (KOAM dulu → `/clear` → Merentas Desa).

## Keputusan reka bentuk (dipersetujui user 2026-12-19)
- BIB kekal WAJIB; kategori/peringkat & aliran lain KEKAL — hanya No KP dibuang.
- ID murid = dijana sistem `{kodSekolah}-{NNNN}` (transaction kaunter) = kunci tetap.
- PP wajib isi: nama, jantina, **tarikh lahir penuh**, BIB. Kod sekolah dari sesi PP (admin tetapkan).
- BIB / tarikh lahir / kod sekolah = MEDAN, bukan sebahagian ID (boleh dibetulkan tanpa putus rujukan).

## Pengajaran utama
1. Kaji dulu: peta zon daftar (perlu ID) vs zon pertandingan/awam (BIB cukup).
2. Satu helper identiti — bug terbesar dari `a.noKP === b.noKP` tersorok.
3. ID dari transaction, bukan max+1 skrin (dua PP serentak).
4. Tenant/data lama jangan dipaksa — doc tetapan tiada = perangai lama.
5. PDPA = rules, bukan UI. Sahkan dengan REST tanpa login.
6. Semakan sebelum tulis = `getDocsFromServer` (internet lemah → cache kosong lulus senyap).
7. Rules dua fasa: A serasi → migrasi data → B kunci.
8. Pilot sebenar (emulator rules sebenar + tenant ujian live) tangkap bug yang unit test terlepas.
9. Migrasi tanpa kata laluan: user log masuk superadmin di tab Chrome, Claude jalan dari tab itu.

## Prompt (salin, tukar `[...]`)

```
Projek: [KOAM / Merentas Desa Daerah] di [path projek]. Baca CLAUDE.md + memori dulu.

SKOP: BUANG No KP murid SAHAJA. Semua lain KEKAL — BIB wajib, kategori/peringkat,
aliran heat/keputusan/pingat/rekod, laporan & PDF. Jangan ubah atau tambah ciri lain.

GANTIAN KP:
- ID murid dijana sistem: {kodSekolah}-{NNNN} via transaction kaunter per sekolah
  (bukan max+1 di skrin). ID = kunci tetap untuk padanan murid; tidak pernah berubah.
- Wajib diisi PP semasa daftar: nama, jantina, tarikh lahir penuh, BIB.
  Kod sekolah = dari sesi PP (ditetapkan admin), bukan ditaip.
- BIB wajib + unik SELURUH kejohanan — semak di pelayan sebelum simpan. BIB = medan,
  boleh dibetulkan tanpa putus rujukan ID (kemas kini BIB dalam heat jika sudah dijana).
- Kategori umur dikira dari tarikh lahir (bukan dari KP lagi).
- Amaran (bukan blok) jika nama + tarikh lahir + jantina sama sudah wujud.
- Data lama ber-KP KEKAL berfungsi: helper identiti tunggal (atletId jika ada, else noKP).
  Jangan banding a.noKP === b.noKP terus di mana-mana.
- KP tidak lagi dipapar, dicetak, dieksport atau disimpan dalam doc awam.
Rujukan corak (salin corak, BUKAN ciri lain): /Users/msrab/Desktop/goldpodium
— src/utils/atletIdUtils.js, tetapanMurid.js (tempahIdMurid), bibTempah.js
(semakBibBertindih), bacaPelayan.js, KAJIAN-ID-MURID.md, PROMPT-BUANG-KP.md.

LANGKAH:
1. KAJIAN (jangan ubah kod): senarai SEMUA guna noKP — borang, import/export Excel,
   templat, PDF, carian, padanan, kiraan umur/jantina, rules, skrip. Semak juga BIB
   memang unik seluruh kejohanan sekarang. Tunjuk ringkasan + rancangan + soalan
   (maks 3). Tunggu "ok" aku SEKALI — lepas itu buat semua tanpa tanya lagi.
2. BINA: helper identiti; ganti setiap guna KP; templat Excel baharu tanpa KP (fail
   lama ber-KP masih diterima); semakan sebelum tulis guna getDocsFromServer.
3. UJI (wajib sebelum deploy):
   - unit test + rules emulator (@firebase/rules-unit-testing)
   - pilot browser emulator dengan rules sebenar: murid lama (KP) + baharu (tanpa KP)
     bercampur → daftar → BIB → heat → keputusan → pingat/rekod → laporan/PDF → awam
   - 2 PP daftar serentak → ID tidak kembar; BIB tindih → ditolak
   - REST tanpa login: tiada KP boleh dibaca awam
   - lint banding sebelum/selepas tiada isu baharu; build lulus
4. DEPLOY: rules (jika berubah) dulu → hosting → pilot di [kejohanan ujian] di live
   (aku log masuk superadmin/admin di tab Chrome, kau guna sesi itu) → commit kecil
   ikut langkah → push → kemas kini CLAUDE.md + memori.
[PILIHAN] 5. MIGRASI PDPA data lama: buang noKP dari murid sedia ada, beri ID baharu
   ikut corak sama — dry run dulu, tunjuk jumlah, baru tulis.

LAPORAN AKHIR: apa siap, apa diuji, apa BELUM diuji (jujur), bug lain yang dijumpai.
GAYA: BM ringkas, kerja terus, tiada penjelasan panjang di tengah kerja.
Kata laluan/PIN sebenar aku taip sendiri. Siap semua → sleep laptop.
```

Nota: padam langkah 5 jika murid lama dibiarkan ber-KP. Sediakan kejohanan ujian dulu.
Merentas Desa: tambah "Ikut corak yang sudah siap di KOAM ([path KOAM])".
