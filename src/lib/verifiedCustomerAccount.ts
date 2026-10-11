import "server-only";
import { adminAuth } from "./firebase/admin";

/** Read current Auth before applying personal referral eligibility. */
export async function verifiedCustomerAccount(uid: string) {
  if (uid.startsWith("guest_")) return null;
  const account = await adminAuth().getUser(uid);
  if (account.disabled || !account.emailVerified || !account.email || !account.providerData.length) return null;
  return { uid, email: account.email.trim().toLowerCase() };
}
