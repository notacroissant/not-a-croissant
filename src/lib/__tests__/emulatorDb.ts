import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

/** Test-only database: no service-account key and no production fallback. */
export function emulatorDb(suite: string) {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Firestore emulator required");
  const name = `emulator-${suite}`;
  const app = getApps().find(a => a.name === name)
    ?? initializeApp({ projectId: `demo-nac-${suite}` }, name);
  return getFirestore(app);
}
