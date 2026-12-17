// Ujian P2 — pembinaAcaraUtils (node test-pembina-acara.mjs)
import { kumpulanKategori, kunciPasangan, labelKumpulan, binaDocAcara, templatUntuk, jenisDariNama } from './src/utils/pembinaAcaraUtils.js'
import { jantinaKategori, senaraiKategoriLayak } from './src/utils/kategoriUtils.js'

let lulus = 0, gagal = 0
const t = (n, c) => { c ? lulus++ : (gagal++, console.log('GAGAL:', n)) }

const rumah = [6, 5].flatMap(th => ['L', 'P'].map(j => ({ kod: `${j}${th + 6}`, label: `${j}-THN${th}`, nama: `x`, umurHad: th + 6, jenisSekolah: 'RUMAH SUKAN' })))
const mssd = [12, 15].flatMap(u => ['L', 'P'].map(j => ({ kod: `${j}${u}`, label: '', umurHad: u })))
const ppki = [{ kod: 'BDL12', umurHad: 12 }, { kod: 'BDP12', umurHad: 12 }]

t('kunci L12→12', kunciPasangan({ kod: 'L12' }) === '12' && kunciPasangan({ kod: 'P12' }) === '12')
t('kunci rumah label L-THN6 (kod L12) → 12', kunciPasangan(rumah[0]) === '12')
t('kunci PPKI BDL12/BDP12 → BD12', kunciPasangan(ppki[0]) === 'BD12' && kunciPasangan(ppki[1]) === 'BD12')
t('kunci L-THN6 kod', kunciPasangan({ kod: 'L-THN6' }) === 'THN6')
t('label 12 → B12, THN6 → Thn 6', labelKumpulan('12') === 'B12' && labelKumpulan('THN6') === 'Thn 6')

const gR = kumpulanKategori(rumah)
t('rumah 2 kumpulan, tertua dulu', gR.length === 2 && gR[0].umurHad === 12 && gR[0].L.kod === 'L12' && gR[0].P.kod === 'P12')
const gM = kumpulanKategori(mssd)
t('mssd 2 kumpulan pasangan', gM.length === 2 && gM.every(g => g.L && g.P))
t('templat SR untuk ≤12, SM untuk ≥13', templatUntuk(gR) === 'SR' && templatUntuk(kumpulanKategori(mssd.filter(k => k.umurHad === 15))) === 'SM')
t('jenis dari nama', jenisDariNama('4 x 100M') === 'relay' && jenisDariNama('Lontar Bola') === 'padang_balin' && jenisDariNama('80M') === 'lorong' && jenisDariNama('1500M') === 'mass_start')

const had = { atlet: 2, pasukan: 1, saiz: 4, simpanan: 2 }
const docs = binaDocAcara({
  kumpulan: gM, had, kejDefaultLorong: 6,
  baris: [
    { nama: '100M', corak: 'sf', tanda: ['12', '15'] },
    { nama: '4 x 100M', corak: 'tf', tanda: ['12'] },
    { nama: 'Lompat Jauh', corak: 'qf', tanda: ['15'] },
    { nama: '', corak: 'tf', tanda: ['12'] },
  ],
  sendiri: [{ nama: '4 x 100M Campuran', jantina: 'C', kumpulan: ['12', '15'], corak: 'tf', kuotaJantina: { L: 2, P: 2 } }],
})
const by = id => docs.find(d => d.id === id)?.data
// utama: 100M x4 (101-104), relay x2 (105-106), LJ x2 (107-108), campuran 109 → SF 110-111 → final 112-117
t('jumlah doc 17', docs.length === 17)
t('nombor bermula 101, unik', docs[0].id === '101' && new Set(docs.map(d => d.id)).size === docs.length)
t('jantina ikut kategori', by('101').jantina === 'L' && by('102').jantina === 'P' && by('101').kategoriKod === 'L15')
t('jantina tidak bercanggah kategori', docs.filter(d => d.data.kategoriKod !== 'TERBUKA').every(d => jantinaKategori({ kod: d.data.kategoriKod }) === d.data.jantina))
t('100M saringan_sf', by('101').peringkat === 'saringan_sf' && by('101').adaHeat === true)
t('relay terus final, kumpulan, had pasukan', by('105').peringkat === 'akhir' && by('105').isIndividu === false && by('105').hadAtletPerSekolah === 1 && by('105').simpananPasukan === 2)
t('individu had atlet', by('101').hadAtletPerSekolah === 2 && by('101').isIndividu === true && by('101').saizPasukan === undefined)
t('padang tiada lorong, cubaan 6', by('107').bilanganLorong === null && by('107').bilanganCubaan === 6 && by('107').lokasi === 'Padang A')
t('lorong ikut kej default', by('101').bilanganLorong === 6)
const camp = by('109')
t('campuran = Terbuka, kat L+P semua kumpulan', camp.isTerbuka && camp.kategoriKod === 'TERBUKA' && camp.jantina === 'C' && camp.kategoriTerbuka.join() === 'L12,P12,L15,P15')
t('campuran simpan kuotaJantina', camp.kuotaJantina.L === 2 && camp.kuotaJantina.P === 2)
const sf = docs.filter(d => d.data.peringkat === 'separuh_akhir')
t('LJ qf → 2 SF, parent = QF', sf.length === 2 && sf[0].data.parentAcaraId === '107' && sf[0].data.adaHeat)
const fin = docs.filter(d => d.data.parentAcaraId && d.data.peringkat === 'akhir')
t('6 final anak', fin.length === 6)
t('final 100M parent saringan', fin.some(f => f.data.parentAcaraId === '101'))
t('final LJ parent SF (bukan QF)', fin.some(f => f.data.parentAcaraId === sf[0].id) && !fin.some(f => f.data.parentAcaraId === '107'))
t('final adaHeat false', fin.every(f => f.data.adaHeat === false))
t('LT flag', binaDocAcara({ kumpulan: gM, had, baris: [{ nama: 'Lompat Tinggi', tanda: ['12'] }] })[0].data.isLompatTinggi === true)

// atlet P tidak tersingkir dari acara campuran Terbuka (semak cara PengurusDashboard)
const katLayakP = senaraiKategoriLayak('2015-05-05', 'P', 2027, mssd).map(k => k.kod)
t('atlet P layak campuran Terbuka', katLayakP.some(k => camp.kategoriTerbuka.includes(k)))

// sendiri satu kumpulan bukan campuran → acara biasa
const s1 = binaDocAcara({ kumpulan: gM, had, sendiri: [{ nama: 'Lari Karung', jantina: 'P', kumpulan: ['12'] }] })
t('sendiri satu kumpulan P = kategori P12 biasa', s1.length === 1 && s1[0].data.kategoriKod === 'P12' && !s1[0].data.isTerbuka)


// ── Matriks B: mod / jantina / had setiap baris ──
const gS = kumpulanKategori([12, 11, 10].flatMap(u => ['L', 'P'].map(j => ({ kod: `${j}${u}`, umurHad: u }))))
const mb = binaDocAcara({ kumpulan: gS, had, baris: [
  { nama: 'Lari Dalam Guni', mod: 'terbuka', jantina: 'LP', tanda: ['11', '12'], had: { atlet: 3 } },
  { nama: '100M', mod: 'ikut', jantina: 'L', tanda: ['12', '10'] },
  { nama: 'Lari Berpasangan', mod: 'terbuka', jantina: 'C', tanda: ['12', '11'], had: { atlet: 2 }, kuotaJantina: { L: 1, P: 1 } },
  { nama: 'Bawa Bola', mod: 'ikut', jantina: 'C', tanda: ['12', '11'] },
  { nama: '4 x 50M', mod: 'terbuka', jantina: 'P', tanda: ['12', '11'], had: { pasukan: 2, saiz: 6, simpanan: 1 } },
  { nama: 'Lompat Katak', mod: 'terbuka', jantina: 'L', tanda: ['12'] },
] })
const nm = mb.map(d => d.data)
t('terbuka LP = 2 acara (L & P), umur ikut susunan kumpulan', nm[0].isTerbuka && nm[0].jantina === 'L' && nm[0].kategoriTerbuka.join() === 'L12,L11'
  && nm[1].jantina === 'P' && nm[1].kategoriTerbuka.join() === 'P12,P11' && nm[0].kelas === 'Lelaki B12/B11')
t('had baris menimpa had global', nm[0].hadAtletPerSekolah === 3 && nm[2].hadAtletPerSekolah === 2)
t('ikut L sahaja = L12, L10', nm[2].kategoriKod === 'L12' && nm[3].kategoriKod === 'L10' && nm[2].jantina === 'L')
t('terbuka C = 1 acara campuran + kuota', nm[4].jantina === 'C' && nm[4].kategoriTerbuka.join() === 'L12,P12,L11,P11' && nm[4].kuotaJantina.L === 1)
t('ikut C = 1 acara campuran setiap umur', nm[5].jantina === 'C' && nm[5].kategoriTerbuka.join() === 'L12,P12' && nm[6].kategoriTerbuka.join() === 'L11,P11')
t('relay terbuka P had pasukan/saiz baris', nm[7].isTerbuka && nm[7].hadAtletPerSekolah === 2 && nm[7].saizPasukan === 6 && nm[7].simpananPasukan === 1)
t('terbuka 1 umur = acara biasa', nm[8].kategoriKod === 'L12' && !nm[8].isTerbuka)
t('jumlah matriks B = 9', mb.length === 9)
t('baris tanpa mod/jantina = perangai asal', binaDocAcara({ kumpulan: gS, had, baris: [{ nama: '60M', tanda: ['12'] }] }).length === 2)

// Individu / Kumpulan dipilih admin (sukaneka)
const sk = binaDocAcara({ kumpulan: gS, had, baris: [
  { nama: 'Sukaneka Bawa Bola', kumpulan: true, mod: 'terbuka', jantina: 'C', tanda: ['12', '11'], had: { pasukan: 1, saiz: 5, simpanan: 0 } },
  { nama: '4 x 50M Gaya Bebas', kumpulan: false, tanda: ['12'], jantina: 'L' },
  { nama: 'Sukaneka Guni', tanda: ['12'], jantina: 'L' },
] }).map(d => d.data)
t('sukaneka kumpulan = relay, pasukan, saiz 5', sk[0].jenisAcara === 'relay' && sk[0].isIndividu === false && sk[0].saizPasukan === 5 && sk[0].hadAtletPerSekolah === 1)
t('nama relay tapi dipilih individu', sk[1].jenisAcara === 'lorong' && sk[1].isIndividu === true && sk[1].hadAtletPerSekolah === 2)
t('tiada pilihan = teka dari nama', sk[2].jenisAcara === 'lorong' && sk[2].isIndividu === true)

console.log(`${lulus}/${lulus + gagal} lulus`)
process.exit(gagal ? 1 : 0)
