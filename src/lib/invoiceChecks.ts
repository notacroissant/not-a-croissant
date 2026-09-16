import type { PurchaseInvoice } from "./purchaseInvoice";

/** Only compare known values. Missing detail remains visibly pending review. */
export function invoiceMathErrors(v: PurchaseInvoice): string[] {
  const errors: string[] = [];
  for (const [n, i] of v.items.entries()) if (i.quantity !== null && i.unitPriceCents !== null && i.amountCents !== null && Math.abs(Math.round(i.quantity * i.unitPriceCents) - i.amountCents) > 1) errors.push(`La cantidad y el precio de la línea ${n + 1} no coinciden con su importe. Revisa descuentos o corrige el precio neto.`);
  const complete = v.items.length > 0 && v.items.every(i => i.amountCents !== null);
  const sum = v.items.reduce((n, i) => n + (i.amountCents ?? 0), 0);
  if (complete && v.subtotalCents !== null && Math.abs(sum - v.subtotalCents) > 1) errors.push("El detalle no coincide con el subtotal. Incluye los recargos una sola vez.");
  const subtotal = v.subtotalCents ?? (complete ? sum : null);
  if (subtotal !== null && v.totalCents !== null && Math.abs(subtotal + (v.taxCents ?? 0) + (v.shippingCents ?? 0) - (v.discountCents ?? 0) - v.totalCents) > 1) errors.push("El detalle y los ajustes no explican el total de la factura.");
  return errors;
}
