// test-atlet-id.mjs — helper ID murid (src/utils/atletIdUtils.js), F2 KAJIAN-ID-MURID.md
// Jalan: node test-atlet-id.mjs
import { idAtlet, samaIdAtlet, medanCariAtlet, medanIdAtlet, formatIdMurid, tarikhDariTahun, paparTarikhLahir } from './src/utils/atletIdUtils.js'
import { layakUmurMSSM, senaraiKategoriLayak } from './src/utils/kategoriUtils.js'

let lulus = 0, gagal = 0
function sah(nama, dapat, jangka) {
  const ok = JSON.stringify(dapat) === JSON.stringify(jangka)
  ok ? lulus++ : gagal++
  console.log(`${ok ? '✅' : '❌'} ${nama}${ok ? '' : ` — dapat ${JSON.stringify(dapat)}, jangka ${JSON.stringify(jangka)}`}`)
}

const lamaAtlet = { id: '140101-11-0001', noKP: '140101-11-0001', nama: 'ALI' }
const lamaPend  = { id: '140101-11-0001', noKP: '140101-11-0001', acaraIds: ['101'] }
const baruAtlet = { id: 'SKA-0001', atletId: 'SKA-0001', nama: 'ADAM' }
const baruPend  = { id: 'SKA-0001', atletId: 'SKA-0001', acaraIds: ['101'] }
const baru2     = { id: 'SKA-0002', atletId: 'SKA-0002' }
const adminLama = { id: '140101110001', noKP: '140101110001' }   // PendaftaranSetup lama (tanpa sempang)

// idAtlet
sah('data lama → noKP', idAtlet(lamaAtlet), '140101-11-0001')
sah('murid baharu → atletId', idAtlet(baruAtlet), 'SKA-0001')
sah('atletId menang atas noKP', idAtlet({ atletId: 'X-1', noKP: '1', id: 'd' }), 'X-1')
sah('tiada medan → doc id', idAtlet({ id: 'docid' }), 'docid')
sah('admin lama tanpa sempang', idAtlet(adminLama), '140101110001')
sah('null → string kosong', idAtlet(null), '')
sah('undefined → string kosong', idAtlet(undefined), '')
sah('sentiasa string', typeof idAtlet({ id: 5 }), 'string')

// samaIdAtlet — teras bug "tanda 1 = tanda semua"
sah('atlet lama ↔ pendaftaran lama', samaIdAtlet(lamaAtlet, lamaPend), true)
sah('atlet baharu ↔ pendaftaran baharu', samaIdAtlet(baruAtlet, baruPend), true)
sah('dua murid tanpa KP BUKAN sama', samaIdAtlet(baruAtlet, baru2), false)
sah('murid tanpa KP ≠ murid ber-KP', samaIdAtlet(baruAtlet, lamaPend), false)
sah('dua objek kosong BUKAN sama', samaIdAtlet({}, {}), false)
sah('undefined ↔ undefined BUKAN sama', samaIdAtlet(undefined, undefined), false)
sah('pendaftaran lama + atletId (F2) ↔ atlet lama', samaIdAtlet(lamaAtlet, { ...lamaPend, atletId: '140101-11-0001' }), true)

// medanCariAtlet — query pendaftaran
sah('ber-KP → cari noKP', medanCariAtlet({ noKP: '140101-11-0001', atletId: '140101-11-0001' }), ['noKP', '140101-11-0001'])
sah('tanpa KP → cari atletId', medanCariAtlet({ atletId: 'SKA-0001' }), ['atletId', 'SKA-0001'])
sah('kunci validasi tanpa KP (noKP undefined)', medanCariAtlet({ noKP: undefined, atletId: 'SKA-0001' }), ['atletId', 'SKA-0001'])

// medanIdAtlet — tulis pendaftaran
sah('tulis ber-KP: atletId + noKP', medanIdAtlet(lamaAtlet), { atletId: '140101-11-0001', noKP: '140101-11-0001' })
sah('tulis tanpa KP: TIADA medan noKP', medanIdAtlet(baruAtlet), { atletId: 'SKA-0001' })
sah('tulis tanpa KP: kunci noKP langsung tiada', 'noKP' in medanIdAtlet(baruAtlet), false)

// ─── F3: murid tanpa KP ──────────────────────────────────────────────────────
sah('formatIdMurid TBB2024 7', formatIdMurid('TBB2024', 7), 'TBB2024-0007')
sah('formatIdMurid huruf kecil → besar', formatIdMurid(' biru ', 12), 'BIRU-0012')
sah('formatIdMurid > 9999 tidak rosak', formatIdMurid('SKA', 12345), 'SKA-12345')
sah('tarikhDariTahun 2014', tarikhDariTahun(2014), '2014-07-01')
sah('tarikhDariTahun string', tarikhDariTahun('2015'), '2015-07-01')
sah('tarikhDariTahun kosong', tarikhDariTahun(''), '')
sah('papar tarikh: murid KP', paparTarikhLahir({ tarikhLahir: '2014-03-05' }), '2014-03-05')
sah('papar tarikh: murid tanpa KP → tahun', paparTarikhLahir({ tarikhLahir: '2014-07-01', tarikhLahirAnggaran: true, tahunLahir: 2014 }), '2014')
sah('papar tarikh: tiada', paparTarikhLahir({}), '')

// Kategori: tahun sahaja (tarikh anggaran) == SETIAP tarikh sebenar dalam tahun itu (kecuali 1 Jan)
const tarikhUji = ['01-02', '01-15', '03-31', '06-30', '07-01', '09-09', '12-31']
let beza = 0, kesTepi = 0, jumlah = 0
for (const tKej of [2025, 2026, 2027]) {
  for (let tahun = tKej - 20; tahun <= tKej - 4; tahun++) {
    for (const umurHad of [7, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19]) {
      for (const umurMin of [null, umurHad - 2, umurHad - 1]) {
        const anggaran = layakUmurMSSM(tarikhDariTahun(tahun), umurHad, umurMin, tKej)
        for (const md of tarikhUji) {
          jumlah++
          if (layakUmurMSSM(`${tahun}-${md}`, umurHad, umurMin, tKej) !== anggaran) beza++
        }
        if (layakUmurMSSM(`${tahun}-01-01`, umurHad, umurMin, tKej) !== anggaran) kesTepi++
      }
    }
  }
}
sah(`kategori umur tahun-sahaja == tarikh sebenar (${jumlah} kes, 2 Jan–31 Dis)`, beza, 0)
console.log(`   ℹ kes tepi lahir 1 Januari berbeza: ${kesTepi} gabungan (dijangka — guna Tukar Kategori)`)

const kat = [{ kod: 'L12', umurHad: 12 }, { kod: 'P12', umurHad: 12 }, { kod: 'L10', umurHad: 10 }]
sah('senaraiKategoriLayak tahun 2014 L (2026) → L12', senaraiKategoriLayak(tarikhDariTahun(2014), 'L', 2026, kat).map(k => k.kod), ['L12'])
sah('senaraiKategoriLayak tahun 2016 P (2026) → P12', senaraiKategoriLayak(tarikhDariTahun(2016), 'P', 2026, kat).map(k => k.kod), ['P12'])

console.log(`\n${gagal === 0 ? '🎉 SEMUA LULUS' : '❌ ADA GAGAL'} — ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
