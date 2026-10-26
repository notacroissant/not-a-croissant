import 'server-only';
import { createHash } from 'node:crypto';
import { adminDb } from './firebase/admin';
import { getPublicCatalog } from './publicCatalogServer';
import { ledgerToday } from './accounting';
import { AssistantError, assistantConfigured, modelJson } from './businessAssistantServer';
import { normalizeWhatsappDraft, whatsappDraftInstructions, whatsappDraftSchema, type WhatsappOrderDraft } from './whatsappOrderDraft';
export async function prepareWhatsappDraft(input: { threadId: string; messageId: string; requestId: string }, uid: string): Promise<WhatsappOrderDraft> {
  const { threadId, messageId, requestId } = input;
  if (!/^[a-f0-9]{64}$/.test(threadId) || !/^(SM|MM)[a-f0-9]{32}$/i.test(messageId) || !/^[a-f0-9-]{36}$/i.test(requestId)) throw new AssistantError('Solicitud inválida.', 400);
  if (!assistantConfigured()) throw new AssistantError('La conexión de IA no está disponible en este entorno.');
  const db = adminDb(), id = createHash('sha256').update(`whatsapp:${uid}:${requestId}`).digest('hex');
  const ref = db.doc(`businessAssistantRuns/${id}`), threadRef = db.doc(`whatsappThreads/${threadId}`);
  const [threadSnap, messageSnap, old] = await Promise.all([threadRef.get(), threadRef.collection('messages').doc(messageId).get(), ref.get()]);
  const thread = threadSnap.data(), message = messageSnap.data(), previous = old.data();
  if (previous) {
    if (previous.uid !== uid || previous.threadId !== threadId || previous.messageId !== messageId) throw new AssistantError('Solicitud ya utilizada.', 409);
    if (previous.status === 'complete') return previous.result;
    throw new AssistantError(previous.status === 'failed' ? 'No se pudo generar el borrador. Inicia una nueva consulta.' : 'La consulta sigue en curso. Reintenta en unos segundos.', 409);
  }
  if (!thread || message?.direction !== 'in' || typeof message.body !== 'string' || !message.body.trim() || message.body.length > 4096 || !Number.isFinite(message.createdAt)) throw new AssistantError('Selecciona un mensaje de texto entrante.', 400);
  if (thread.orderId) throw new AssistantError('Esta conversación ya tiene un pedido vinculado. Revisa ese pedido primero.', 409);
  const publicCatalog = await getPublicCatalog();
  if (!publicCatalog) throw new AssistantError('No se pudo consultar el catálogo actual.');
  const catalog = publicCatalog.products;
  const now = Date.now();
  await db.runTransaction(async tx => {
    const day = db.doc(`rateLimits/assistant-day-${ledgerToday()}`), minute = db.doc(`rateLimits/assistant-minute-${uid}`);
    const [oldRun, d, m] = await tx.getAll(ref, day, minute);
    if (oldRun.exists) throw new AssistantError('Consulta en curso. Reintenta en unos segundos.', 409);
    const recent = now - (m.data()?.start || 0) < 60000;
    if ((d.data()?.count || 0) >= 100 || (recent && (m.data()?.count || 0) >= 5)) throw new AssistantError('Se alcanzó el límite de consultas de IA.', 429);
    tx.set(day, { count: (d.data()?.count || 0) + 1, expiresAt: new Date(now + 3 * 86400000) });
    tx.set(minute, { start: recent ? m.data()!.start : now, count: recent ? (m.data()?.count || 0) + 1 : 1, expiresAt: new Date(now + 86400000) });
    tx.create(ref, { kind: 'whatsapp-order', uid, threadId, messageId, status: 'pending', createdAt: now });
  });
  try {
    const raw = await modelJson(ref, process.env.OPENAI_MODEL?.trim() || 'gpt-4.1-mini', whatsappDraftInstructions, {
      message: message.body, messageDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(message.createdAt)),
      catalog: catalog.filter(p => p.active !== false).map(p => ({ id: p.id, name: p.nameEs, nameEn: p.nameEn })),
    }, whatsappDraftSchema, 'answer', 2400);
    const result = { id, original: message.body, customerName: typeof thread.name === 'string' ? thread.name : '', customerPhone: typeof thread.phone === 'string' ? thread.phone : '', ...normalizeWhatsappDraft(raw, catalog, message.body) };
    await ref.update({ status: 'complete', result }); return result;
  } catch (e) {
    await ref.update({ status: 'failed' });
    if (e instanceof AssistantError) throw e;
    throw new AssistantError('No se pudo preparar un borrador fiable. Revisa el mensaje manualmente.');
  }
}
