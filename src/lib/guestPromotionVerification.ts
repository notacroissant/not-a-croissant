import 'server-only';
import { randomInt, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { adminAuth, adminDb } from './firebase/admin';
import { sendEmail } from './email';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export class GuestVerificationError extends Error { constructor(message: string, public status = 400) { super(message); } }
async function guestEmail(uid: string) {
  const [profile, user] = await Promise.all([adminDb().doc(`users/${uid}`).get(), adminAuth().getUser(uid)]);
  const p = profile.data();
  if (!uid.startsWith('guest_') || p?.guest !== true || p.role !== 'customer' || user.disabled || user.email || user.providerData.length || typeof p.guestContactEmail !== 'string') throw new GuestVerificationError('Sesión de invitado inválida.', 403);
  return p.guestContactEmail.trim().toLowerCase();
}
export async function sendGuestPromotionCode(uid: string, locale: 'en' | 'es') {
  const email = await guestEmail(uid), db = adminDb(), ref = db.doc(`guestPromotionChallenges/${uid}`);
  const challengeId = randomBytes(32).toString('hex'), code = String(randomInt(0, 1_000_000)).padStart(6, '0'), now = Date.now();
  await db.runTransaction(async tx => {
    const old = (await tx.get(ref)).data();
    if (old && now - old.createdAt < 60_000) throw new GuestVerificationError('Espera un minuto antes de pedir otro código.', 429);
    tx.set(ref, { challengeId, email, digest: hash(`${challengeId}:${code}`), attempts: 0, createdAt: now, expiresAt: now + 600_000, consumed: false });
  });
  const en = locale === 'en';
  const sent = await sendEmail({ to: email, locale, subject: en ? 'Your NOT verification code' : 'Tu código de verificación de NOT', body: `<p>${en ? 'Use this code to apply your promotion without creating an account:' : 'Usa este código para aplicar tu promoción sin crear una cuenta:'}</p><p style="font-size:28px;letter-spacing:5px"><strong>${code}</strong></p><p>${en ? 'It expires in 10 minutes. If you did not request it, ignore this email. Do not share the code.' : 'Caduca en 10 minutos. Si no lo solicitaste, ignora este correo. No compartas el código.'}</p>` });
  if (!sent) throw new GuestVerificationError(en ? 'Could not send the code. Try again in a minute.' : 'No se pudo enviar el código. Reintenta en un minuto.', 503);
  return { challengeId };
}
export async function verifyGuestPromotionCode(uid: string, challengeId: string, code: string) {
  if (!/^[a-f0-9]{64}$/.test(challengeId) || !/^\d{6}$/.test(code)) throw new GuestVerificationError('Revisa el código de seis dígitos.');
  const email = await guestEmail(uid), db = adminDb();
  const valid = await db.runTransaction(async tx => {
    const ref = db.doc(`guestPromotionChallenges/${uid}`), c = (await tx.get(ref)).data();
    if (!c || c.email !== email || c.challengeId !== challengeId || c.consumed || c.expiresAt <= Date.now() || c.attempts >= 5) return false;
    const matches = typeof c.digest === 'string' && /^[a-f0-9]{64}$/.test(c.digest) && timingSafeEqual(Buffer.from(c.digest, 'hex'), Buffer.from(hash(`${challengeId}:${code}`), 'hex'));
    tx.update(ref, { attempts: c.attempts + 1, ...(matches ? { consumed: true } : {}) });
    if (matches) tx.set(db.doc(`guestPromotionIdentities/${uid}`), { email, expiresAt: Date.now() + 3_600_000 });
    return matches;
  });
  if (!valid) throw new GuestVerificationError('Código incorrecto, caducado o ya utilizado. Puedes pedir otro.');
  return { verified: true };
}
