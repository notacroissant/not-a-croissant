import "server-only";
import { adminDb } from "./firebase/admin";
import { closeManualLinks } from "./manualLinkPolicy";
import type { Order } from "./types";

/** Call before transaction writes, apply alongside the terminal order update. */
export async function prepareManualLinkClosure(tx: FirebaseFirestore.Transaction, order: Order, now: number) {
  if (order.source !== "manual" || order.userId !== "manual") return () => {};
  const ref = adminDb().doc(`manualOrderLinks/${order.id}`);
  const patch = closeManualLinks((await tx.get(ref)).data(), now);
  return () => { if (patch) tx.set(ref, patch); };
}
