import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emulatorDb } from './emulatorDb';
vi.mock('server-only', () => ({}));
const auth = vi.hoisted(() => ({ admin: true, uid: 'member1', verified: true, email: 'one@example.test', guest: false }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => emulatorDb('socio'), adminAuth: () => ({ getUser: async () => ({ email: auth.email, emailVerified: auth.verified, providerData: [{}] }) }), verifyBearer: async () => ({ uid: auth.uid, guest: auth.guest }), verifyAdmin: async () => auth.admin ? { uid: 'admin' } : null }));
vi.mock('@/lib/audit', () => ({ auditLog: async () => {}, actorFrom: () => ({ uid: 'admin' }) }));
vi.mock('@/lib/botProtection', () => ({ checkShopper: async () => null }));
vi.mock('@/lib/rateLimit', () => ({ clientIp: () => 'test', rateLimit: async () => ({ ok: true }) }));
import { socioApplicationId, submitSocioApplication, reviewSocioApplication, expireSocioEvidence } from '../socioApplicationsServer';
import { hashMember, membershipId, couponMembership } from '../membersServer';
import { GET as adminGet, POST as adminPost } from '@/app/api/admin/member-applications/route';
import { GET, POST } from '@/app/api/members/application/route';
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const groupId = hashMember('test-group'), otherGroup = hashMember('another-group');
const fields = { name: 'Test Member', club: 'Club A', memberCode: 'ABC-123' };
const account = () => ({ uid: auth.uid, email: auth.email });
const request = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) });
const approve = (id: string, extra = {}) => ({ action: 'approve', id, revision: 1, groupId, memberCode: fields.memberCode, expiresAt: null, confirmed: true, ...extra });
beforeEach(async () => {
  Object.assign(auth, { admin: true, uid: 'member1', verified: true, email: 'one@example.test', guest: false });
  if (!enabled) return;
  const db = emulatorDb('socio');
  for (const col of ['socioApplications', 'socioEvidence', 'socioCardClaims', 'memberships', 'memberGroups']) { const rows = await db.collection(col).get(); await Promise.all(rows.docs.map(d => d.ref.delete())); }
  await db.doc(`memberGroups/${groupId}`).set({ partner: 'SOCIO', team: 'Club A' });
  await db.doc(`memberGroups/${otherGroup}`).set({ partner: 'SOCIO', team: 'Club B' });
});
describe.skipIf(!enabled)('SOCIO applications and private card review', () => {
  it('rejects guests/unverified submission and all non-admin evidence access', async () => {
    auth.guest = true; expect((await POST(request({}))).status).toBe(410);
    auth.guest = false; auth.verified = false; expect((await POST(request({}))).status).toBe(410);
    auth.admin = false; expect((await adminGet(new Request('http://x'))).status).toBe(403);
    expect((await adminPost(request({}))).status).toBe(403);
  });
  it('submits idempotently without activation and never exposes the photo in the owner status', async () => {
    const r = await submitSocioApplication(account(), fields, Buffer.from('private-image'));
    await submitSocioApplication(account(), { ...fields, name: 'Overwrite attempt' }, Buffer.from('different'));
    const db = emulatorDb('socio');
    expect((await db.collection('socioApplications').get()).size).toBe(1);
    expect((await db.doc(`socioApplications/${r.id}`).get()).data()?.name).toBe(fields.name);
    expect(await couponMembership(null, groupId, account())).toBeNull();
    const status = await (await GET(new Request('http://x'))).json();
    expect(status.application.status).toBe('pending'); expect(JSON.stringify(status)).not.toContain('private-image');
    auth.uid = 'stranger'; expect(await (await GET(new Request('http://x'))).json()).toEqual({ application: null });
  });
  it('requires explicit verification and an unchanged revision, then binds membership and removes evidence', async () => {
    const { id } = await submitSocioApplication(account(), fields, Buffer.from('private-image'));
    await expect(reviewSocioApplication(approve(id, { confirmed: false }), 'admin')).rejects.toThrow();
    await expect(reviewSocioApplication(approve(id, { revision: 2 }), 'admin')).rejects.toMatchObject({ status: 409 });
    expect((await adminPost(request(approve(id)))).status).toBe(410);
    await reviewSocioApplication(approve(id), 'admin'); // Historical migration helper; no public route permits this.
    expect(await couponMembership(null, groupId, account())).toMatchObject({ groupId });
    expect((await emulatorDb('socio').doc(`socioEvidence/${id}`).get()).exists).toBe(false);
    expect((await adminGet(new Request(`http://x?image=${id}`))).status).toBe(404);
  });
  it('atomically prevents the same ID on two accounts even under different groups/formatting', async () => {
    const first = await submitSocioApplication(account(), fields, Buffer.from('one'));
    const second = await submitSocioApplication({ uid: 'member2', email: 'two@example.test' }, fields, Buffer.from('two'));
    const results = await Promise.allSettled([reviewSocioApplication(approve(first.id), 'admin'), reviewSocioApplication(approve(second.id, { groupId: otherGroup, memberCode: 'abc123' }), 'admin')]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await emulatorDb('socio').collection('memberships').get()).size).toBe(1);
  });
  it('rechecks account email at review and current membership when displaying approved state', async () => {
    const { id } = await submitSocioApplication(account(), fields, Buffer.from('photo'));
    auth.email = 'changed@example.test'; expect((await adminPost(request(approve(id)))).status).toBe(410);
    auth.email = 'one@example.test'; await reviewSocioApplication(approve(id), 'admin');
    await emulatorDb('socio').doc(`memberships/${membershipId(groupId, auth.email)}`).update({ status: 'suspended' });
    expect((await (await GET(new Request('http://x'))).json()).application.status).toBe('inactive');
  });
  it('rejects with a correction note and permits a new revision; stale review cannot approve it', async () => {
    const { id } = await submitSocioApplication(account(), fields, Buffer.from('one'));
    await reviewSocioApplication({ action: 'reject', id, revision: 1, note: 'Sube una foto clara.' }, 'admin');
    expect((await emulatorDb('socio').doc(`socioEvidence/${id}`).get()).exists).toBe(false);
    await submitSocioApplication(account(), fields, Buffer.from('two'));
    await expect(reviewSocioApplication(approve(id), 'admin')).rejects.toMatchObject({ status: 409 });
    await reviewSocioApplication(approve(id, { revision: 2 }), 'admin');
  });
  it('expires only old evidence, closes the application for resubmission and cannot approve an expired image', async () => {
    const { id } = await submitSocioApplication(account(), fields, Buffer.from('one'));
    const db = emulatorDb('socio');
    await db.doc(`socioEvidence/${id}`).update({ expiresAt: 1 });
    await db.doc(`socioApplications/${id}`).update({ evidenceExpiresAt: 1 });
    await expect(reviewSocioApplication(approve(id), 'admin')).rejects.toMatchObject({ status: 409 });
    expect(await expireSocioEvidence()).toBe(1);
    expect((await db.doc(`socioEvidence/${id}`).get()).exists).toBe(false);
    expect((await db.doc(`socioApplications/${id}`).get()).data()?.status).toBe('rejected');
    expect(socioApplicationId('member1')).toBe(id);
  });
});
