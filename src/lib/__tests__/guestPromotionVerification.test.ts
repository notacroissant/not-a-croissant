import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), mail: vi.fn(async () => true), auth: vi.fn(async () => ({ disabled: false, providerData: [] })) }));
vi.mock('../firebase/admin', () => ({
  adminAuth: () => ({ getUser: m.auth }),
  adminDb: () => ({
    doc: (path: string) => ({ path, get: async () => ({ data: () => m.docs.get(path) }) }),
    runTransaction: async (fn: (tx: unknown) => unknown) => fn({
      get: async (ref: { path: string }) => ({ data: () => m.docs.get(ref.path) }),
      set: (ref: { path: string }, data: Record<string, unknown>) => m.docs.set(ref.path, data),
      update: (ref: { path: string }, data: Record<string, unknown>) => m.docs.set(ref.path, { ...m.docs.get(ref.path), ...data }),
    }),
  }),
}));
vi.mock('../email', () => ({ sendEmail: m.mail }));
import { sendGuestPromotionCode, verifyGuestPromotionCode } from '../guestPromotionVerification';
import { verifiedCustomerAccount } from '../verifiedCustomerAccount';
const uid = 'guest_test', email = 'guest@example.com';
const profile = () => ({ guest: true, role: 'customer', guestContactEmail: email });
async function sent() {
  const result = await sendGuestPromotionCode(uid, 'es');
  const args = m.mail.mock.calls.at(-1) as unknown as [{ body: string }];
  const code = args[0].body.match(/<strong>(\d{6})<\/strong>/)![1];
  return { ...result, code };
}
beforeEach(() => { vi.useFakeTimers(); m.docs.clear(); m.mail.mockClear(); m.mail.mockResolvedValue(true); m.docs.set(`users/${uid}`, profile()); });
afterEach(() => vi.useRealTimers());
describe('guest promotion email proof', () => {
  it('requires proof, verifies once and does not create an account or grant another session access', async () => {
    expect(await verifiedCustomerAccount(uid)).toBeNull();
    const { challengeId, code } = await sent();
    expect(m.docs.get(`guestPromotionChallenges/${uid}`)).not.toHaveProperty('code');
    await verifyGuestPromotionCode(uid, challengeId, code);
    expect(await verifiedCustomerAccount(uid)).toEqual({ uid, email });
    await expect(verifyGuestPromotionCode(uid, challengeId, code)).rejects.toThrow();
    m.docs.set('users/guest_other', profile());
    expect(await verifiedCustomerAccount('guest_other')).toBeNull();
    await expect(verifyGuestPromotionCode('guest_other', challengeId, code)).rejects.toThrow();
  });
  it('rejects expired codes and expires verified identity after one hour', async () => {
    let c = await sent();
    vi.advanceTimersByTime(600_001);
    await expect(verifyGuestPromotionCode(uid, c.challengeId, c.code)).rejects.toThrow();
    c = await sent(); await verifyGuestPromotionCode(uid, c.challengeId, c.code);
    vi.advanceTimersByTime(3_600_001);
    expect(await verifiedCustomerAccount(uid)).toBeNull();
  });
  it('limits attempts and invalidates old codes when resending', async () => {
    const c = await sent();
    await expect(sendGuestPromotionCode(uid, 'en')).rejects.toMatchObject({ status: 429 });
    for (let i = 0; i < 5; i++) await expect(verifyGuestPromotionCode(uid, c.challengeId, c.code === '000000' ? '111111' : '000000')).rejects.toThrow();
    await expect(verifyGuestPromotionCode(uid, c.challengeId, c.code)).rejects.toThrow();
    vi.advanceTimersByTime(60_001);
    const next = await sent();
    await expect(verifyGuestPromotionCode(uid, c.challengeId, c.code)).rejects.toThrow();
    await expect(verifyGuestPromotionCode(uid, next.challengeId, next.code)).resolves.toEqual({ verified: true });
  });
  it('invalidates proof and challenges when the contact email changes', async () => {
    const c = await sent(); await verifyGuestPromotionCode(uid, c.challengeId, c.code);
    m.docs.set(`users/${uid}`, { ...profile(), guestContactEmail: 'other@example.com' });
    expect(await verifiedCustomerAccount(uid)).toBeNull();
    await expect(verifyGuestPromotionCode(uid, c.challengeId, c.code)).rejects.toThrow();
  });
  it('does not claim delivery when the mail provider fails', async () => {
    m.mail.mockResolvedValue(false);
    await expect(sendGuestPromotionCode(uid, 'es')).rejects.toMatchObject({ status: 503 });
    expect(await verifiedCustomerAccount(uid)).toBeNull();
  });
});
