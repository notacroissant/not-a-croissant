import "server-only";
import { adminAuth, adminDb } from "./firebase/admin";

/** Read current Auth before applying personal referral eligibility. */
export async function verifiedCustomerAccount(uid: string) {
  if (uid.startsWith("guest_")) {
    const [profile, proof, user] = await Promise.all([adminDb().doc(`users/${uid}`).get(), adminDb().doc(`guestPromotionIdentities/${uid}`).get(), adminAuth().getUser(uid)]);
    const p = profile.data(), v = proof.data();
    if (p?.guest !== true || p.role !== "customer" || user.disabled || user.email || user.providerData.length || !v || !Number.isFinite(v.expiresAt) || v.expiresAt <= Date.now() || typeof v.email !== "string" || v.email !== p.guestContactEmail) return null;
    return { uid, email: v.email };
  }
  const account = await adminAuth().getUser(uid);
  if (account.disabled || !account.emailVerified || !account.email || !account.providerData.length) return null;
  return { uid, email: account.email.trim().toLowerCase() };
}

