import type { CostRecipe } from "./costRecipes";
import type { AccountingData } from "./accounting";
import type { PurchaseInvoice } from "./purchaseInvoice";
export type BaseUnit = "g" | "ml" | "unit";
export const CONTENT_UNITS = {
  g: { label: "gramos", base: "g", factor: 1 }, kg: { label: "kilogramos", base: "g", factor: 1000 }, lb: { label: "libras", base: "g", factor: 453.59237 }, oz: { label: "onzas de peso", base: "g", factor: 28.349523125 },
  ml: { label: "mililitros", base: "ml", factor: 1 }, l: { label: "litros", base: "ml", factor: 1000 }, gal: { label: "galones US", base: "ml", factor: 3785.411784 }, floz: { label: "onzas líquidas US", base: "ml", factor: 29.5735295625 },
  unit: { label: "unidades", base: "unit", factor: 1 }, dozen: { label: "docenas", base: "unit", factor: 12 },
} as const;
export type ContentUnit = keyof typeof CONTENT_UNITS;
export interface Ingredient { id: string; name: string; baseUnit: BaseUnit }
export interface IngredientLink { perPackage?: boolean; id: string; sourceType: "entry" | "bill"; sourceId: string; lineIndex: number; ingredientId: string | null; content: number; contentUnit: ContentUnit; version: number }
export interface IngredientData { profile?: import("./productCosts").CostProfile; recipes?: CostRecipe[]; ingredients: Ingredient[]; links: IngredientLink[]; complete: boolean }
export interface CostSource { sourceType: "entry" | "bill"; sourceId: string; invoice: PurchaseInvoice; receiptUrl?: string | null }
// Cost sources are reviewed manual invoices, not Stripe/imported sales. A failed
// sales sync must not invalidate a fully loaded set of purchase invoices.
export function purchaseCostsComplete(data: Pick<AccountingData, "complete" | "purchaseSourcesComplete">) {
  return data.purchaseSourcesComplete ?? data.complete;
}
export function invoiceCostSources(data: Pick<AccountingData, "entries" | "bills">): CostSource[] {
  return [
    ...data.entries.filter(e => e.invoice && e.kind === "expense" && e.origin === "manual" && !e.reversedBy && !e.reversalOf).map(e => ({ sourceType: "entry" as const, sourceId: e.id, invoice: e.invoice!, receiptUrl: e.receiptUrl })),
    ...data.bills.filter(b => b.invoice && b.direction === "payable" && !b.cancelledAt).map(b => ({ sourceType: "bill" as const, sourceId: b.id, invoice: b.invoice!, receiptUrl: b.receiptUrl })),
  ].filter(s => s.invoice.currency === "USD").sort((a, b) => b.invoice.date.localeCompare(a.invoice.date) || a.sourceId.localeCompare(b.sourceId));
}
export function ingredientCost(invoice: PurchaseInvoice, lineIndex: number, content: number, contentUnit: ContentUnit, baseUnit: BaseUnit, perPackage = false) {
  const line = invoice.items[lineIndex], unit = CONTENT_UNITS[contentUnit];
  if (!unit || unit.base !== baseUnit) throw new Error("La presentación y el ingrediente deben usar la misma medida: peso, volumen o unidades.");
  if (!Number.isFinite(content) || content <= 0 || content > 1_000_000) throw new Error("Indica cuánto contiene cada unidad comprada.");
  if (invoice.currency !== "USD" || !line || line.kind === "charge" || !Number.isFinite(line.quantity) || !line.quantity || line.quantity <= 0 || !Number.isSafeInteger(line.amountCents) || line.amountCents! <= 0) throw new Error("Elige un producto con cantidad e importe positivos confirmados en la factura.");
  const totalBase = line.quantity * content * unit.factor;
  if (!Number.isFinite(totalBase) || totalBase < 0.000001 || totalBase > 1e15) throw new Error("Revisa la cantidad total de la presentación.");
  // A reviewed receipt can list the price of one package instead of the extended amount.
  const amountCents = line.amountCents! * (perPackage ? line.quantity : 1);
  if (perPackage && (!Number.isSafeInteger(line.quantity) || line.quantity <= 1 || !Number.isSafeInteger(amountCents))) throw new Error("Revisa la cantidad de paquetes del recibo.");
  return { totalBase, centsPerBase: amountCents / totalBase, amountCents };
}
export function ingredientHistory(ingredient: Ingredient, links: IngredientLink[], sources: CostSource[]) {
  const byId = new Map(sources.map(s => [s.sourceType + ":" + s.sourceId, s]));
  return links.flatMap(link => {
    if (link.ingredientId !== ingredient.id) return [];
    const source = byId.get(link.sourceType + ":" + link.sourceId); if (!source) return [];
    try { return [{ ...ingredientCost(source.invoice, link.lineIndex, link.content, link.contentUnit, ingredient.baseUnit, link.perPackage), link, source }]; } catch { return []; }
  }).sort((a, b) => b.source.invoice.date.localeCompare(a.source.invoice.date) || a.link.id.localeCompare(b.link.id));
}
export function latestIngredientCost(history: ReturnType<typeof ingredientHistory>) {
  if (!history.length) return null;
  const date = history[0].source.invoice.date;
  const purchases = history.filter(h => h.source.invoice.date === date);
  // Weight by actual purchased content when there is more than one price that day.
  const totalBase = purchases.reduce((sum, h) => sum + h.totalBase, 0);
  return { date, purchases, centsPerBase: purchases.reduce((sum, h) => sum + h.amountCents, 0) / totalBase };
}
