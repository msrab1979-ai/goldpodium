// Ujian Ubah melalui Matriks (node --import ./register-loader.mjs test-matriks-ubah.mjs)
import { kumpulanKategori, binaDocAcara } from './src/utils/pembinaAcaraUtils.js'
import { bacaMatriks, rancangUbahMatriks, noSeterusnya } from './src/utils/matriksUbahUtils.js'

let lulus = 0, gagal = 0
const t = (n, c) => { c ? lulus++ : (gagal++, console.log('GAGAL:', n)) }

const kat = [12, 11, 10, 9].flatMap(u => ['L', 'P'].map(j => ({ kod: `${j}${u}`, umurHad: u })))
const kumpulan = kumpulanKategori(kat)
const had = { atlet: 2, pasukan: 1, saiz: 4, simpanan: 0 }
// Kejohanan dibina Pembina
const docs = binaDocAcara({ kumpulan, had, baris: [
  { nama: '100M', tanda: ['12', '11', '10'], corak: 'sf' },                    // 6 utama + 6 final
  { nama: 'Lari Dalam Guni', mod: 'terbuka', tanda: ['12', '11'] },            // 2
  { nama: '4 x 100M', tanda: ['12'], had: { pasukan: 1, saiz: 4, simpanan: 1 } }, // 2
  { nama: 'Lari Berpasangan', mod: 'terbuka', jantina: 'C', tanda: ['12', '11'], kuotaJantina: { L: 1, P: 1 } },
] })
const acara = docs.map(d => ({ id: d.id, ...d.data }))
t('noSeterusnya', noSeterusnya(acara) === 101 + acara.length)

const id100L12 = acara.find(a => a.namaAcara === '100M L12' && !a.parentAcaraId).id
let rows = bacaMatriks(acara, kumpulan, new Set([id100L12]))
const by = n => rows.find(r => r.nama === n)
t('4 baris dibaca', rows.length === 4 && rows.every(r => !r.kompleks))
t('100M ikut LP, tanda 12/11/10, corak sf', by('100M').mod === 'ikut' && by('100M').jantina === 'LP' && by('100M').tanda.sort().join() === '10,11,12' && by('100M').corak === 'sf')
t('100M slot ada rantaian final', by('100M').slots['12|L'].ids.length === 2)
t('100M B12 dikunci (pendaftaran L12)', by('100M').kunciUmur.join() === '12' && by('100M').kunciBaris)
t('Guni terbuka LP', by('Lari Dalam Guni').mod === 'terbuka' && by('Lari Dalam Guni').jantina === 'LP' && Object.keys(by('Lari Dalam Guni').slots).sort().join() === 'T|L,T|P')
t('4x100 kumpulan + simpanan', by('4 x 100M').kumpulan === true && by('4 x 100M').simpanan === 1)
t('Berpasangan terbuka C + kuota', by('Lari Berpasangan').jantina === 'C' && by('Lari Berpasangan').kuotaJantina.L === 1)

const sedia = r => ({ ...r, asal: { tanda: r.tanda.slice(), had: r.had, saiz: r.saiz, simpanan: r.simpanan, kuotaJantina: r.kuotaJantina } })
const mula = noSeterusnya(acara)
let kini = rows.map(sedia)
let p = rancangUbahMatriks({ rows: kini, kumpulan, had, noMula: mula })
t('tiada perubahan → kosong', !p.ralat && p.cipta.length === 0 && p.padam.length === 0 && p.kemas.length === 0)

// 100M: buang B10, tambah B9; Guni had 2→3 + umur tambah B10; 4x100 padam baris
kini = rows.map(sedia).map(r =>
  r.nama === '100M' ? { ...r, tanda: ['12', '11', '9'] }
  : r.nama === 'Lari Dalam Guni' ? { ...r, had: 3, tanda: ['12', '11', '10'] }
  : r.nama === '4 x 100M' ? { ...r, padam: true } : r)
p = rancangUbahMatriks({ rows: kini, kumpulan, had, noMula: mula })
const ciptaUtama = p.cipta.filter(d => !d.data.parentAcaraId)
t('tambah B9 → 2 utama baharu + final (sf)', ciptaUtama.length === 2 && ciptaUtama.map(d => d.data.kategoriKod).join() === 'L9,P9' && p.cipta.length === 4)
t('nombor baharu bermula selepas tertinggi', p.cipta[0].id === String(mula))
const l10 = acara.filter(a => a.kategoriKod === 'L10' || a.kategoriKod === 'P10')
t('buang B10 → padam utama + final (4)', l10.every(a => p.padam.includes(a.id)) && l10.length === 4)
const x4 = acara.filter(a => a.namaAcaraPendek === '4 x 100M')
t('padam baris 4x100 → 2 acara', x4.every(a => p.padam.includes(a.id)))
const guni = acara.filter(a => a.namaAcaraPendek === 'Lari Dalam Guni')
const kG = guni.map(a => p.kemas.find(k => k.id === a.id)?.data)
t('Guni kemas had + kategoriTerbuka + nama', kG.every(d => d && d.hadAtletPerSekolah === 3) && kG[0].kategoriTerbuka.join() === 'L12,L11,L10' && kG[0].namaAcara === 'Lari Dalam Guni Lelaki B12/B11/B10')
t('padam tidak dikemas', !p.kemas.some(k => p.padam.includes(k.id)))
t('tiada ralat', p.ralat === null)

// Berkunci: buang B12 100M → ralat, padam baris → ralat
p = rancangUbahMatriks({ rows: rows.map(sedia).map(r => r.nama === '100M' ? { ...r, tanda: ['11', '10'] } : r), kumpulan, had, noMula: mula })
t('buang umur berkunci → ralat', !!p.ralat)
p = rancangUbahMatriks({ rows: rows.map(sedia).map(r => r.nama === '100M' ? { ...r, padam: true } : r), kumpulan, had, noMula: mula })
t('padam baris berkunci → ralat', !!p.ralat)

// Baris baharu sukaneka kumpulan
p = rancangUbahMatriks({ rows: [...rows.map(sedia), { baru: true, nama: 'Sukaneka', mod: 'ikut', jantina: 'LP', kumpulan: true, corak: 'tf', tanda: ['12'], had: 2, saiz: 5, simpanan: 0, kuotaJantina: null }], kumpulan, had, noMula: mula })
t('baris baharu kumpulan → relay, pasukan 2, saiz 5', p.cipta.length === 2 && p.cipta.every(d => d.data.jenisAcara === 'relay' && d.data.hadAtletPerSekolah === 2 && d.data.saizPasukan === 5))

// Kuota berubah
p = rancangUbahMatriks({ rows: rows.map(sedia).map(r => r.nama === 'Lari Berpasangan' ? { ...r, kuotaJantina: { L: 2, P: 2 } } : r), kumpulan, had, noMula: mula })
t('kuota berubah → kemas', p.kemas.length === 1 && p.kemas[0].data.kuotaJantina.L === 2)

// Data pelik → kompleks (baca sahaja)
const pelik = [{ id: '900', namaAcaraPendek: 'Pelik', kategoriKod: 'ZZ9', jantina: 'L' }]
const rp = bacaMatriks(pelik, kumpulan)
t('kategori tak dikenali → kompleks', rp[0].kompleks && /ZZ9/.test(rp[0].sebab))
t('kompleks dilangkau dalam rancangan', rancangUbahMatriks({ rows: rp.map(r => ({ ...r, padam: true })), kumpulan, had }).padam.length === 0)

console.log(`${lulus}/${lulus + gagal} lulus`)
process.exit(gagal ? 1 : 0)
