import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), orders: [] as Record<string, unknown>[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => ({
  doc: (path: string) => ({ path, get: async () => ({ exists: state.docs.has(path), data: () => state.docs.get(path) }) }),
  collection: () => ({ where: (field: string, _op: string, value: string) => ({ limit: () => ({ get: async () => ({ empty: !state.orders.some(o => o[field] === value) }) }) }) }),
}) }));
import { checkReferral, referralKeys, releaseReferral } from '../referralServer';
const account = { uid: 'new', email: 'new@example.test' };
beforeEach(() => { state.docs.clear(); state.orders = []; });
describe('welcome referral eligibility', () => {
  it('requires a verified account supplied by the authentication layer', async () => {
    expect((await checkReferral('owner', null)).reason).toContain('verifica');
  });
  it('rejects the owner and another account with their email', async () => {
    expect((await checkReferral('new', account)).reason).toContain('propio');
    state.docs.set('users/owner', { email: ' NEW@EXAMPLE.TEST ' });
    expect((await checkReferral('owner', account)).reason).toContain('propio');
  });
  it('rejects use of any other referral after a welcome reservation by uid or email', async () => {
    for (const key of referralKeys(account)) {
      state.docs.clear(); state.docs.set(`referralRedemptions/${key}`, { couponCode: 'OTHER' });
      expect((await checkReferral('owner', account)).reason).toContain('Ya has');
    }
  });
  it('rejects existing customers including a new account with the same email', async () => {
    state.orders = [{ userId: account.uid }];
    expect((await checkReferral('owner', account)).reason).toContain('primer pedido');
    state.orders = [{ userId: 'previous', customerEmail: account.email }];
    expect((await checkReferral('owner', account)).reason).toContain('primer pedido');
  });
  it('returns both private keys for a new customer and normalizes email', async () => {
    const result = await checkReferral('owner', account);
    expect(result.reason).toBeNull(); expect(result.keys).toHaveLength(2);
    expect(referralKeys({ uid: 'different', email: ' NEW@EXAMPLE.TEST ' })[1]).toBe(result.keys[1]);
    expect(result.keys.every(k => /^[a-f0-9]{64}$/.test(k))).toBe(true);
  });
  it('uses transaction reads for authoritative checks', async () => {
    const get = vi.fn((ref: { get: () => unknown }) => ref.get());
    expect((await checkReferral('owner', account, { get } as never)).reason).toBeNull();
    expect(get).toHaveBeenCalledTimes(5);
  });
  it('releases only server claim keys during a failed checkout', () => {
    const del = vi.fn();
    releaseReferral({ delete: del } as never, [...referralKeys(account), '../users/customer']);
    expect(del).toHaveBeenCalledTimes(2);
    expect(del.mock.calls[0][0].path).toMatch(/^referralRedemptions\//);
  });
});
