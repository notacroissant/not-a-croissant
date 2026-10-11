import "server-only";
import { adminDb } from "./firebase/admin";

/** Expire private uploads from the retired registration flow. */
export async function expireLegacyUploads(now = Date.now()) {
  const db = adminDb();
  const rows = await db.collection("socioEvidence").where("expiresAt", "<=", now).limit(200).get();
  for (const row of rows.docs) await db.runTransaction(async tx => {
    const current = (await tx.get(row.ref)).data();
    if (!current || current.expiresAt > now) return;
    tx.delete(row.ref);
  });
  return rows.size;
}
