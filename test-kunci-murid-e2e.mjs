// E2E emulator selarasKunciAcara / bukaSemuaKunci (rules dimatikan untuk seed; tulis guna klien).
// Jalan: firebase emulators:exec --only firestore "node --import ./register-loader.mjs test-kunci-murid-e2e.mjs"
import { connectFirestoreEmulator, doc, getDoc, setDoc } from 'firebase/firestore'
import { db } from './src/firebase/config.js'
connectFirestoreEmulator(db, '127.0.0.1', 8080)
const { selarasKunciAcara, bukaSemuaKunci } = await import('./src/utils/kunciMurid.js')

const S = 'skl_e2e', K = 'kej1'
const P = id => doc(db, 'tenants', S, 'kejohanan', K, 'pendaftaran', id)
const A = id => doc(db, 'tenants', S, 'atlet', id)
let lulus = 0, gagal = 0
const ok = (n, c) => { c ? lulus++ : gagal++; console.log(`${c ? '✅' : '❌'} ${n}`) }
const data = async r => (await getDoc(r)).data()

await setDoc(P('ALI'), { atletId: 'ALI', acaraIds: ['101', '102'] })
await setDoc(P('ABU'), { noKP: '010101010101', acaraIds: ['102'] })
await setDoc(P('AMIN'), { atletId: 'AMIN', acaraIds: ['103'] })
await setDoc(A('ALI'), { nama: 'ALI' })
await setDoc(A('010101010101'), { nama: 'ABU' })
await setDoc(A('AMIN'), { nama: 'AMIN' })

let r = await selarasKunciAcara(S, K, ['101'], true)
ok('jana 101 → ALI kunci [101]', JSON.stringify((await data(P('ALI'))).acaraKunci) === '["101"]')
ok('jana 101 → ABU tak terjejas', (await data(P('ABU'))).acaraKunci === undefined)
ok('jana 101 → atlet ALI dikunci', (await data(A('ALI'))).dikunci === true)
ok('jana 101 → 1 pendaftaran + 1 atlet ditulis', r.pendaftaran === 1 && r.atlet === 1)

await selarasKunciAcara(S, K, ['102', '103'], true)
ok('jana 102+103 → ALI [101,102]', JSON.stringify((await data(P('ALI'))).acaraKunci) === '["101","102"]')
ok('ABU (No KP) dikunci', (await data(A('010101010101'))).dikunci === true)
r = await selarasKunciAcara(S, K, ['102'], true)
ok('jana semula 102 → tiada tulis (idempoten)', r.pendaftaran === 0 && r.atlet === 0)

await selarasKunciAcara(S, K, ['101'], false)
ok('reset 101 → ALI [102]', JSON.stringify((await data(P('ALI'))).acaraKunci) === '["102"]')
ok('reset 101 → atlet ALI MASIH dikunci (102)', (await data(A('ALI'))).dikunci === true)
await selarasKunciAcara(S, K, ['102'], false)
ok('reset 102 → ALI [] + atlet dibuka', (await data(P('ALI'))).acaraKunci.length === 0 && (await data(A('ALI'))).dikunci === false)
ok('reset 102 → ABU dibuka', (await data(A('010101010101'))).dikunci === false)

r = await bukaSemuaKunci(S, K)
ok('bukaSemuaKunci → AMIN dibuka', (await data(P('AMIN'))).acaraKunci.length === 0 && (await data(A('AMIN'))).dikunci === false)
ok('atlet tiada doc tidak dicipta (hantu)', !(await getDoc(A('TIADA'))).exists())

console.log(`\n${gagal ? '❌' : '🎉'} ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal ? 1 : 0)
