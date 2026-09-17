import { NextResponse } from 'next/server';
import { verifyAdmin } from '@/lib/firebase/admin';
import { validateAssistantRequest } from '@/lib/businessAssistant';
import { assistantMeta, savedAssistantResult, assistantThread, runAssistant, AssistantError } from '@/lib/businessAssistantServer';
export const runtime = 'nodejs';
export const maxDuration = 120;
const headers = { 'Cache-Control': 'private, no-store' };
function failure(e: unknown) { return NextResponse.json({ error: e instanceof AssistantError ? e.message : 'No se pudo cargar el asistente.' }, { status: e instanceof AssistantError ? e.status : 503, headers }); }
export async function GET(req: Request) {
  const actor = await verifyAdmin(req.headers.get('authorization'));
  if (!actor) return NextResponse.json({ error: 'Sin permiso' }, { status: 403, headers });
  const id = new URL(req.url).searchParams.get('id');
  if (id !== null && !/^[a-f0-9]{64}$/.test(id)) return NextResponse.json({ error: 'Consulta inválida' }, { status: 400, headers });
  try { return NextResponse.json(id ? new URL(req.url).searchParams.get('thread') === '1' ? await assistantThread(id, actor.uid) : await savedAssistantResult(id, actor.uid) : await assistantMeta(), { headers }); } catch (e) { return failure(e); }
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get('authorization'));
  if (!actor) return NextResponse.json({ error: 'Sin permiso' }, { status: 403, headers });
  let input;
  try { const text = await req.text(); if (text.length > 10000) throw new Error('Consulta demasiado larga.'); input = validateAssistantRequest(JSON.parse(text)); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Consulta inválida' }, { status: 400, headers }); }
  try { return NextResponse.json(await runAssistant(input, actor.uid), { headers }); } catch (e) { return failure(e); }
}
