import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from './firebase/admin';
import { dispatchEmail } from './emailDelivery';
import { escapeHtml, fromHeader, htmlToText, shell } from './email';
import { siteBaseUrl } from './site';
import { activeMembership, memberEmail, MEMBER_INVITE_TTL } from './members';

export const hashMember = (value: string) => createHash('sha256').update(value).digest('hex');
export const membershipId = (groupId: string, email: string) => hashMember(JSON.stringify([groupId, memberEmail(email)]));
export class MemberError extends Error { constructor(message: string, public status = 400) { super(message); } }

/** Check current Auth, not a client profile or an old ID token's email claim. */
export async function verifiedMemberAccount(uid: string) {
  if (uid.startsWith('guest_')) return null;
  const account = await adminAuth().getUser(uid);
  if (account.disabled || !account.emailVerified || !account.email || !account.providerData.length) return null;
  return { uid, email: memberEmail(account.email) };
}
export async function couponMembership(tx: Transaction | null, groupId: string, account: { uid: string; email: string } | null) {
  if (!account) return null;
  const id = membershipId(groupId, account.email), ref = adminDb().doc(`memberships/${id}`);
  const snap = tx ? await tx.get(ref) : await ref.get();
  const data = snap.data();
  if (!activeMembership(data, account.uid, account.email, Date.now())) return null;
  return { memberId: id, groupId, partner: String(data!.partner), team: String(data!.team) };
}

/** Persist the invitation AND its email atomically. Retries dispatch the same email. */
export async function inviteMember(id: string, locale: 'es' | 'en') {
  const db = adminDb(), ref = db.doc(`memberships/${id}`), now = Date.now();
  const deliveryId = await db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data();
    if (!data) throw new MemberError('Socio no encontrado.', 404);
    if (data.status !== 'pending') throw new MemberError('Solo puedes invitar a socios pendientes.');
    if (data.expiresAt !== null && data.expiresAt <= now) throw new MemberError('La membresía venció. Actualiza su vigencia primero.');
    if (data.deliveryId && data.inviteExpiresAt > now) return String(data.deliveryId);
    const token = randomBytes(32).toString('hex'), messageId = randomUUID();
    const link = `${siteBaseUrl()}/membership?id=${id}&token=${token}`;
    const group = escapeHtml(`${data.partner}${data.team ? ` · ${data.team}` : ''}`);
    const en = locale === 'en';
    const subject = en ? 'Activate your Not a Croissant membership' : 'Activa tu membresía en Not a Croissant';
    const body = `<h1>${en ? 'Your invitation is ready' : 'Tu invitación está lista'}</h1><p>${group}</p><p>${en ? 'Create an account or sign in with this email address, verify it, and activate your membership. Guest checkout does not include member benefits.' : 'Crea una cuenta o inicia sesión con este correo, verifica su dirección y activa tu membresía. La compra como invitado no incluye beneficios de socio.'}</p><p><a href="${link}">${en ? 'Activate membership' : 'Activar membresía'}</a></p><p>${en ? 'This personal invitation expires in 7 days. Forwarding it does not authorize another account.' : 'Esta invitación personal vence en 7 días. Reenviarla no autoriza otra cuenta.'}</p>`;
    const footer = en ? 'You received this invitation because you were included in a partner membership list. If this was a mistake, ignore this email.' : 'Recibiste esta invitación porque se incluyó tu correo en una lista de socios de un partner. Si es un error, ignora este correo.';
    const reply = process.env.RESEND_REPLY_TO?.trim();
    tx.create(db.doc(`emailDeliveries/${messageId}`), { orderId: null, to: data.email, subject,
      payload: { from: fromHeader(process.env.RESEND_FROM || ''), to: data.email, subject, html: shell(body, undefined, locale, footer), text: htmlToText(body), ...(reply ? { reply_to: reply } : {}) },
      status: 'queued', createdAt: now, updatedAt: now, attempts: 0, error: null });
    tx.update(ref, { tokenHash: hashMember(token), inviteExpiresAt: now + MEMBER_INVITE_TTL, invitedAt: now, deliveryId: messageId, updatedAt: now });
    return messageId;
  });
  await dispatchEmail(deliveryId);
  const delivery = (await db.doc(`emailDeliveries/${deliveryId}`).get()).data();
  return { status: delivery?.status || 'unknown', error: delivery?.error || null };
}

export async function acceptMember(id: string, token: string, account: { uid: string; email: string }) {
  const ref = adminDb().doc(`memberships/${id}`), now = Date.now();
  return adminDb().runTransaction(async tx => {
    const m = (await tx.get(ref)).data();
    if (!m || m.tokenHash !== hashMember(token)) throw new MemberError('La invitación no es válida.', 404);
    if (m.email !== account.email) throw new MemberError('Inicia sesión con el mismo correo que recibió la invitación.', 403);
    if (m.status === 'suspended' || (m.expiresAt !== null && m.expiresAt <= now)) throw new MemberError('Esta membresía está suspendida o vencida.', 403);
    if (m.status === 'active') {
      if (m.acceptedUid !== account.uid) throw new MemberError('Esta invitación ya está vinculada a otra cuenta.', 403);
    } else {
      if (m.inviteExpiresAt <= now) throw new MemberError('La invitación venció. Pide que te envíen una nueva.', 410);
      tx.update(ref, { status: 'active', acceptedUid: account.uid, acceptedAt: now, updatedAt: now });
    }
    return { partner: m.partner, team: m.team };
  });
}
