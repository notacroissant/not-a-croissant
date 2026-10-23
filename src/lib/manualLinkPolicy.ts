import type { Order } from "./types";

export const MANUAL_LINK_RETENTION_MS = 30 * 86_400_000;
export interface ManualLinkGrant { hash: string; expiresAt: number | null; createdAt: number; lifecycle?: boolean }
export interface ManualLinkRecord extends ManualLinkGrant { previousGrants?: ManualLinkGrant[] }
export const manualOrderClosed = (order: Partial<Order>) => Boolean(order.cancelledAt || order.paymentStatus === "refunded" || order.status === 4);
const stamp = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
export function manualLinkGrants(record: unknown): ManualLinkGrant[] {
  if (!record || typeof record !== "object") return [];
  const value = record as ManualLinkRecord;
  return [value, ...(Array.isArray(value.previousGrants) ? value.previousGrants : [])].filter(g =>
    g && typeof g.hash === "string" && /^[a-f0-9]{64}$/.test(g.hash) &&
    (stamp(g.expiresAt) || g.expiresAt === null && g.lifecycle === true && stamp(g.createdAt)));
}
/** A finite deadline is never extended, including after an order is reopened. */
export function manualGrantDeadline(grant: ManualLinkGrant, order: Partial<Order>): number | null {
  if (grant.expiresAt !== null) return grant.expiresAt;
  if (!manualOrderClosed(order)) return null;
  // Defensive fallback for legacy/out-of-band terminal writes. Normal closure
  // freezes the deadline in the SAME transaction as the order transition.
  const dates = [order.cancelledAt, order.status === 4 ? order.statusEditedAt : null,
    order.paymentStatus === "refunded" ? order.refundOperation?.completedAt ?? order.paymentEditedAt : null].filter(stamp);
  const closed = dates.length ? Math.min(...dates) : grant.createdAt;
  return Math.max(closed, grant.createdAt) + MANUAL_LINK_RETENTION_MS;
}
export function activeManualGrant(record: unknown, hash: string, order: Partial<Order>, now = Date.now()) {
  return manualLinkGrants(record).find(g => g.hash === hash && (manualGrantDeadline(g, order) === null || manualGrantDeadline(g, order)! > now));
}
export function closeManualLinks(record: unknown, now: number): ManualLinkRecord | null {
  const grants = manualLinkGrants(record);
  if (!grants.length) return null;
  const close = (g: ManualLinkGrant): ManualLinkGrant => ({ hash: g.hash, createdAt: g.createdAt ?? now,
    expiresAt: g.expiresAt === null ? now + MANUAL_LINK_RETENTION_MS : g.expiresAt,
    ...(g.lifecycle === true ? { lifecycle: true } : {}) });
  return { ...close(grants[0]), previousGrants: grants.slice(1).map(close) };
}
