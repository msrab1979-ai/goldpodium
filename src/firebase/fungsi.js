// Panggil Cloud Function (functions/index.js). firebase/functions dimuat LAZY — hanya bila
// superadmin guna, tidak membengkakkan bundle halaman awam/PP/pencatat.
import { app } from './config'

const REGION = 'us-central1'   // sama dengan setGlobalOptions dalam functions/index.js

export async function panggilFungsi(nama, data = {}) {
  const { getFunctions, httpsCallable, connectFunctionsEmulator } = await import('firebase/functions')
  const fns = getFunctions(app, REGION)
  if (import.meta.env.VITE_USE_EMULATOR === '1' && !fns._emulatorSambung) {
    connectFunctionsEmulator(fns, '127.0.0.1', 5001)
    fns._emulatorSambung = true
  }
  const hasil = await httpsCallable(fns, nama, { timeout: 540000 })(data)
  return hasil.data
}
