import { expenseCategory, moneyCents, validLedgerDate } from "./accounting";
import { invoiceLineCents, parseUnitPriceCents, validUnitPriceCents } from "./invoicePrecision";

// Only unitPriceCents may contain fractional cents, to four places (six in USD).
export interface InvoiceItem { description: string; quantity: number | null; unit: string; unitPriceCents: number | null; amountCents: number | null; sourceId?: string; productCode?: string; packageSize?: string; kind?: "product" | "charge" }
export interface PurchaseInvoice {
  supplier: string; number: string; date: string; dueDate: string; currency: string;
  subtotalCents: number | null; taxCents: number | null; shippingCents: number | null;
  discountCents: number | null; totalCents: number | null; items: InvoiceItem[];
}
export interface InvoiceRecordRef { sourceType: "entry" | "bill"; sourceId: string }
export interface InvoiceRecordHistory {
  invoiceDraftId?: string;
  replacementOf?: InvoiceRecordRef;
  replacedBy?: InvoiceRecordRef;
  correctionDraftId?: string;
}
export interface InvoiceDraft {
  id: string; status: "reading" | "review" | "failed" | "posted" | "dismissed";
  receiptUrl: string; storagePath: string; sha256: string; createdAt: number;
  invoice: PurchaseInvoice; warnings: string[]; error?: string | null;
  duplicateId?: string | null; duplicateKind?: "file" | "number"; postedId?: string; leaseUntil?: number;
  reader?: "vision" | "document_ai"; reviewNotes?: string[]; sourceSupplier?: string; rememberedItems?: number;
  sourceItems?: InvoiceItem[];
  replacementOf?: InvoiceRecordRef;
  originalDraftId?: string;
}
export const blankInvoice = (): PurchaseInvoice => ({ supplier: "", number: "", date: "", dueDate: "", currency: "USD", subtotalCents: null, taxCents: null, shippingCents: null, discountCents: null, totalCents: null, items: [] });
export const invoiceNameKey = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function invoiceIdentity(invoice: PurchaseInvoice) { return invoice.number.trim() ? `${invoiceNameKey(invoice.supplier)}:${invoiceNameKey(invoice.number)}` : null; }
const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const cents = (n: unknown, signed = false) => n === null || n === undefined ? null : typeof n === "number" && Number.isSafeInteger(n) && Math.abs(n) <= 1_000_000_000 && (signed || n >= 0) ? n : (() => { throw new Error("Hay un importe inválido en la factura."); })();
function unitCents(n: unknown): number | null {
  if (n === null || n === undefined) return null;
  if (!validUnitPriceCents(n)) throw new Error("Revisa el precio unitario: admite hasta seis decimales en USD y no puede ser negativo.");
  return n;
}
export function validatePurchaseInvoice(raw: unknown): PurchaseInvoice {
  if (!raw || typeof raw !== "object") throw new Error("Revisa los datos de la factura.");
  const v = raw as Record<string, unknown>;
  const invoice: PurchaseInvoice = { supplier: text(v.supplier, 120), number: text(v.number, 100), date: text(v.date, 10), dueDate: text(v.dueDate, 10), currency: text(v.currency, 3), subtotalCents: cents(v.subtotalCents), taxCents: cents(v.taxCents), shippingCents: cents(v.shippingCents), discountCents: cents(v.discountCents), totalCents: cents(v.totalCents), items: [] };
  if (!invoice.supplier || !invoiceNameKey(invoice.supplier) || !validLedgerDate(invoice.date) || !invoice.totalCents || invoice.totalCents < 0) throw new Error("Completa proveedor, fecha e importe total de la factura.");
  if (invoice.currency !== "USD") throw new Error("Este libro admite facturas en USD. Revisa la moneda; no se convierte automáticamente.");
  if (invoice.dueDate && (!validLedgerDate(invoice.dueDate) || invoice.dueDate < invoice.date)) throw new Error("Revisa la fecha de vencimiento.");
  if (invoice.number && !invoiceNameKey(invoice.number)) throw new Error("Revisa el número de factura.");
  if (!Array.isArray(v.items) || v.items.length > 150) throw new Error("La factura admite hasta 150 líneas de productos.");
  invoice.items = v.items.map((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new Error("Producto inválido.");
    const item = raw as Record<string, unknown>, quantity = item.quantity;
    if (quantity !== null && (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000)) throw new Error("Revisa la cantidad del producto.");
    const description = text(item.description, 180); if (!description) throw new Error("Cada producto necesita una descripción.");
    if (item.kind !== undefined && !["product", "charge"].includes(String(item.kind))) throw new Error("Revisa el tipo de línea.");
    return { description, quantity: quantity as number | null, unit: text(item.unit, 30), unitPriceCents: unitCents(item.unitPriceCents), amountCents: cents(item.amountCents, true),
      ...(item.sourceId ? { sourceId: text(item.sourceId, 64) } : {}), ...(item.productCode ? { productCode: text(item.productCode, 80) } : {}),
      ...(item.packageSize ? { packageSize: text(item.packageSize, 60) } : {}), ...(item.kind ? { kind: item.kind as "product" | "charge" } : {}) };
  });
  return invoice;
}
export function invoiceWarnings(v: PurchaseInvoice): string[] {
  const warnings: string[] = [];
  if (!v.supplier) warnings.push("Falta el proveedor.");
  if (!validLedgerDate(v.date)) warnings.push("Falta una fecha válida de factura.");
  if (!v.number) warnings.push("No se detectó el número de factura o recibo.");
  if (!v.totalCents || v.totalCents < 0) warnings.push("Falta el total de la factura.");
  if (v.currency !== "USD") warnings.push("La moneda detectada no es USD. Comprueba el original.");
  if (!v.items.length) warnings.push("No se pudieron separar los productos. Puedes añadirlos o guardar únicamente los datos principales.");
  const allAmounts = v.items.length > 0 && v.items.every(i => i.amountCents !== null);
  const sum = v.items.reduce((s, i) => s + (i.amountCents ?? 0), 0);
  if (v.items.some(i => i.amountCents === null || (i.kind !== "charge" && (i.quantity === null || i.unitPriceCents === null)))) warnings.push("Algunos productos necesitan revisar cantidad, precio o importe.");
  if (v.items.some(i => { const expected = invoiceLineCents(i.quantity, i.unitPriceCents); return expected !== null && i.amountCents !== null && Math.abs(expected - i.amountCents) > 1; })) warnings.push("Hay cantidades y precios que no explican el importe de su línea. Comprueba descuentos y presentaciones.");
  if (allAmounts && v.subtotalCents !== null && sum !== v.subtotalCents) warnings.push("La suma de productos no coincide con el subtotal. Revisa si faltan líneas o descuentos.");
  if (v.subtotalCents !== null && v.totalCents !== null && v.subtotalCents + (v.taxCents ?? 0) + (v.shippingCents ?? 0) - (v.discountCents ?? 0) !== v.totalCents) warnings.push("Subtotal, impuestos, envío y descuentos no coinciden con el total.");
  if (allAmounts && v.subtotalCents === null && v.totalCents !== null && sum + (v.taxCents ?? 0) + (v.shippingCents ?? 0) - (v.discountCents ?? 0) !== v.totalCents) warnings.push("El detalle leído no explica el total. Comprueba todas las páginas del original.");
  return warnings;
}
export function suggestedInvoiceCategory(v: PurchaseInvoice) {
  const description = v.items.map(i => i.description).join(" ");
  if (/\b(?:flour|butter|milk|sugar|eggs?|yeast|cream|chocolate|harina|mantequilla|leche|az[uú]car|huevos?|levadura)\b/i.test(description)) return "ingredients";
  return expenseCategory({ category: description });
}

// Label-based extraction keeps ambiguous fields blank. Never infer payment from
// an invoice's total, bank instructions or an OCR word such as "paid".
const MONEY = /(?<![\d.])-?\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2,6}(?![\d.])/g;
function amounts(line: string) { return [...line.matchAll(MONEY)].map(m => ({ raw: m[0], index: m.index!, cents: moneyCents(m[0]) })); }
function readDate(s: string): string {
  const iso = s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  const us = s.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  const named = s.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/i);
  const d = iso ? `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}` : us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : named ? `${named[3]}-${String(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(named[1].slice(0, 3).toLowerCase()) + 1).padStart(2, "0")}-${named[2].padStart(2, "0")}` : "";
  return validLedgerDate(d) ? d : "";
}
export function parsePurchaseInvoice(ocr: string): PurchaseInvoice {
  const v = blankInvoice(), lines = ocr.replace(/\r/g, "").split("\n").map(s => s.trim()).filter(Boolean);
  const labeled = (re: RegExp) => lines.find(s => re.test(s));
  const supplier = labeled(/^(?:vendor|supplier|proveedor)\s*[:：]/i);
  v.supplier = (supplier?.replace(/^[^:：]+[:：]\s*/, "") || lines.slice(0, 5).find(s => /[a-zá-ú]/i.test(s) && !/invoice|factura|receipt|recibo|date|fecha|\d{3}|www\.|@|bill to|ship to|not a croissant/i.test(s)) || "").slice(0, 120);
  const number = labeled(/(?:invoice|factura|receipt|recibo)\s*(?:number|no\.?|n[uú]mero|num\.?|#|n[º°])\s*[:#：]?\s*\S+/i);
  v.number = number?.match(/(?:invoice|factura|receipt|recibo)\s*(?:number|no\.?|n[uú]mero|num\.?|#|n[º°])\s*[:#：]?\s*([A-Z0-9][A-Z0-9./_-]*)/i)?.[1] || "";
  v.date = readDate(labeled(/^(?:(?:invoice|receipt|factura)\s+)?(?:date|fecha)\b/i) || lines.find(s => !!readDate(s) && !/due|venc/i.test(s)) || "");
  v.dueDate = readDate(labeled(/due\s*date|vencimiento/i) || "");
  v.currency = /\b(?:EUR|CAD|GBP|MXN|ARS)\b|[€£]/i.test(ocr) ? (ocr.match(/\b(?:EUR|CAD|GBP|MXN|ARS)\b/i)?.[0].toUpperCase() || "???") : "USD";
  const excluded = /\b(?:total|tax|iva|impuesto|balance|saldo|amount due|paid|payment|cash|change|tender|visa|mastercard|discount|descuento|shipping|freight|env[ií]o|invoice|factura|receipt|recibo|phone|tel|date|fecha|account|cuenta|tip|propina)\b/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], nums = amounts(line), last = nums.at(-1)?.cents ?? null;
    const labelAmount = last ?? (/^(?:-?\$?\s*[\d,.]+)$/.test(lines[i + 1] || "") ? amounts(lines[i + 1]).at(-1)?.cents ?? null : null);
    if (/^(?:sub\s*total|subtotal)\b/i.test(line)) v.subtotalCents = labelAmount;
    else if (/^(?:(?:sales|total)\s+)?(?:tax|iva|impuestos?)\b/i.test(line)) v.taxCents = labelAmount;
    else if (/^(?:shipping|freight|env[ií]o)\b/i.test(line)) v.shippingCents = labelAmount;
    else if (/^(?:discount|descuento)\b/i.test(line)) v.discountCents = labelAmount === null ? null : Math.abs(labelAmount);
    else if (/^(?:(?:grand|invoice|amount|receipt)\s+)?total\b|^importe\s+total\b/i.test(line) && !/total\s+(?:items|quantity|qty|tax|paid|payments|ahorr|savings)/i.test(line)) v.totalCents = labelAmount;
    else if (!excluded.test(line) && nums.length && last !== null && /[a-zá-ú]/i.test(line) && v.items.length < 150) {
      const first = nums.length >= 2 ? nums.at(-2)! : nums[0]; let description = line.slice(0, first.index).trim(), quantity: number | null = null, unit = "";
      const leading = description.match(/^(\d{1,4}(?:\.\d{1,3})?)\s+(?:(ea|each|cs|case|lb|kg|oz|box|pack|ud|uds)\s+)?(.+)$/i);
      const trailing = description.match(/^(.+?)\s+(\d{1,4}(?:\.\d{1,3})?)\s*(ea|each|cs|case|lb|kg|oz|box|pack|ud|uds)?$/i);
      if (nums.length >= 2 && leading) { quantity = Number(leading[1]); unit = leading[2] || ""; description = leading[3]; }
      else if (nums.length >= 2 && trailing) { quantity = Number(trailing[2]); unit = trailing[3] || ""; description = trailing[1]; }
      if (description && description.length > 1) v.items.push({ description: description.slice(0, 180), quantity: quantity && quantity > 0 ? quantity : null, unit, unitPriceCents: nums.length >= 2 ? parseUnitPriceCents(first.raw) : null, amountCents: last });
    }
  }
  return v;
}
