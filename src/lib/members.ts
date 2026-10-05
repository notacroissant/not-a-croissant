/** Shared, non-sensitive membership types and import validation. */
export interface MemberGroup { id: string; partner: string; team: string; }
export interface MemberRow {
  id: string; groupId: string; email: string; partner: string; team: string;
  status: 'pending' | 'active' | 'suspended'; expiresAt: number | null;
  invitedAt: number | null; inviteExpiresAt: number | null; acceptedAt: number | null;
  deliveryStatus: string | null; deliveryError: string | null; memberCode?: string | null;
}
export const MEMBER_INVITE_TTL = 7 * 24 * 60 * 60 * 1000;
export const validMemberId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
export const memberEmail = (value: string) => value.trim().toLowerCase();
export function parseMemberEmails(text: string) {
  const values = text.split(/[\s,;]+/).filter(Boolean).map(memberEmail);
  const emails = [...new Set(values)];
  const invalid = emails.filter(e => e.length > 200 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e));
  return { emails, invalid, duplicates: values.length - emails.length };
}
export function activeMembership(m: { status?: unknown; acceptedUid?: unknown; expiresAt?: unknown; email?: unknown } | undefined, uid: string, email: string, now: number) {
  return !!m && m.status === 'active' && m.acceptedUid === uid && m.email === memberEmail(email)
    && (m.expiresAt === null || (typeof m.expiresAt === 'number' && m.expiresAt > now));
}
