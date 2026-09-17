/** Invoice unit prices may contain fractional cents (six decimal places in USD).
 * Ledger amounts remain integer cents. Never use these helpers for ledger totals.
 */
const MAX_CENTS = 1_000_000_000;
const MICROS_PER_CENT = 10_000;

export function validUnitPriceCents(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 &&
    value <= MAX_CENTS && Number(value.toFixed(4)) === value;
}

export function parseUnitPriceCents(value: string): number | null {
  const raw = value.trim().replace(/^\$\s*/, "");
  const match = raw.match(/^(?:(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,6}))?|\.(\d{1,6}))$/);
  if (!match) return null;
  const whole = Number((match[1] || "0").replace(/,/g, ""));
  const fraction = Number((match[2] || match[3] || "").padEnd(6, "0"));
  const micros = whole * 1_000_000 + fraction;
  if (!Number.isSafeInteger(micros) || micros > MAX_CENTS * MICROS_PER_CENT) return null;
  return micros / MICROS_PER_CENT;
}

export function unitPriceDecimal(value: number | null): string {
  if (!validUnitPriceCents(value)) return "";
  const micros = Math.round(value * MICROS_PER_CENT);
  const fraction = String(micros % 1_000_000).padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${Math.floor(micros / 1_000_000)}.${fraction}`;
}

/** Exact decimal multiplication, then a single half-up rounding to cents.
 * BigInt is only used internally: the API and Firestore still receive numbers.
 * String conversion supports existing fractional quantities, including exponents.
 */
export function invoiceLineCents(quantity: number | null, unitPriceCents: number | null): number | null {
  if (quantity === null || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000 || !validUnitPriceCents(unitPriceCents)) return null;
  const [mantissa, exponent = "0"] = String(quantity).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const scale = fraction.length - Number(exponent);
  let numerator = BigInt(whole + fraction) * BigInt(Math.round(unitPriceCents * MICROS_PER_CENT));
  let denominator = BigInt(MICROS_PER_CENT);
  if (scale > 0) denominator *= 10n ** BigInt(scale);
  else if (scale < 0) numerator *= 10n ** BigInt(-scale);
  const result = Number((numerator + denominator / 2n) / denominator);
  return Number.isSafeInteger(result) ? result : null;
}
