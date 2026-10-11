/** Historical receipts remain readable; they do not enable SMS delivery. */
export type OrderSmsConsent = {
  optedIn: true;
  phone: string;
  capturedAt: number;
  version: string;
  locale: "es" | "en";
  source: string;
  disclosure: string;
  purpose: "order-updates";
};

/**
 * SMS is paused. Ignore the retired inputs from older checkout pages so they
 * cannot opt in again or fail an otherwise valid order. Customer updates use
 * the existing email flow; the logistics phone and prior receipts are retained.
 */
export function orderSmsConsent(_value: unknown, _phone: string | null, _locale: unknown, _source: string, _now: number): null {
  return null;
}
