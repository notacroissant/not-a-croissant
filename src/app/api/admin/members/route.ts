import { NextResponse } from 'next/server';
import { adminDb, verifyAdmin } from '@/lib/firebase/admin';
import { parseMemberEmails, validMemberId } from '@/lib/members';
import { hashMember, membershipId, inviteMember, MemberError } from '@/lib/membersServer';
import { rateLimit, tooManyRequests } from '@/lib/rateLimit';
import { auditLog, actorFrom } from '@/lib/audit';
export const runtime = 'nodejs';
export const maxDuration = 60;
const error = (e: unknown) => NextResponse.json({ error: e instanceof MemberError ? e.message : 'No se pudo completar la operación. Inténtalo de nuevo.' }, { status: e instanceof MemberError ? e.status : 503 });

export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get('authorization'))) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  try {
    const db = adminDb(), url = new URL(req.url), groupId = url.searchParams.get('groupId');
    if (groupId && !validMemberId(groupId)) throw new MemberError('Grupo inválido.');
    const groups = await db.collection('memberGroups').orderBy('createdAt', 'desc').limit(200).get();
    let members: Record<string, unknown>[] = [], nextCursor: string | null = null;
    if (groupId) {
      let query = db.collection('memberships').where('groupId', '==', groupId).orderBy('__name__').limit(101);
      const cursor = url.searchParams.get('cursor');
      if (cursor) { if (!validMemberId(cursor)) throw new MemberError('Página inválida.'); query = query.startAfter(cursor); }
      const rows = await query.get(), page = rows.docs.slice(0, 100);
      if (rows.size > 100) nextCursor = page[99].id;
      members = await Promise.all(page.map(async doc => {
        const m = doc.data();
        const delivery = m.deliveryId ? (await db.doc(`emailDeliveries/${m.deliveryId}`).get()).data() : null;
        return { id: doc.id, groupId, email: m.email, partner: m.partner, team: m.team, status: m.status, expiresAt: m.expiresAt,
          memberCode: m.memberCode || null, invitedAt: m.invitedAt || null, inviteExpiresAt: m.inviteExpiresAt || null, acceptedAt: m.acceptedAt || null,
          deliveryStatus: delivery?.status || null, deliveryError: delivery?.error || null };
      }));
    }
    return NextResponse.json({ groups: groups.docs.map(d => ({ id: d.id, partner: d.data().partner, team: d.data().team })), members, nextCursor }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return error(e); }
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get('authorization'));
  if (!actor) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  try {
    const raw = await req.text();
    if (raw.length > 30_000) throw new MemberError('Divide la lista en grupos de hasta 100 correos.');
    let b; try { b = JSON.parse(raw); } catch { throw new MemberError('Datos inválidos.'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new MemberError('Datos inválidos.');
    const db = adminDb(), now = Date.now();
    if (b.action === 'group') {
      const partner = String(b.partner || '').trim(), team = String(b.team || '').trim();
      if (!partner || partner.length > 80 || team.length > 80) throw new MemberError('Indica un partner y un equipo de hasta 80 caracteres.');
      const id = hashMember(JSON.stringify([partner.toLowerCase(), team.toLowerCase()])), ref = db.doc(`memberGroups/${id}`);
      await db.runTransaction(async tx => { if (!(await tx.get(ref)).exists) tx.create(ref, { partner, team, createdAt: now }); });
      await auditLog({ action: 'member.manage', actor: actorFrom(actor), summary: `Preparó el grupo ${partner} / ${team || 'General'}`, meta: { groupId: id } });
      return NextResponse.json({ ok: true, groupId: id });
    }
    if (b.action === 'import') {
      if (!validMemberId(b.groupId) || typeof b.emails !== 'string') throw new MemberError('Selecciona el grupo e indica los correos.');
      const parsed = parseMemberEmails(b.emails);
      if (!parsed.emails.length || parsed.emails.length > 100 || parsed.invalid.length) throw new MemberError('Usa hasta 100 correos válidos, separados por comas o saltos de línea.');
      const expiresAt = b.expiresAt === null ? null : b.expiresAt;
      if (expiresAt !== null && (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > 8640000000000000)) throw new MemberError('La vigencia debe terminar en una fecha futura.');
      const added = await db.runTransaction(async tx => {
        const group = (await tx.get(db.doc(`memberGroups/${b.groupId}`))).data();
        if (!group) throw new MemberError('Grupo no encontrado.');
        const refs = parsed.emails.map(email => db.doc(`memberships/${membershipId(b.groupId, email)}`));
        const docs = await tx.getAll(...refs); let count = 0;
        docs.forEach((snap, i) => { if (snap.exists) return; count++;
          tx.create(refs[i], { groupId: b.groupId, partner: group.partner, team: group.team, email: parsed.emails[i], status: 'pending', expiresAt, acceptedUid: null, acceptedAt: null, createdAt: now, updatedAt: now });
        }); return count;
      });
      await auditLog({ action: 'member.manage', actor: actorFrom(actor), summary: `Añadió ${added} socios pendientes`, meta: { groupId: b.groupId, added } });
      return NextResponse.json({ ok: true, added, existing: parsed.emails.length - added });
    }
    if (!validMemberId(b.id)) throw new MemberError('Socio inválido.');
    if (b.action === 'send') {
      const rl = await rateLimit(`member-invite:${actor.uid}`, 150, 60 * 60 * 1000);
      if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
      const result = await inviteMember(b.id, b.locale === 'en' ? 'en' : 'es');
      await auditLog({ action: 'member.invite', actor: actorFrom(actor), summary: 'Procesó una invitación de socio', meta: { memberId: b.id, status: result.status } });
      return NextResponse.json({ ok: true, ...result });
    }
    if (b.action === 'suspend' || b.action === 'restore' || b.action === 'expiry') {
      if (b.action === 'expiry' && b.expiresAt !== null && (!Number.isSafeInteger(b.expiresAt) || b.expiresAt <= now || b.expiresAt > 8640000000000000)) throw new MemberError('Vigencia inválida.');
      const ref = db.doc(`memberships/${b.id}`);
      await db.runTransaction(async tx => {
        const m = (await tx.get(ref)).data(); if (!m) throw new MemberError('Socio no encontrado.', 404);
        tx.update(ref, b.action === 'expiry' ? { expiresAt: b.expiresAt, updatedAt: now } : {
          status: b.action === 'suspend' ? 'suspended' : 'pending', tokenHash: null, inviteExpiresAt: null, deliveryId: null, acceptedUid: null, acceptedAt: null, updatedAt: now });
      });
      await auditLog({ action: 'member.manage', actor: actorFrom(actor), summary: `Actualizó una membresía: ${b.action}`, meta: { memberId: b.id } });
      return NextResponse.json({ ok: true });
    }
    throw new MemberError('Acción inválida.');
  } catch (e) { return error(e); }
}
