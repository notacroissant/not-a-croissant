import { DEFAULT_ACCOUNTS, defaultLedgerConfig, ledgerToday, signedLine, type AccountingData, type LedgerEntry } from "@/lib/accounting";
import type { IngredientData } from "@/lib/ingredientCosts";
export function demoIngredientCatalog(): IngredientData {
  return { complete: true, ingredients: [{ id: "demo-flour", name: "Harina · ejemplo", baseUnit: "g" }, { id: "demo-butter", name: "Mantequilla · ejemplo", baseUnit: "g" }], links: [
    { id: "demo-flour-link", sourceType: "bill", sourceId: "demo-invoice", lineIndex: 0, ingredientId: "demo-flour", content: 50, contentUnit: "lb", version: 1 },
    { id: "demo-butter-link", sourceType: "bill", sourceId: "demo-invoice", lineIndex: 1, ingredientId: "demo-butter", content: 4, contentUnit: "lb", version: 1 },
  ], recipes: [{ id: "demo-recipe", version: 1, name: "Masa de ejemplo · solo 2 ingredientes", yieldUnits: 32, lines: [{ ingredientId: "demo-flour", quantity: 1000, unit: "g", note: "Ejemplo de cálculo, no es la receta de NOT" }, { ingredientId: "demo-butter", quantity: 470, unit: "g", note: "Masa y laminado" }] }] };
}
/** Public fixture only: never reads or writes business accounts. */
export function demoAccounting(): AccountingData {
  const today = ledgerToday(), month = today.slice(0, 7), config = defaultLedgerConfig();
  const row = (id: string, description: string, date: string, kind: LedgerEntry["kind"], origin: LedgerEntry["origin"], pairs: [string, number][]): LedgerEntry => ({ id, description, date, kind, origin, lines: pairs.map(([a, n]) => signedLine(a, n)), createdAt: Date.parse(`${date}T15:00Z`), createdBy: origin === "manual" ? "Usuario de demostración" : "sync" });
  return { invoiceDrafts: [{ id: "demo-invoice", status: "review", receiptUrl: "", storagePath: "", sha256: "", createdAt: Date.now(), warnings: [], invoice: { supplier: "Proveedor de demostración", number: "DEMO-F-032", date: today, dueDate: today, currency: "USD", subtotalCents: 6300, taxCents: 0, shippingCents: 700, discountCents: 0, totalCents: 7000, items: [{ description: "Harina panadera · bolsa de 50 lb", quantity: 2, unit: "bolsa", unitPriceCents: 2200, amountCents: 4400 }, { description: "Mantequilla sin sal · pack de 4 lb", quantity: 2, unit: "pack", unitPriceCents: 950, amountCents: 1900 }] } }], config: { ...config, lastSyncAt: Date.parse(`${today}T15:00Z`) }, complete: true, issues: [], accounts: DEFAULT_ACCOUNTS.map(a => ({ ...a, openingRecorded: a.money })), entries: [
    row("demo-opening", "Saldo inicial · banco", config.startDate, "opening", "manual", [["bank", 285000], ["opening", -285000]]),
    row("demo-stripe", "Cobros de medialunas · Stripe", `${month}-01`, "income", "stripe", [["stripe", 192430], ["fees", 6170], ["sales", -198600]]),
    row("demo-zelle", "Pedidos cobrados por Zelle", `${month}-01`, "income", "order", [["bank", 68500], ["sales", -64800], ["tips", -3700]]),
    row("demo-flour", "Harina y mantequilla · proveedor", `${month}-01`, "expense", "manual", [["ingredients", 48300], ["bank", -48300]]),
    row("demo-packaging", "Cajas para el reparto", `${month}-01`, "expense", "manual", [["packaging", 12750], ["bank", -12750]]),
    row("demo-rent", "Alquiler del obrador", `${month}-01`, "expense", "manual", [["rent", 70000], ["bank", -70000]]),
    row("demo-payout", "Liquidación de Stripe al banco", `${month}-01`, "transfer", "stripe", [["bank", 165000], ["stripe", -165000]]),
    row("demo-bill-payment", "Pago parcial · mantequilla", `${month}-01`, "expense", "bill", [["ingredients", 10000], ["bank", -10000]]),
    row("demo-loan", "Préstamo para equipo", `${month}-01`, "loan", "manual", [["bank", 100000], ["loans", -100000]]),
  ], bills: [{ id: "demo-bill", direction: "payable", contact: "Proveedor de demostración", reference: "DEMO-018", description: "Mantequilla para la próxima producción", date: `${month}-01`, dueDate: today, amountCents: 36000, paidCents: 10000, categoryId: "ingredients" }], receivables: [{ id: "demo-order", orderNum: "DEMO-025", customer: "Cliente de demostración", amountCents: 8400, date: today, status: "Factura pendiente" }], statements: [{ id: "demo-bank", accountId: "bank", date: `${month}-01`, description: "Compra de ingredientes", reference: "EXTRACTO-DEMO", amountCents: -48300, status: "pending" }] };
}
