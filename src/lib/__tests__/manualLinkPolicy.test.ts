import { describe, expect, it } from "vitest";
import { activeManualGrant, closeManualLinks, manualGrantDeadline, MANUAL_LINK_RETENTION_MS as retention } from "../manualLinkPolicy";
const now = 1_800_000_000_000;
const grant = { hash: "a".repeat(64), createdAt: now, expiresAt: null, lifecycle: true };
describe("private manual link lifetime", () => {
  it("does not expire a new link while the order remains active", () => {
    expect(activeManualGrant(grant, grant.hash, { status: 1 }, now + 100 * retention)).toEqual(grant);
  });
  it("keeps legacy expiration and rejects malformed null deadlines", () => {
    expect(activeManualGrant({ ...grant, lifecycle: false }, grant.hash, {}, now)).toBeUndefined();
    expect(activeManualGrant({ hash: grant.hash, expiresAt: now - 1 }, grant.hash, {}, now)).toBeUndefined();
  });
  it("freezes a 30-day deadline, unchanged by reopening or repeated closure", () => {
    const closed = closeManualLinks(grant, now + 1000)!;
    expect(closed.expiresAt).toBe(now + 1000 + retention);
    expect(closeManualLinks(closed, now + 2000)?.expiresAt).toBe(closed.expiresAt);
    expect(activeManualGrant(closed, grant.hash, { status: 0 }, closed.expiresAt!)).toBeUndefined();
  });
  it("closes every outstanding grant without extending legacy access", () => {
    const record = { ...grant, previousGrants: [{ ...grant, hash: "b".repeat(64) }, { hash: "c".repeat(64), createdAt: now, expiresAt: now + 100 }] };
    const closed = closeManualLinks(record, now)!;
    expect(closed.previousGrants?.map(g => g.expiresAt)).toEqual([now + retention, now + 100]);
  });
  it("has a bounded fallback for closed orders with no recorded closure", () => {
    expect(manualGrantDeadline(grant, { status: 4 })).toBe(now + retention);
    expect(manualGrantDeadline(grant, { cancelledAt: now + 100 })).toBe(now + 100 + retention);
  });
});
