import { NextResponse } from 'next/server';
import { verifyAdmin } from '@/lib/firebase/admin';
import { prepareWhatsappDraft } from '@/lib/whatsappOrderDraftServer';
import { AssistantError } from '@/lib/businessAssistantServer';
export const runtime = 'nodejs';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get('authorization'));
  if (!actor) return NextResponse.json({ error: 'Sin permiso' }, { status: 403, headers });
  let input: { threadId: string; messageId: string; requestId: string };
  try { const text = await req.text(); if (text.length > 1000) throw new Error(); input = JSON.parse(text); if (!input || typeof input.threadId !== 'string' || typeof input.messageId !== 'string' || typeof input.requestId !== 'string') throw new Error(); }
  catch { return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400, headers }); }
  try { return NextResponse.json(await prepareWhatsappDraft(input, actor.uid), { headers }); }
  catch (e) { return NextResponse.json({ error: e instanceof AssistantError ? e.message : 'No se pudo preparar el borrador.' }, { status: e instanceof AssistantError ? e.status : 503, headers }); }
}
