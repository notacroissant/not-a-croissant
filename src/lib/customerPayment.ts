import "server-only";
import { createHash } from "node:crypto";

export type CustomerIdentity = { userId?: string | null; customerEmail?: string | null };
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/** Manual orders share a placeholder UID, not a customer identity. */
export function welcomeKeys(order: CustomerIdentity): string[] {
  const keys: string[] = [];
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  if (order.userId && order.userId !== "manual") keys.push(hash(`uid:${order.userId}`));
  const email = typeof order.customerEmail === "string" ? order.customerEmail.trim().toLowerCase() : "";
  if (email) keys.push(hash(`email:${email}`));
  return keys;
}

/** Refunds retain purchase history; an explicitly recorded zero is not a payment. */
export function hadConfirmedPayment(order: Record<string, unknown>): boolean {
  if (positive(order.chargedCents) || positive(order.refundedCents)) return true;
  if (order.chargedCents === 0) return false;
  if (order.paymentStatus === "paid" || order.paymentStatus === "refunded") return order.totalCents !== 0;
  return positive(order.paidAt) && positive(order.totalCents);
}
