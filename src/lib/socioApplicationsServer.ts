import 'server-only';
import { adminDb } from './firebase/admin';
import { hashMember, MemberError, membershipId } from './membersServer';
import { normalizeSocioCode, validSocioFields, type SocioCardFields } from './socioCard';
import { validMemberId } from './members';
const DAY = 24 * 60 * 60 * 1000;
export const socioApplicationId = (uid: string) => hashMember(`socio-application:${uid}`);
type Account = { uid: string; email: string };

export async function submitSocioApplication(account: Account, fields: SocioCardFields, image: Buffer) {
  if (!validSocioFields(fields)) throw new MemberError('Revisa el nombre, club y SOCIO ID.');
  const db = adminDb(), id = socioApplicationId(account.uid), ref = db.doc(`socioApplications/${id}`);
  return db.runTransaction(async tx => {
    const old = (await tx.get(ref)).data();
    if (old?.status === 'approved') throw new MemberError('Tu solicitud ya fue aprobada. Consulta el estado de tu membresía.', 409);
    if (old?.status === 'pending') return { id, status: 'pending' }; // retries never replace evidence under review
    const now = Date.now(), revision = (Number(old?.revision) || 0) + 1;
    tx.set(ref, { uid: account.uid, email: account.email, name: fields.name.trim(), club: fields.club.trim(), memberCode: fields.memberCode.trim().toUpperCase(),
      status: 'pending', revision, createdAt: old?.createdAt || now, updatedAt: now, evidenceExpiresAt: now + 30 * DAY, reviewNote: null });
    tx.set(db.doc(`socioEvidence/${id}`), { image, expiresAt: now + 30 * DAY });
    return { id, status: 'pending' };
  });
}

export async function reviewSocioApplication(b: Record<string, unknown>, adminUid: string) {
  if (!validMemberId(b.id) || !Number.isSafeInteger(b.revision) || !['approve', 'reject'].includes(String(b.action))) throw new MemberError('Solicitud inválida.');
  if (b.action === 'approve' && (!validMemberId(b.groupId) || b.confirmed !== true)) throw new MemberError('Selecciona el grupo y confirma que verificaste la membresía con SOCIO.');
  if (b.action === 'reject' && (typeof b.note !== 'string' || !b.note.trim() || b.note.length > 300)) throw new MemberError('Indica brevemente qué debe corregir el socio (máx. 300 caracteres).');
  const db = adminDb(), ref = db.doc(`socioApplications/${b.id}`), now = Date.now();
  return db.runTransaction(async tx => {
    const m = (await tx.get(ref)).data();
    if (!m || m.status !== 'pending' || m.revision !== b.revision) throw new MemberError('La solicitud cambió. Actualiza la lista antes de revisarla.', 409);
    if (b.action === 'reject') {
      tx.update(ref, { status: 'rejected', reviewNote: (b.note as string).trim(), reviewedBy: adminUid, updatedAt: now });
      tx.delete(db.doc(`socioEvidence/${b.id}`));
      return;
    }
    if (m.evidenceExpiresAt <= now) throw new MemberError('La imagen venció. Pide una nueva solicitud.', 409);
    const evidence = await tx.get(db.doc(`socioEvidence/${b.id}`));
    if (!evidence.exists) throw new MemberError('Falta la imagen. Pide una nueva solicitud.', 409);
    const group = (await tx.get(db.doc(`memberGroups/${b.groupId}`))).data();
    if (!group || String(group.partner).trim().toUpperCase() !== 'SOCIO') throw new MemberError('Selecciona un grupo del partner SOCIO.');
    const memberCode = typeof b.memberCode === 'string' ? b.memberCode.trim().toUpperCase() : '';
    if (!validSocioFields({ name: m.name, club: m.club, memberCode })) throw new MemberError('Revisa el SOCIO ID.');
    if (b.expiresAt !== null && (!Number.isSafeInteger(b.expiresAt) || Number(b.expiresAt) <= now || Number(b.expiresAt) > 8640000000000000)) throw new MemberError('Vigencia inválida.');
    // SOCIO IDs are reserved across groups so a different club spelling cannot bypass uniqueness.
    const claim = db.doc(`socioCardClaims/${hashMember(normalizeSocioCode(memberCode))}`);
    const memberId = membershipId(b.groupId as string, m.email), memberRef = db.doc(`memberships/${memberId}`);
    const [claimSnap, memberSnap] = await tx.getAll(claim, memberRef);
    const existing = memberSnap.data(), owner = claimSnap.data();
    if (owner && owner.uid !== m.uid) throw new MemberError('Este SOCIO ID ya está vinculado a otra cuenta. Revisa el caso con SOCIO.', 409);
    if (existing?.status === 'suspended' || (existing?.acceptedUid && existing.acceptedUid !== m.uid)) throw new MemberError('Este correo tiene una membresía suspendida o vinculada a otra cuenta. Revisa el socio existente.', 409);
    tx.set(claim, { uid: m.uid, memberId, groupId: b.groupId, updatedAt: now });
    tx.set(memberRef, { groupId: b.groupId, partner: group.partner, team: group.team, email: m.email, status: 'active', expiresAt: b.expiresAt,
      acceptedUid: m.uid, acceptedAt: now, createdAt: existing?.createdAt || now, updatedAt: now, memberCode,
      verifiedBy: adminUid, verificationMethod: 'manual-socio-card', applicationId: b.id }, { merge: true });
    tx.update(ref, { status: 'approved', memberId, groupId: b.groupId, memberCode, reviewedBy: adminUid, updatedAt: now, reviewNote: null });
    tx.delete(db.doc(`socioEvidence/${b.id}`));
  });
}

/** Daily cleanup: transactional recheck prevents deletion of a fresh replacement. */
export async function expireSocioEvidence(now = Date.now()) {
  const db = adminDb(), rows = await db.collection('socioEvidence').where('expiresAt', '<=', now).limit(200).get();
  for (const row of rows.docs) await db.runTransaction(async tx => {
    const current = (await tx.get(row.ref)).data();
    const appRef = db.doc(`socioApplications/${row.id}`), app = (await tx.get(appRef)).data();
    if (!current || current.expiresAt > now) return;
    tx.delete(row.ref);
    if (app?.status === 'pending') tx.update(appRef, { status: 'rejected', reviewNote: 'La imagen venció sin revisión. Sube tu carnet de nuevo.', updatedAt: now });
  });
  return rows.size;
}
