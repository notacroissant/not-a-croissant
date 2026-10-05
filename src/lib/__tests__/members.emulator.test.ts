import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { emulatorDb } from './emulatorDb';
const auth = vi.hoisted(() => ({ admin: true, uid: 'member-1', guest: false, verified: true, email: 'member@example.test', disabled: false }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => emulatorDb('members'),
  adminAuth: () => ({ getUser: async () => ({ email: auth.email, emailVerified: auth.verified, disabled: auth.disabled, providerData: [{ providerId: 'password' }] }) }),
  verifyAdmin: async () => auth.admin ? { uid: 'admin' } : null,
  verifyBearer: async () => ({ uid: auth.uid, guest: auth.guest }),
}));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => ({ ok: true }), clientIp: () => 'test', tooManyRequests: () => new Response('', { status: 429 }) }));
vi.mock('@/lib/audit', () => ({ auditLog: async () => {}, actorFrom: () => ({ uid: 'admin' }) }));
import { POST, GET } from '@/app/api/admin/members/route';
import { POST as activate } from '@/app/api/members/accept/route';
import { GET as validate } from '@/app/api/coupons/validate/route';
import { acceptMember, couponMembership, hashMember, inviteMember, membershipId } from '@/lib/membersServer';
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const request = (body: unknown) => new Request('https://example.test/api', { method: 'POST', body: JSON.stringify(body) });
const post = (body: unknown) => POST(request(body));
let groupId: string, id: string;
const secret = 'a'.repeat(64);
const fetchMail = vi.fn(async () => new Response(JSON.stringify({ id: 'fake-provider-id' }), { status: 200 }));
beforeEach(async () => {
  Object.assign(auth, { admin: true, uid: 'member-1', guest: false, verified: true, email: 'member@example.test', disabled: false });
  vi.stubGlobal('fetch', fetchMail); fetchMail.mockClear();
  vi.stubEnv('RESEND_API_KEY', 'test-only'); vi.stubEnv('RESEND_FROM', 'Test <test@example.test>'); vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://example.test');
  if (!enabled) return;
  const db = emulatorDb('members');
  for (const col of ['memberGroups', 'memberships', 'emailDeliveries', 'coupons']) {
    const docs = await db.collection(col).get(); await Promise.all(docs.docs.map(d => d.ref.delete()));
  }
  const r = await post({ action: 'group', partner: 'SOCIO', team: 'A' }); groupId = (await r.json()).groupId;
  await post({ action: 'import', groupId, emails: auth.email, expiresAt: null }); id = membershipId(groupId, auth.email);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function seededInvite() { await emulatorDb('members').doc(`memberships/${id}`).update({ tokenHash: hashMember(secret), inviteExpiresAt: Date.now() + 10000 }); }
describe.skipIf(!enabled)('member invitations and restricted benefits', () => {
  it('requires admin and imports a deduplicated list without sending or resetting members', async () => {
    await seededInvite(); await acceptMember(id, secret, { uid: auth.uid, email: auth.email });
    const r = await post({ action: 'import', groupId, emails: `${auth.email}, MEMBER@example.test\nother@example.test`, expiresAt: null });
    expect(await r.json()).toMatchObject({ added: 1, existing: 1 });
    expect((await emulatorDb('members').doc(`memberships/${id}`).get()).data()?.status).toBe('active');
    expect(fetchMail).not.toHaveBeenCalled();
    auth.admin = false;
    expect((await post({ action: 'send', id })).status).toBe(403);
    expect((await GET(new Request('https://example.test/api'))).status).toBe(403);
  });
  it('queues exactly one invitation and provider send across simultaneous/repeated requests', async () => {
    await Promise.all([inviteMember(id, 'es'), inviteMember(id, 'es')]);
    await inviteMember(id, 'es');
    const db = emulatorDb('members'), m = (await db.doc(`memberships/${id}`).get()).data()!;
    const rows = await db.collection('emailDeliveries').get();
    expect(rows.size).toBe(1); expect(fetchMail).toHaveBeenCalledTimes(1);
    const link = /https:\/\/example.test\/membership\?id=[a-f0-9]+&token=([a-f0-9]+)/.exec(rows.docs[0].data().payload.html)!;
    expect(link).toBeTruthy(); expect(m.tokenHash).toBe(hashMember(link[1])); expect(m.token).toBeUndefined();
    const listed = JSON.stringify(await (await GET(new Request(`https://example.test/api?groupId=${groupId}`))).json());
    expect(listed).not.toContain(link[1]); expect(listed).not.toContain(m.tokenHash);
  });
  it('requires a real verified account with the invited email, even when the link is forwarded', async () => {
    await seededInvite();
    auth.guest = true; expect((await activate(request({ id, token: secret }))).status).toBe(401);
    auth.guest = false; auth.verified = false; expect((await activate(request({ id, token: secret }))).status).toBe(403);
    auth.verified = true; auth.email = 'outsider@example.test'; expect((await activate(request({ id, token: secret }))).status).toBe(403);
    auth.email = 'member@example.test'; expect((await activate(request({ id, token: secret }))).status).toBe(200);
    expect((await activate(request({ id, token: secret }))).status).toBe(200);
    auth.uid = 'different-account'; expect((await activate(request({ id, token: secret }))).status).toBe(403);
  });
  it('rejects invalid, expired and revoked invitations', async () => {
    await seededInvite();
    expect((await activate(request({ id, token: 'b'.repeat(64) }))).status).toBe(404);
    await emulatorDb('members').doc(`memberships/${id}`).update({ inviteExpiresAt: 1 });
    expect((await activate(request({ id, token: secret }))).status).toBe(410);
    await seededInvite(); await post({ action: 'suspend', id });
    expect((await activate(request({ id, token: secret }))).status).not.toBe(200);
    await post({ action: 'restore', id });
    expect((await activate(request({ id, token: secret }))).status).not.toBe(200);
  });
  it('enforces active membership, group, expiry and account at coupon validation and transactional redemption', async () => {
    const db = emulatorDb('members');
    await db.doc('coupons/SOCIO5').set({ type: 'fixed', value: 500, active: true, memberGroupId: groupId });
    const check = async () => (await validate(new Request('https://example.test/api?code=SOCIO5&itemsCents=3000'))).json();
    expect(await check()).toMatchObject({ valid: false });
    await seededInvite(); await acceptMember(id, secret, { uid: auth.uid, email: auth.email });
    expect(await check()).toMatchObject({ valid: true, discountCents: 500 });
    const account = { uid: auth.uid, email: auth.email };
    expect(await db.runTransaction(tx => couponMembership(tx, groupId, account))).toMatchObject({ partner: 'SOCIO', team: 'A' });
    expect(await couponMembership(null, 'b'.repeat(64), account)).toBeNull();
    auth.verified = false; expect(await check()).toMatchObject({ valid: false }); auth.verified = true;
    await db.doc(`memberships/${id}`).update({ expiresAt: 1 }); expect(await check()).toMatchObject({ valid: false });
    await db.doc(`memberships/${id}`).update({ expiresAt: null }); await post({ action: 'suspend', id });
    expect(await check()).toMatchObject({ valid: false }); expect(await couponMembership(null, groupId, account)).toBeNull();
  });
  it('rejects invalid and oversized imports before writing or sending', async () => {
    expect((await post({ action: 'import', groupId, emails: 'not-an-email', expiresAt: null })).status).toBe(400);
    expect((await post({ action: 'import', groupId, emails: Array.from({ length: 101 }, (_, i) => `m${i}@example.test`).join('\n'), expiresAt: null })).status).toBe(400);
    expect(fetchMail).not.toHaveBeenCalled();
  });
});
