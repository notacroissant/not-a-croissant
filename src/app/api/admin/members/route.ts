import { membershipRetired } from "@/lib/membershipRetirement";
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
  if (!await verifyAdmin(req.headers.get('authorization'))) return Response.json({ error: 'Sin permiso' }, { status: 403 });
  return membershipRetired();
}
