import type { OrderItem } from "./types";

type CartLine = Pick<OrderItem, "productId" | "qty">;
export interface CheckoutCartIdentity { revision: string; signature: string }
const REVISION_KEY = "nac_cart_revision_v1";
const ORDER_KEY = "nac_checkout_cart_v1";

function signature(lines: CartLine[] | undefined): string | null {
  if (!Array.isArray(lines) || !lines.length || lines.some(l => !l || typeof l.productId !== "string" || !l.productId || !Number.isFinite(l.qty) || l.qty <= 0)) return null;
  if (new Set(lines.map(l => l.productId)).size !== lines.length) return null;
  return JSON.stringify(lines.map(l => [l.productId, l.qty] as const).sort(([a], [b]) => a.localeCompare(b)));
}

/** A rebuilt basket is new even when its products match an earlier order.
 * Local storage shares this revision across tabs; the return marker is per tab. */
export function invalidateCheckoutCart(): void {
  try { sessionStorage.removeItem(ORDER_KEY); } catch { /* Optional browser storage. */ }
  try { localStorage.setItem(REVISION_KEY, crypto.randomUUID()); } catch { /* The same-tab marker was already removed. */ }
}

/** Capture before the order request, so a late response cannot claim a newer cart. */
export function checkoutCartIdentity(lines: CartLine[]): CheckoutCartIdentity | null {
  const value = signature(lines);
  if (!value) return null;
  try {
    let revision = localStorage.getItem(REVISION_KEY);
    if (!revision) { revision = crypto.randomUUID(); localStorage.setItem(REVISION_KEY, revision); }
    return { revision, signature: value };
  } catch { return null; }
}

export function rememberCheckoutOrder(orderId: string, identity: CheckoutCartIdentity | null): void {
  if (!identity || typeof orderId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) return;
  try {
    if (localStorage.getItem(REVISION_KEY) !== identity.revision) return;
    sessionStorage.setItem(ORDER_KEY, JSON.stringify({ orderId, ...identity }));
  } catch { /* A storage failure must never turn an old order into a clear action. */ }
}

/** Consume only the checkout that created this exact revision. An old bookmark,
 * another order, or even an identical new basket cannot consume this marker. */
export function consumeCheckoutOrder(orderId: string, cart: CartLine[], ordered: CartLine[] | undefined): boolean {
  try {
    const stored = JSON.parse(sessionStorage.getItem(ORDER_KEY) || "null");
    const current = signature(cart);
    if (!stored || stored.orderId !== orderId || !current || typeof stored.revision !== "string" || !stored.revision || stored.revision !== localStorage.getItem(REVISION_KEY) || stored.signature !== current || stored.signature !== signature(ordered)) return false;
    sessionStorage.removeItem(ORDER_KEY);
    return true;
  } catch { return false; }
}
