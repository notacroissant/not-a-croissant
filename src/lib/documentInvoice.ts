import { blankInvoice, type PurchaseInvoice } from "./purchaseInvoice";
import { moneyCents, validLedgerDate } from "./accounting";
import { parseUnitPriceCents, validUnitPriceCents } from "./invoicePrecision";

interface Entity { type?: string; mentionText?: string; confidence?: number; properties?: Entity[]; normalizedValue?: { text?: string; floatValue?: number; integerValue?: string | number; moneyValue?: { currencyCode?: string; units?: string | number; nanos?: number }; dateValue?: { year?: number; month?: number; day?: number } } }
export interface InvoiceDocument { entities?: Entity[]; pages?: unknown[]; error?: { code?: number } }
const safeText = (e?: Entity, max = 180) => (typeof e?.mentionText === "string" ? e.mentionText.trim().slice(0, max) : "");
function number(e?: Entity): number | null {
  const n = e?.normalizedValue, raw = n?.floatValue ?? n?.integerValue ?? safeText(e).replace(/,/g, "");
  if (raw === "" || raw === undefined || raw === null) return null;
  const value = Number(raw); return Number.isFinite(value) && value > 0 && value <= 1_000_000 ? value : null;
}
function money(e?: Entity, unitPrice = false): number | null {
  const m = e?.normalizedValue?.moneyValue;
  if (m) {
    const units = Number(m.units ?? 0), nanos = m.nanos ?? 0;
    if (unitPrice) {
      // Parse in integer millionths of USD, without first rounding to cents.
      if (!Number.isSafeInteger(units) || units < 0 || !Number.isInteger(nanos) || nanos < 0 || nanos >= 1_000_000_000 || nanos % 1000 !== 0) return null;
      const micros = units * 1_000_000 + nanos / 1000;
      const result = micros / 10_000;
      return Number.isSafeInteger(micros) && validUnitPriceCents(result) ? result : null;
    }
    const result = Math.round(units * 100 + nanos / 10_000_000);
    return Number.isSafeInteger(units) && Number.isInteger(nanos) && Math.abs(nanos) < 1_000_000_000 && Number.isSafeInteger(result) && Math.abs(result) <= 1_000_000_000 ? result : null;
  }
  const raw = typeof e?.normalizedValue?.text === "string" ? e.normalizedValue.text : safeText(e) || (unitPrice && e?.normalizedValue?.floatValue !== undefined ? String(e.normalizedValue.floatValue) : "");
  if (!raw) return null;
  const parsed = unitPrice ? parseUnitPriceCents(raw) : moneyCents(raw); return parsed !== null && Math.abs(parsed) <= 1_000_000_000 ? parsed : null;
}
function date(e?: Entity) {
  const d = e?.normalizedValue?.dateValue;
  const value = d ? `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}` : e?.normalizedValue?.text || safeText(e);
  return validLedgerDate(value) ? value : "";
}
export function parseDocumentInvoice(document: InvoiceDocument): { invoice: PurchaseInvoice; notes: string[] } {
  if (!Array.isArray(document.entities) || document.entities.length > 2000) throw new Error("Invalid document response");
  const invoice = blankInvoice(), notes: string[] = [], entities = document.entities;
  const take = (list: Entity[], type: string, label: string) => {
    const matches = list.filter(e => e?.type === type), e = matches[0];
    if (matches.length > 1) notes.push(`Hay varios valores para ${label}; comprueba el original.`);
    if (e && (typeof e.confidence !== "number" || !Number.isFinite(e.confidence) || e.confidence < .85)) notes.push(`Lectura dudosa: ${label}.`);
    const nanos = e?.normalizedValue?.moneyValue?.nanos;
    if (typeof nanos === "number") {
      if (type === "line_item/unit_price") {
        if (nanos % 1000 !== 0) notes.push(`El valor de ${label} supera seis decimales; introduce el precio confirmado con el proveedor.`);
      } else if (nanos % 10_000_000 !== 0) notes.push(`El valor de ${label} tiene más de dos decimales; comprueba el redondeo.`);
    }
    return e;
  };
  const header = (type: string, label: string) => take(entities, type, label);
  invoice.supplier = safeText(header("supplier_name", "proveedor"), 120);
  invoice.number = safeText(header("invoice_id", "número de factura"), 100);
  invoice.date = date(header("invoice_date", "fecha")); invoice.dueDate = date(header("due_date", "vencimiento"));
  const currency = header("currency", "moneda"), total = header("total_amount", "total");
  const currencyCode = currency?.normalizedValue?.text || safeText(currency) || total?.normalizedValue?.moneyValue?.currencyCode || "";
  invoice.currency = /^[A-Z]{3}$/.test(currencyCode) ? currencyCode : "???";
  if (invoice.currency === "???") notes.push("Confirma la moneda; no se pudo identificar.");
  invoice.totalCents = money(total); invoice.subtotalCents = money(header("net_amount", "subtotal"));
  invoice.taxCents = money(header("total_tax_amount", "impuestos")); invoice.shippingCents = money(header("freight_amount", "envío"));
  const lines = entities.filter(e => e?.type === "line_item");
  if (lines.length > 150) throw new Error("Too many invoice lines");
  invoice.items = lines.map((line, index) => {
    const p = Array.isArray(line.properties) ? line.properties : [], field = (type: string, label: string) => take(p, `line_item/${type}`, `${label} de la línea ${index + 1}`);
    const description = safeText(field("description", "descripción"));
    const unit = safeText(field("unit", "unidad"), 30);
    const packageSize = `${description} ${unit}`.match(/\b\d+(?:[.,]\d+)?\s*(?:lb|lbs|kg|oz|gal|ml|liters?|litros?|g)\b/i)?.[0] || "";
    const charge = /\b(?:fuel\s+surcharge|delivery\s+fee|freight|shipping|recargo|env[ií]o)\b/i.test(description);
    if (!description) notes.push(`Falta la descripción de la línea ${index + 1}.`);
    return { description, quantity: number(field("quantity", "cantidad")), unit, unitPriceCents: money(field("unit_price", "precio unitario"), true), amountCents: money(field("amount", "importe")), productCode: safeText(field("product_code", "código"), 80), packageSize, kind: charge ? "charge" as const : "product" as const };
  });
  if (invoice.shippingCents !== null && invoice.items.some(i => i.kind === "charge")) notes.push("Comprueba si el envío ya está incluido en una línea de recargo; evita contarlo dos veces.");
  return { invoice, notes: [...new Set(notes)].slice(0, 200) };
}
