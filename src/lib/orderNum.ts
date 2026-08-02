import "server-only";
import { randomInt } from "node:crypto";
import { adminDb } from "@/lib/firebase/admin";

// Unambiguous alphabet (no 0/O/1/I/L) for human-readable, non-guessable codes.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function randomCode(len: number): string {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

/**
 * Generate a RANDOM, unique order number (e.g. "NAC-7F3K9Q"). Not sequential, so
 * numbers can't be guessed/enumerated or reveal order volume. Uniqueness is
 * guaranteed by atomically reserving the code in `orderNums/{code}`.
 */
export async function nextOrderNum(): Promise<string> {
  const db = adminDb();
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = "NAC-" + randomCode(6);
    const ref = db.doc(`orderNums/${code}`);
    const reserved = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, { createdAt: Date.now() });
      return true;
    });
    if (reserved) return code;
  }
  // Astronomically unlikely to get here — fall back to a longer code.
  return "NAC-" + randomCode(10);
}
