// test-atlet-id.mjs — helper ID murid (src/utils/atletIdUtils.js), F2 KAJIAN-ID-MURID.md
// Jalan: node test-atlet-id.mjs
import { idAtlet, samaIdAtlet, medanCariAtlet, medanIdAtlet } from './src/utils/atletIdUtils.js'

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

console.log(`\n${gagal === 0 ? '🎉 SEMUA LULUS' : '❌ ADA GAGAL'} — ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
