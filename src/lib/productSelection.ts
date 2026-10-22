import type { Locale } from "@/lib/i18n";
/** A product link is context only: it never changes quantities, prices or promotions. */
export function selectedProductId(value: unknown): string | null {
  // eslint-disable-next-line no-control-regex -- Reject control characters in untrusted input.
  if (typeof value !== "string" || value.length > 128 || !value || /[\s/\\\u0000-\u001f]/.test(value)) return null;
  return value;
}
export function productOrderHref(id: string, locale: Locale): string {
  const product = selectedProductId(id);
  const query = new URLSearchParams({ lang: locale });
  if (product) query.set("product", product);
  return `/app?${query}`;
}
