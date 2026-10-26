import 'server-only';
import { createHash } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { adminDb } from './firebase/admin';
import { validLedgerDate } from './accounting';
export class DraftCommitError extends Error { status = 409; }
export async function whatsappDraftAttempt(body: Record<string, unknown>, uid: string) {
  if (body.aiDraftId === undefined) return null;
  if (typeof body.aiDraftId !== 'string' || !/^[a-f0-9]{64}$/.test(body.aiDraftId)) throw new DraftCommitError('Borrador inválido.');
  const run = (await adminDb().doc(`businessAssistantRuns/${body.aiDraftId}`).get()).data();
  if (run?.kind !== 'whatsapp-order' || run.uid !== uid || run.status !== 'complete') throw new DraftCommitError('Borrador no disponible.');
  if (body.aiReviewed !== true || body.paid !== false || body.prepaid || !validLedgerDate(body.date) || !['pickup', 'delivery'].includes(String(body.fulfillment))) throw new DraftCommitError('Revisa el borrador, confirma fecha y modalidad. El pedido se crea pendiente de pago.');
  const source = createHash('sha256').update(`${run.threadId}:${run.messageId}`).digest('hex');
  return { sourceRef: adminDb().doc(`whatsappOrderSources/${source}`), threadRef: adminDb().doc(`whatsappThreads/${run.threadId}`), uid };
}
export async function prepareWhatsappCommit(tx: Transaction, attempt: NonNullable<Awaited<ReturnType<typeof whatsappDraftAttempt>>>, orderId: string, orderNum: string) {
  const [source, thread] = await tx.getAll(attempt.sourceRef, attempt.threadRef);
  if (source.exists) return { existing: source.data() as { orderId: string; orderNum: string }, apply: () => {} };
  const t = thread.data();
  if (!t || t.orderId || (t.assignedUid && t.assignedUid !== attempt.uid)) throw new DraftCommitError('La conversación cambió o la atiende otra persona. Revisa su pedido antes de crear otro.');
  return { existing: null, apply: () => {
    tx.create(attempt.sourceRef, { orderId, orderNum, uid: attempt.uid, createdAt: Date.now() });
    tx.update(attempt.threadRef, { orderId, orderNum });
  } };
}
