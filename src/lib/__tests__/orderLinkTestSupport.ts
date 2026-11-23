import { createHash, createHmac } from "node:crypto";
import type { Order } from "../types";

export const testOrderLinkKey = "synthetic-order-link-signing-key";

export function testOrderLinkCookie(
  kind: "manual" | "guest",
  order: Pick<Order, "id" | "userId" | "customerEmail">,
  linkHash: string,
) {
  const sha = (value: unknown[]) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const binding = sha([sha([kind, order.id]), linkHash, order.userId, order.customerEmail.trim().toLowerCase()]);
  const expiry = Date.now() + 30_000;
  const mac = createHmac("sha256", testOrderLinkKey).update(JSON.stringify(["order-link-session:v1", binding, expiry])).digest("hex");
  return `__Host-not-order-${binding.slice(0, 24)}=${expiry}.${mac}`;
}

export const testManualLinkHash = (token: string) => createHash("sha256").update(token).digest("hex");
