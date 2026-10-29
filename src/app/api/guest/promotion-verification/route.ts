import { NextResponse } from 'next/server';
import { verifyBearer } from '@/lib/firebase/admin';
import { checkShopper } from '@/lib/botProtection';
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rateLimit';
import { guestHash } from '@/lib/guest';
import { adminDb } from '@/lib/firebase/admin';
import { sendGuestPromotionCode, verifyGuestPromotionCode, GuestVerificationError } from '@/lib/guestPromotionVerification';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store' };
export async function POST(req: Request) {
  const blocked = await checkShopper(); if (blocked) return blocked;
  const actor = await verifyBearer(req.headers.get('authorization'));
  if (!actor || actor.guest !== true) return NextResponse.json({ error: 'Sin permiso' }, { status: 403, headers });
  let b;
  try { const text = await req.text(); if (text.length > 1000) throw new Error(); b = JSON.parse(text); } catch { return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400, headers }); }
  if (!b || !['send', 'verify'].includes(b.action)) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400, headers });
  const ip = await rateLimit(`guest-promo:${b.action}:${clientIp(req)}`, b.action === 'send' ? 10 : 30, 3_600_000); if (!ip.ok) return tooManyRequests(ip.retryAfterSec);
  try {
    if (b.action === 'send') {
      const email = (await adminDb().doc(`users/${actor.uid}`).get()).data()?.guestContactEmail;
      if (typeof email !== 'string') throw new GuestVerificationError('Sesión inválida.', 403);
      const limit = await rateLimit(`guest-promo-email:${guestHash(email.trim().toLowerCase())}`, 5, 3_600_000); if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
      return NextResponse.json(await sendGuestPromotionCode(actor.uid, b.locale === 'en' ? 'en' : 'es'), { headers });
    }
    if (typeof b.challengeId !== 'string' || typeof b.code !== 'string') throw new GuestVerificationError('Código inválido.');
    return NextResponse.json(await verifyGuestPromotionCode(actor.uid, b.challengeId, b.code), { headers });
  } catch (e) { return NextResponse.json({ error: e instanceof GuestVerificationError ? e.message : 'No se pudo verificar el correo.' }, { status: e instanceof GuestVerificationError ? e.status : 503, headers }); }
}
