export type ManualOrderAccess = { orderId: string; token: string };
const LEGACY = "nac_manual_complete";
const key = (id: string) => `${LEGACY}:${id}`;
export function validManualOrderAccess(value: unknown): value is ManualOrderAccess {
  const v = value as ManualOrderAccess | null;
  return !!v && typeof v.orderId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v.orderId) && typeof v.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(v.token);
}

/** Session-only, isolated per order. A stripped URL never authorizes another order. */
export function readManualOrderAccess(url: URL, storage: Storage): ManualOrderAccess | null {
  const match = url.hash.slice(1).match(/^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/);
  if (match) return { orderId: match[1], token: match[2] };
  // Section anchors are navigation, not access tokens. Only allow our known
  // sections to reuse a *matching* token already stored for this order.
  // An arbitrary or malformed fragment must still fail closed.
  if (url.hash && !["#order-payment", "#order-details"].includes(url.hash)) return null;
  const requested = url.searchParams.get("order");
  if (requested && !/^[A-Za-z0-9_-]{1,128}$/.test(requested)) return null;
  try {
    const raw = requested ? storage.getItem(key(requested)) ?? storage.getItem(LEGACY) : storage.getItem(LEGACY);
    const stored: unknown = JSON.parse(raw || "null");
    return validManualOrderAccess(stored) && (!requested || requested === stored.orderId) ? stored : null;
  } catch { return null; }
}
export function rememberManualOrderAccess(access: ManualOrderAccess, storage: Storage) {
  storage.setItem(key(access.orderId), JSON.stringify(access));
}
export function forgetManualOrderAccess(access: ManualOrderAccess, storage: Storage) {
  try {
    storage.removeItem(key(access.orderId));
    const old: unknown = JSON.parse(storage.getItem(LEGACY) || "null");
    if (validManualOrderAccess(old) && old.orderId === access.orderId) storage.removeItem(LEGACY);
  } catch { /* Storage may be disabled. Server authorization remains mandatory. */ }
}
export function manualOrderPrivateUrl(access: ManualOrderAccess, origin: string, locale: "es" | "en") {
  return `${origin}/complete-order?lang=${locale}#${access.orderId}.${access.token}`;
}
