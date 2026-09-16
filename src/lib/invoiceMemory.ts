import "server-only";
import { createHash } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import type { InvoiceDraft, InvoiceItem, PurchaseInvoice } from "./purchaseInvoice";

const key = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const itemKey = (supplier: string, item: InvoiceItem) => hash(JSON.stringify([key(supplier), key(item.productCode || ""), key(item.description), key(item.packageSize || "")]));
export function identifiedInvoiceItems(invoice: PurchaseInvoice) { return invoice.items.map((item, i) => ({ ...item, sourceId: hash(`${i}:${item.description}:${item.productCode || ""}`) })); }
export async function recallInvoiceItems(db: Firestore, invoice: PurchaseInvoice) {
  const sourceSupplier = invoice.supplier, sourceItems = identifiedInvoiceItems(invoice);
  if (!sourceSupplier || !sourceItems.length) return { invoice: { ...invoice, items: sourceItems }, sourceSupplier, sourceItems, rememberedItems: 0 };
  const refs = sourceItems.map(i => db.doc(`accountingInvoiceMemory/${itemKey(sourceSupplier, i)}`));
  const remembered = await db.getAll(...refs); let rememberedItems = 0;
  const items = sourceItems.map((item, i) => {
    const m = remembered[i].data();
    if (!m || typeof m.description !== "string" || typeof m.unit !== "string" || typeof m.packageSize !== "string" || !["product", "charge"].includes(m.kind)) return item;
    rememberedItems++;
    // Prices and quantities always come from THIS invoice, never from memory.
    return { ...item, description: m.description, unit: m.unit, packageSize: m.packageSize, kind: m.kind as "product" | "charge" };
  });
  return { invoice: { ...invoice, items }, sourceSupplier, sourceItems, rememberedItems };
}
/** Called only in the same transaction as a successfully reviewed posting. */
export function rememberInvoiceItems(tx: Transaction, db: Firestore, draft: InvoiceDraft, invoice: PurchaseInvoice, actorUid: string) {
  if (!draft.sourceSupplier || !draft.sourceItems?.length) return;
  const sources = new Map(draft.sourceItems.map(i => [i.sourceId, i]));
  const seen = new Set<string>();
  const corrections = new Map<string, Set<string>>();
  for (const item of invoice.items) {
    const source = item.sourceId && sources.get(item.sourceId); if (!source) continue;
    const id = itemKey(draft.sourceSupplier, source), values = corrections.get(id) || new Set<string>();
    values.add(JSON.stringify([item.description, item.unit, item.packageSize || "", item.kind || "product"])); corrections.set(id, values);
  }
  for (const item of invoice.items) {
    const source = item.sourceId && sources.get(item.sourceId);
    if (!source || !source.description || !item.description || !item.unit) continue;
    // Do not learn an ambiguous source linked to multiple edited rows.
    if (invoice.items.filter(i => i.sourceId === item.sourceId).length !== 1) continue;
    const id = itemKey(draft.sourceSupplier, source);
    if (seen.has(id) || corrections.get(id)?.size !== 1) continue; seen.add(id);
    tx.set(db.doc(`accountingInvoiceMemory/${id}`), { description: item.description, unit: item.unit, packageSize: item.packageSize || "", kind: item.kind || "product", supplier: draft.sourceSupplier, sourceDescription: source.description, productCode: source.productCode || "", updatedAt: Date.now(), updatedBy: actorUid, draftId: draft.id });
  }
}
