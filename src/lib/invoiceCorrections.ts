import type { Bill, LedgerEntry } from "./accounting";
import type { InvoiceItem, InvoiceRecordRef, PurchaseInvoice } from "./purchaseInvoice";

/** Only an inactive purchase can be replaced. Payment copies belong to their bill. */
export function canCorrectInvoice(sourceType: InvoiceRecordRef["sourceType"], record: LedgerEntry | Bill | undefined): boolean {
  if (!record?.invoice || !record.receiptUrl || record.replacedBy) return false;
  if (sourceType === "entry") {
    const entry = record as LedgerEntry;
    return entry.origin === "manual" && entry.kind === "expense" && !!entry.reversedBy && !entry.reversalOf;
  }
  const bill = record as Bill;
  return bill.direction === "payable" && !!bill.cancelledAt && bill.paidCents === 0;
}

const normalized = (value: string | undefined) => (value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const productKey = (item: InvoiceItem) => JSON.stringify([
  normalized(item.description), normalized(item.productCode), normalized(item.unit), normalized(item.packageSize), item.kind || "product",
]);

/** Preserve conversions only when the product and purchase presentation still
 * match unambiguously. Prices/quantities may change; row positions are not IDs. */
export function invoiceCorrectionLineMap(original: PurchaseInvoice, corrected: PurchaseInvoice): Map<number, number> {
  const oldKeys = original.items.map(productKey), newKeys = corrected.items.map(productKey);
  const result = new Map<number, number>();
  original.items.forEach((item, oldIndex) => {
    if (item.kind === "charge") return;
    const key = oldKeys[oldIndex];
    const candidates = corrected.items.map((next, index) => ({ next, index })).filter(({ index }) => newKeys[index] === key);
    const stable = item.sourceId && original.items.filter(i => i.sourceId === item.sourceId).length === 1
      ? candidates.filter(({ next }) => next.sourceId === item.sourceId) : [];
    const nextIndex = stable.length === 1 ? stable[0].index
      : oldKeys.filter(k => k === key).length === 1 && candidates.length === 1 ? candidates[0].index : undefined;
    if (nextIndex !== undefined && ![...result.values()].includes(nextIndex)) result.set(oldIndex, nextIndex);
  });
  return result;
}
