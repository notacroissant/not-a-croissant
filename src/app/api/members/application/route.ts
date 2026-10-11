import { membershipRetired } from "@/lib/membershipRetirement";
import { adminDb, verifyBearer } from '@/lib/firebase/admin';
import { MemberError, verifiedMemberAccount, couponMembership } from '@/lib/membersServer';
import { checkShopper } from '@/lib/botProtection';
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rateLimit';
import { readSocioBody, socioImage } from '@/lib/socioImageServer';
import { validSocioFields } from '@/lib/socioCard';
import { socioApplicationId, submitSocioApplication } from '@/lib/socioApplicationsServer';
export const runtime = 'nodejs';
export const maxDuration = 60;
const fail = (e: unknown) => Response.json({ error: e instanceof MemberError ? e.message : 'No se pudo guardar. Inténtalo de nuevo.' }, { status: e instanceof MemberError ? e.status : 503 });
async function account(req: Request) {
  const decoded = await verifyBearer(req.headers.get('authorization'));
  if (!decoded || decoded.guest || decoded.uid.startsWith('guest_')) throw new MemberError('Inicia sesión con tu cuenta.', 401);
  const a = await verifiedMemberAccount(decoded.uid);
  if (!a) throw new MemberError('Verifica el correo de tu cuenta antes de enviar el carnet.', 403);
  return a;
}
export async function GET(req: Request) {
  try {
    const a = await account(req), m = (await adminDb().doc(`socioApplications/${socioApplicationId(a.uid)}`).get()).data();
    if (!m) return Response.json({ application: null }, { headers: { 'Cache-Control': 'no-store' } });
    const active = m.status === 'approved' && !!await couponMembership(null, m.groupId, a);
    return Response.json({ application: { name: m.name, club: m.club, memberCode: m.memberCode,
      status: m.status === 'approved' && !active ? 'inactive' : m.status, reviewNote: m.reviewNote || null } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return fail(e); }
}
export async function POST(_req: Request) { return membershipRetired(); }
