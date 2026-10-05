import { adminDb, verifyAdmin } from '@/lib/firebase/admin';
import { MemberError, verifiedMemberAccount } from '@/lib/membersServer';
import { validMemberId } from '@/lib/members';
import { readSocioBody } from '@/lib/socioImageServer';
import { reviewSocioApplication } from '@/lib/socioApplicationsServer';
import { auditLog, actorFrom } from '@/lib/audit';
export const runtime = 'nodejs';
const fail = (e: unknown) => Response.json({ error: e instanceof MemberError ? e.message : 'No se pudo completar la revisión.' }, { status: e instanceof MemberError ? e.status : 503 });
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get('authorization'))) return Response.json({ error: 'Sin permiso' }, { status: 403 });
  try {
    const db = adminDb(), url = new URL(req.url), imageId = url.searchParams.get('image');
    if (imageId) {
      if (!validMemberId(imageId)) throw new MemberError('Solicitud inválida.');
      const m = (await db.doc(`socioEvidence/${imageId}`).get()).data();
      if (!m?.image || m.expiresAt <= Date.now()) throw new MemberError('Imagen no disponible.', 404);
      return Response.json({ image: `data:image/jpeg;base64,${Buffer.from(m.image).toString('base64')}` }, { headers: { 'Cache-Control': 'no-store' } });
    }
    let query = db.collection('socioApplications').where('status', '==', 'pending').orderBy('__name__').limit(51);
    const cursor = url.searchParams.get('cursor');
    if (cursor) { if (!validMemberId(cursor)) throw new MemberError('Página inválida.'); query = query.startAfter(cursor); }
    const rows = await query.get(), page = rows.docs.slice(0, 50);
    return Response.json({ applications: page.map(d => { const m = d.data(); return { id: d.id, name: m.name, club: m.club, memberCode: m.memberCode, email: m.email, revision: m.revision, createdAt: m.createdAt }; }), nextCursor: rows.size > 50 ? page[49].id : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return fail(e); }
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get('authorization'));
  if (!actor) return Response.json({ error: 'Sin permiso' }, { status: 403 });
  try {
    const b = await readSocioBody(req, 4000);
    if (b.action === 'approve' && validMemberId(b.id)) {
      const m = (await adminDb().doc(`socioApplications/${b.id}`).get()).data();
      const account = m ? await verifiedMemberAccount(m.uid) : null;
      if (!account || account.email !== m?.email) throw new MemberError('La cuenta cambió o su correo ya no está verificado. Pide que vuelva a enviar la solicitud.', 409);
    }
    await reviewSocioApplication(b, actor.uid);
    await auditLog({ action: 'member.manage', actor: actorFrom(actor), summary: `Revisó carnet SOCIO: ${b.action}`, meta: { applicationId: String(b.id) } });
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}
