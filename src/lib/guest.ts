import "server-only";
import { contactErrors } from "./checkoutContact";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { adminAuth, adminDb } from "./firebase/admin";
import { siteBaseUrl } from "./site";
import type { Order } from "./types";
export const guestHash = (token: string) => createHash("sha256").update(token).digest("hex");

export function guestContact(value: unknown) {
  const b = value as Record<string, unknown> | null;
  const name = typeof b?.name === "string" ? b.name.trim() : "";
  const email = typeof b?.email === "string" ? b.email.trim().toLowerCase() : "";
  const phone = typeof b?.phone === "string" ? b.phone.trim() : "";
  if (contactErrors(value).length) return null;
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
    if (old && old.userId === order.userId && old.email === profile.guestContactEmail && old.expiresAt > Date.now() + 86_400_000) return old.token as string;
    const token = randomBytes(32).toString("base64url"), expiresAt = Date.now() + 90 * 86_400_000;
    tx.set(ref, { token, userId: order.userId, email: profile.guestContactEmail, expiresAt });
    tx.create(db.doc(`guestAccess/${guestHash(token)}`), { userId: order.userId, orderId, email: profile.guestContactEmail, expiresAt });
    return token;
  });
  return `${siteBaseUrl()}/guest#${token}`;
}

export class GuestAccessError extends Error {
  constructor(message: string, public code = "INVALID_LINK") { super(message); }
}
export async function guestOrderFromLink(token: unknown) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new GuestAccessError("El enlace no es válido o ha caducado.");
  const db = adminDb(), hash = guestHash(token);
  const access = (await db.doc(`guestAccess/${hash}`).get()).data();
  if (!access || typeof access.expiresAt !== "number" || access.expiresAt <= Date.now() ||
      typeof access.orderId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(access.orderId) ||
      typeof access.email !== "string" || !access.email) throw new GuestAccessError("El enlace no es válido o ha caducado.");
  const ref = db.doc(`orders/${access.orderId}`);
  const data = (await ref.get()).data() as Order | undefined;
  if (!data || data.customerEmail?.trim().toLowerCase() !== access.email) throw new GuestAccessError("El pedido ya no está disponible con este enlace.");
  const order = { ...data, id: ref.id };
  return { order, ref, access, hash };
}

export async function openGuestOrderInAccount(
  linked: Awaited<ReturnType<typeof guestOrderFromLink>>,
  signedIn: { uid: string; email?: string; email_verified?: boolean; guest?: unknown } | null,
  verifiedLink: boolean,
) {
  const { order, ref, access } = linked;
  if (signedIn?.uid === order.userId) return { orderId: order.id };
  if (!signedIn || signedIn.guest === true) throw new GuestAccessError("Abre el pedido en el navegador de la compra o inicia sesión con su correo.", "ACCOUNT_REQUIRED");

  const db = adminDb();
  const callerProfile = (await db.doc(`users/${signedIn.uid}`).get()).data();
  if (callerProfile?.role === "admin" && callerProfile.guest !== true) {
    return { destination: `/app/admin?s=pedidos&q=${encodeURIComponent(order.orderNum || order.id)}` };
  }
  if (!verifiedLink || !signedIn.email_verified || signedIn.email?.trim().toLowerCase() !== access.email) {
    throw new GuestAccessError("Usa una cuenta con el mismo correo verificado del pedido.", "ACCOUNT_MISMATCH");
  }

  await db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data() as Order | undefined;
    if (!current || current.customerEmail?.trim().toLowerCase() !== access.email || access.expiresAt <= Date.now() ||
        current.userId !== access.userId && current.userId !== signedIn.uid) throw new GuestAccessError("Este pedido pertenece a otra cuenta.");
    if (current.userId !== signedIn.uid) tx.update(ref, { userId: signedIn.uid, guestClaimedAt: Date.now() });
  });
  return { orderId: order.id };
}
