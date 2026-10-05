import { NextResponse } from 'next/server';
import { verifyBearer } from '@/lib/firebase/admin';
import { validMemberId } from '@/lib/members';
import { acceptMember, verifiedMemberAccount, MemberError } from '@/lib/membersServer';
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rateLimit';
export const runtime = 'nodejs';
export async function POST(req: Request) {
  const rl = await rateLimit(`member-accept:${clientIp(req)}`, 20, 10 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
  const decoded = await verifyBearer(req.headers.get('authorization'));
  if (!decoded || decoded.guest === true) return NextResponse.json({ error: 'Crea una cuenta o inicia sesión para activar la membresía.' }, { status: 401 });
  try {
    const b = await req.json();
    if (!validMemberId(b?.id) || !validMemberId(b?.token)) return NextResponse.json({ error: 'Invitación inválida.' }, { status: 400 });
    const account = await verifiedMemberAccount(decoded.uid);
    if (!account) return NextResponse.json({ error: 'Verifica el correo de tu cuenta antes de activar la membresía.' }, { status: 403 });
    return NextResponse.json({ ok: true, ...await acceptMember(b.id, b.token, account) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return NextResponse.json({ error: e instanceof MemberError ? e.message : 'No se pudo activar la membresía. Inténtalo de nuevo.' }, { status: e instanceof MemberError ? e.status : 503 }); }
}
