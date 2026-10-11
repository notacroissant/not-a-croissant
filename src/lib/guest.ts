import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { adminAuth, adminDb } from "./firebase/admin";
import { siteBaseUrl } from "./site";
export const guestHash = (token: string) => createHash("sha256").update(token).digest("hex");

export function guestContact(value: unknown) {
  const b = value as Record<string, unknown> | null;
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const email = typeof b?.email === "string" ? b.email.trim().toLowerCase() : "";
  const phone = typeof b?.phone === "string" ? b.phone.trim() : "";
  if (name.length < 2 || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.replace(/\D/g, "").length < 7 || phone.length > 40) return null;
  return { name, email, phone, locale: b?.locale === "en" ? "en" : "es" };
}

/** A dedicated customer session with no email credential and no ability to acquire a staff role. */
export async function startGuest(contact: NonNullable<ReturnType<typeof guestContact>>, authenticatedGuestUid?: string) {
  // Only a verified existing guest session may be resumed. Never look up a
  // session by email: knowing an address must not grant access to its orders.
  if (authenticatedGuestUid) {
    const profile = (await adminDb().doc(`users/${authenticatedGuestUid}`).get()).data();
    if (profile?.guest === true && profile.role === "customer" &&
      profile.guestContactEmail === contact.email && profile.name === contact.name && profile.phone === contact.phone) {
      const account = await adminAuth().getUser(authenticatedGuestUid);
      if (account.disabled || account.email || account.providerData.length) throw new Error("Guest session no longer available");
      return { customToken: await adminAuth().createCustomToken(authenticatedGuestUid, { guest: true }) };
    }
  }
  const uid = `guest_${randomUUID()}`;
  const customToken = await adminAuth().createCustomToken(uid, { guest: true });
  await adminDb().doc(`users/${uid}`).create({ uid, name: contact.name, email: "", guestContactEmail: contact.email, phone: contact.phone, locale: contact.locale, role: "customer", guest: true, address: null, defaultPickup: null, notifyBatches: false, createdAt: Date.now() });
  return { customToken };
}

/** The secret lives only in server-only collections and the intended recipient's email. */
export async function guestLinkForEmail(orderId: string, recipient: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return null;
  const db = adminDb(), order = (await db.doc(`orders/${orderId}`).get()).data();
  if (!order || order.customerEmail?.toLowerCase() !== recipient.toLowerCase()) return null;
  const profile = (await db.doc(`users/${order.userId}`).get()).data();
  if (!profile?.guest || profile.role !== "customer" || profile.guestContactEmail !== recipient.toLowerCase()) return null;
  const ref = db.doc(`guestOrderLinks/${orderId}`);
  const token = await db.runTransaction(async tx => {
    const old = (await tx.get(ref)).data();
    if (old && old.userId === order.userId && old.expiresAt > Date.now() + 86_400_000) return old.token as string;
    const token = randomBytes(32).toString("base64url"), expiresAt = Date.now() + 90 * 86_400_000;
    tx.set(ref, { token, userId: order.userId, expiresAt });
    tx.create(db.doc(`guestAccess/${guestHash(token)}`), { userId: order.userId, orderId, email: profile.guestContactEmail, expiresAt });
    return token;
  });
  return `${siteBaseUrl()}/guest#${token}`;
}

export class GuestAccessError extends Error {
  constructor(message: string, public code = "INVALID_LINK") { super(message); }
}
export async function redeemGuest(token: string, signedIn?: { uid: string; email?: string; email_verified?: boolean; guest?: unknown } | null) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new GuestAccessError("El enlace no es válido o ha caducado.");
  const db = adminDb(), access = (await db.doc(`guestAccess/${guestHash(token)}`).get()).data();
  if (!access || access.expiresAt < Date.now()) throw new GuestAccessError("El enlace no es válido o ha caducado.");
  const orderRef = db.doc(`orders/${access.orderId}`), order = (await orderRef.get()).data();
  if (!order) throw new GuestAccessError("El pedido ya no está disponible.");
  if (signedIn && signedIn.guest !== true) {
    // Opening a customer link is not a request to transfer it to staff. Use
    // the server-owned role (the same authority as verifyAdmin), not email.
    const callerProfile = (await db.doc(`users/${signedIn.uid}`).get()).data();
    if (callerProfile?.role === "admin" && callerProfile.guest !== true) {
      return { orderId: access.orderId, claimed: false, destination: `/app/admin?s=pedidos&q=${encodeURIComponent(order.orderNum || access.orderId)}` };
    }
    if (order.userId === signedIn.uid) return { orderId: access.orderId, claimed: false };
    if (!signedIn.email_verified || signedIn.email?.toLowerCase() !== access.email) throw new GuestAccessError("Hay otra cuenta abierta, o su correo aún no está verificado. Puedes abrir el pedido sin iniciar sesión; esto cerrará la sesión actual.", "ACCOUNT_MISMATCH");
    await db.runTransaction(async tx => {
      const current = (await tx.get(orderRef)).data();
      if (current?.userId !== access.userId && current?.userId !== signedIn.uid) throw new GuestAccessError("Este pedido pertenece a otra cuenta.");
      tx.update(orderRef, { userId: signedIn.uid, guestClaimedAt: Date.now() });
    });
    return { orderId: access.orderId, claimed: true };
  }
  if (order.userId !== access.userId) throw new GuestAccessError("Este pedido ya está vinculado a una cuenta. Inicia sesión con ella.");
  const profile = (await db.doc(`users/${access.userId}`).get()).data();
  const authUser = await adminAuth().getUser(access.userId);
  if (!profile?.guest || profile.role !== "customer" || authUser.disabled || authUser.email || authUser.providerData.length) throw new GuestAccessError("Esta sesión ya no está disponible. Inicia sesión con tu cuenta.");
  return { orderId: access.orderId, customToken: await adminAuth().createCustomToken(access.userId, { guest: true }), claimed: false };
}
