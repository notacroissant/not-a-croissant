import { expect, it } from 'vitest';
import { activeMembership, parseMemberEmails } from '@/lib/members';
it('normalizes and deduplicates imports without silently accepting invalid emails', () => {
  expect(parseMemberEmails('ONE@example.test, one@example.test\ntwo@example.test; bad')).toEqual({ emails: ['one@example.test', 'two@example.test', 'bad'], invalid: ['bad'], duplicates: 1 });
});
it('never grants benefits to a pending, expired, suspended, different-email or different-account membership', () => {
  const m = { status: 'active', acceptedUid: 'member', email: 'member@example.test', expiresAt: 100 };
  expect(activeMembership(m, 'member', 'MEMBER@example.test', 99)).toBe(true);
  expect(activeMembership(m, 'member', 'member@example.test', 100)).toBe(false);
  expect(activeMembership(m, 'outsider', 'member@example.test', 99)).toBe(false);
  expect(activeMembership(m, 'member', 'other@example.test', 99)).toBe(false);
  expect(activeMembership({ ...m, status: 'pending' }, 'member', m.email, 99)).toBe(false);
  expect(activeMembership({ ...m, status: 'suspended' }, 'member', m.email, 99)).toBe(false);
  expect(activeMembership({ ...m, expiresAt: undefined }, 'member', m.email, 99)).toBe(false);
});
