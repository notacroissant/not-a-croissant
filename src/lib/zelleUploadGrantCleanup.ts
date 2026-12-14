import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";

/** Delete only EXPIRED grants, never receipt objects or customer payment data.
 * The one-day buffer protects in-progress uploads and concurrent retries. */
export async function expireZelleUploadGrants(now = Date.now()): Promise<number> {
  const cutoff = Timestamp.fromMillis(now - 24 * 60 * 60_000);
  const db = adminDb();
  const snap = await db.collection("zelleUploadGrants")
    .where("expiresAt", "<", cutoff).limit(200).get();
  if (snap.empty) return 0;
  const batch = db.batch();
  for (const doc of snap.docs) batch.delete(doc.ref);
  await batch.commit();
  return snap.size;
}
