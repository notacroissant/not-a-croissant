import 'server-only';
import { createHash } from 'node:crypto';
import { adminDb } from '@/lib/firebase/admin';

type Account = { uid: string; email: string };
export function referralKeys(account: Account) {
  return [`uid:${account.uid}`, `email:${account.email.trim().toLowerCase()}`].map(value => createHash('sha256').update(value).digest('hex'));
}

/** Read-only preflight, repeated inside the coupon reservation transaction. */
export async function checkReferral(referrerUid: string, account: Account | null, tx?: FirebaseFirestore.Transaction) {
  if (!account) return { reason: 'Para usar un referido, inicia sesión con una cuenta y verifica tu correo.', keys: [] };
  const db = adminDb();
  const ownerRef = db.doc(`users/${referrerUid}`);
  const owner = (tx ? await tx.get(ownerRef) : await ownerRef.get()).data();
  if (referrerUid === account.uid || String(owner?.email || '').trim().toLowerCase() === account.email.trim().toLowerCase()) {
    return { reason: 'No puedes usar tu propio código. Compártelo con un amigo.', keys: [] };
  }
  const keys = referralKeys(account);
  for (const key of keys) {
    const ref = db.doc(`referralRedemptions/${key}`);
    if ((tx ? await tx.get(ref) : await ref.get()).exists) return { reason: 'Ya has utilizado tu descuento de bienvenida.', keys: [] };
  }
  for (const [field, value] of [['userId', account.uid], ['customerEmail', account.email]]) {
    const query = db.collection('orders').where(field, '==', value).limit(1);
    if (!(tx ? await tx.get(query) : await query.get()).empty) return { reason: 'El descuento de bienvenida solo está disponible para tu primer pedido.', keys: [] };
  }
  return { reason: null, keys };
}

/** Keys originate only from the server reservation, never from customer input. */
export function releaseReferral(tx: FirebaseFirestore.Transaction, keys: unknown) {
  if (!Array.isArray(keys)) return;
  for (const key of keys) if (typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)) tx.delete(adminDb().doc(`referralRedemptions/${key}`));
}
