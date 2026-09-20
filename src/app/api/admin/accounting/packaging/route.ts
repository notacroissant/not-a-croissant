import { NextResponse } from 'next/server';
import { verifyAdmin } from '@/lib/firebase/admin';
import { PackagingError, packagingData, mutatePackaging } from '@/lib/packagingCostsServer';
import { rateLimit, tooManyRequests } from '@/lib/rateLimit';
export const runtime = 'nodejs';
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get('authorization'))) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  try { return NextResponse.json(await packagingData(), { headers: { 'Cache-Control': 'private, no-store' } }); }
  catch { return NextResponse.json({ error: 'No se pudo cargar el packaging.' }, { status: 503 }); }
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get('authorization')); if (!actor) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const limit = await rateLimit(`packaging-cost:${actor.uid}`, 120, 60000); if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
  try { return NextResponse.json(await mutatePackaging(body, actor)); }
  catch (e) { return NextResponse.json({ error: e instanceof PackagingError ? e.message : 'No se pudo guardar. Puedes volver a intentarlo.' }, { status: e instanceof PackagingError ? e.status : 503 }); }
}
