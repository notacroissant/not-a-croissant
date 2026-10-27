"use client";
import InvoiceReaderSettings from "./InvoiceReaderSettings";
import { invoiceMathErrors } from "@/lib/invoiceChecks";
import { parseUnitPriceCents, unitPriceDecimal } from "@/lib/invoicePrecision";
import { useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { uploadAccountingReceipt } from "@/lib/accountingReceiptClient";
import ReceiptLink from "./ReceiptLink";
import { useDialogBusy } from "./useDialogBusy";
import { ledgerToday, moneyCents, type AccountingData } from "@/lib/accounting";
import { blankInvoice, invoiceIdentity, invoiceWarnings, suggestedInvoiceCategory, validatePurchaseInvoice, type InvoiceDraft, type InvoiceRecordRef, type PurchaseInvoice } from "@/lib/purchaseInvoice";
import { canCorrectInvoice } from "@/lib/invoiceCorrections";
import { fmtCents } from "@/lib/format";
import styles from "./accounting.module.css";

const decimal = (n: number | null) => n === null ? "" : (n / 100).toFixed(2);
function editor(v: PurchaseInvoice) {
  return { supplier: v.supplier, number: v.number, date: v.date, dueDate: v.dueDate, currency: v.currency, total: decimal(v.totalCents), subtotal: decimal(v.subtotalCents), tax: decimal(v.taxCents), shipping: decimal(v.shippingCents), discount: decimal(v.discountCents), items: v.items.map(i => ({ sourceId: i.sourceId || "", productCode: i.productCode || "", packageSize: i.packageSize || "", kind: i.kind || "product", description: i.description, quantity: i.quantity === null ? "" : String(i.quantity), unit: i.unit, price: unitPriceDecimal(i.unitPriceCents), amount: decimal(i.amountCents) })) };
}
export function InvoiceItems({ invoice }: { invoice: PurchaseInvoice }) {
  return <details className={styles.details}><summary>Detalle de la factura · {invoice.items.length} líneas</summary><p>{invoice.supplier} · {invoice.number || "Sin número"} · {invoice.date}</p><div className={styles.tableWrap}><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Importe</th></tr></thead><tbody>{invoice.items.map((i, n) => <tr key={n}><td>{i.description}{i.packageSize && <small> · {i.packageSize}</small>}</td><td>{i.quantity ?? "—"} {i.unit}</td><td>{i.unitPriceCents === null ? "—" : `$${unitPriceDecimal(i.unitPriceCents)}`}</td><td>{i.amountCents === null ? "—" : fmtCents(i.amountCents)}</td></tr>)}</tbody></table></div><p>Subtotal: {invoice.subtotalCents === null ? "—" : fmtCents(invoice.subtotalCents)} · Impuestos: {invoice.taxCents === null ? "—" : fmtCents(invoice.taxCents)} · Envío: {invoice.shippingCents === null ? "—" : fmtCents(invoice.shippingCents)} · Descuento: {invoice.discountCents === null ? "—" : fmtCents(invoice.discountCents)}</p><strong>Total: {fmtCents(invoice.totalCents || 0)}</strong></details>;
}

export default function InvoiceCapture({ data, initialDraft, demo, run, onCorrect, onDone, onRefresh, onBusyChange }: { data: AccountingData; initialDraft?: InvoiceDraft; demo: boolean; run: (body: Record<string, unknown>) => Promise<boolean>; onCorrect?: (source: InvoiceRecordRef, duplicateDraftId?: string) => Promise<void>; onDone: () => void; onRefresh: () => void; onBusyChange?: (busy: boolean) => void }) {
  const { user } = useAuth();
  const markBusy = useDialogBusy(onBusyChange);
  const busyRef = useRef(false);
  const [draft, setDraft] = useState(initialDraft), [fields, setFields] = useState(() => editor(initialDraft?.invoice || blankInvoice()));
  const [busy, setBusyState] = useState(false), [progress, setProgress] = useState(""), [error, setError] = useState(""), [reviewed, setReviewed] = useState(false);
  const setBusy = (next: boolean) => { busyRef.current = next; markBusy("operation", next); setBusyState(next); };
  const [rememberItems, setRememberItems] = useState(true);
  const replacedEntry = initialDraft?.replacementOf?.sourceType === "entry" ? data.entries.find(e => e.id === initialDraft.replacementOf!.sourceId) : undefined;
  const replacedBill = initialDraft?.replacementOf?.sourceType === "bill" ? data.bills.find(b => b.id === initialDraft.replacementOf!.sourceId) : undefined;
  const [mode, setMode] = useState(replacedEntry ? "paid" : "payable"), [account, setAccount] = useState(replacedEntry?.lines.find(l => data.accounts.some(a => a.id === l.accountId && a.money))?.accountId || "bank"), [category, setCategory] = useState(replacedBill?.categoryId || replacedEntry?.lines.find(l => data.accounts.some(a => a.id === l.accountId && a.type === "expense"))?.accountId || (initialDraft ? suggestedInvoiceCategory(initialDraft.invoice) : "ingredients")), [paymentDate, setPaymentDate] = useState(replacedEntry?.date || ledgerToday());
  const change = (key: keyof Omit<typeof fields, "items">, value: string) => { setFields(f => ({ ...f, [key]: value })); setReviewed(false); };
  const invoice: PurchaseInvoice = { supplier: fields.supplier, number: fields.number, date: fields.date, dueDate: fields.dueDate, currency: fields.currency, totalCents: moneyCents(fields.total), subtotalCents: moneyCents(fields.subtotal), taxCents: moneyCents(fields.tax), shippingCents: moneyCents(fields.shipping), discountCents: moneyCents(fields.discount), items: fields.items.map(i => ({ ...(i.sourceId ? { sourceId: i.sourceId } : {}), productCode: i.productCode, packageSize: i.packageSize, kind: i.kind, description: i.description, quantity: i.quantity.trim() ? Number(i.quantity) : null, unit: i.unit, unitPriceCents: parseUnitPriceCents(i.price), amountCents: moneyCents(i.amount) })) };
  const warnings = invoiceWarnings(invoice), mathErrors = invoiceMathErrors(invoice);
  const duplicate = !!draft?.duplicateId && (draft.duplicateKind !== "number" || invoiceIdentity(invoice) === invoiceIdentity(draft.invoice));
  const duplicateEntry = data.entries.find(e => e.id === draft?.duplicateId), duplicateBill = data.bills.find(b => b.id === draft?.duplicateId);
  const correctableDuplicate: InvoiceRecordRef | null = canCorrectInvoice("entry", duplicateEntry) ? { sourceType: "entry", sourceId: duplicateEntry!.id } : canCorrectInvoice("bill", duplicateBill) ? { sourceType: "bill", sourceId: duplicateBill!.id } : null;
  async function scan(id: string, storagePath: string, retry = false) {
    if (!user || demo) throw new Error("Inicia sesión en tu panel para leer una factura real.");
    const res = await fetch("/api/admin/accounting/invoices", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ id, storagePath, retry }) });
    const next = await res.json(); if (!res.ok) throw new Error(next.error || "No se pudo leer la factura.");
    const d = next as InvoiceDraft; setDraft(d); setFields(editor(d.invoice)); setCategory(suggestedInvoiceCategory(d.invoice)); setReviewed(false); onRefresh();
  }
  async function takeFile(file?: File) {
    if (!file || busyRef.current || demo) return;
    setBusy(true); setError(""); setProgress("Subiendo el original…");
    const id = crypto.randomUUID();
    try {
      if (!user) throw new Error("Inicia sesión en tu panel para subir la factura.");
      const { storagePath } = await uploadAccountingReceipt(file, await user.getIdToken(), "invoice", id);
      // Keep the identity so a lost response can retry the same upload.
      setDraft({ id, storagePath, receiptUrl: "", sha256: "", createdAt: Date.now(), status: "reading", invoice: blankInvoice(), warnings: [] });
      setProgress("Leyendo proveedor, importes y productos…"); await scan(id, storagePath);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo subir la factura."); }
    finally { setBusy(false); setProgress(""); }
  }
  async function retry() {
    if (!draft || busyRef.current) return;
    if (draft.status === "review" && !window.confirm("Se reemplazarán tus cambios con una nueva lectura del original. Si usas Document AI, esta lectura tiene coste. ¿Continuar?")) return;
    setBusy(true); setError(""); setProgress("Volviendo a leer el original…");
    try { await scan(draft.id, draft.storagePath, true); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo leer."); } finally { setBusy(false); setProgress(""); }
  }
  if (!draft) return <div className={styles.form}>{!demo && <InvoiceReaderSettings />}<p>Fotografía la factura completa o selecciona un archivo. El original se adjunta y se rellenan los datos que se puedan leer.</p><div className={styles.twoFields}><label>Tomar foto<input type="file" accept="image/*" capture="environment" disabled={busy || demo} onChange={e => void takeFile(e.target.files?.[0])} /></label><label>Foto o PDF<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy || demo} onChange={e => void takeFile(e.target.files?.[0])} /></label></div><p className={styles.caption}>Una factura por archivo · hasta 10 MB · PDF de hasta 5 páginas para lectura automática. Puedes completar cualquier dato que no se detecte.</p>{progress && <p role="status">{progress}</p>}{error && <p role="alert" className={styles.warning}>{error}</p>}{demo && <p>Abre la factura de ejemplo en Resumen para probar la revisión.</p>}</div>;
  return <form className={styles.form} onSubmit={async e => {
    e.preventDefault(); if (busyRef.current || !reviewed || duplicate) return;
    const badPrice = fields.items.findIndex(i => i.price.trim() && parseUnitPriceCents(i.price) === null);
    if (badPrice >= 0) { setError(`Revisa el precio unitario de la línea ${badPrice + 1}: usa punto decimal y hasta seis decimales, sin valores negativos.`); return; }
    if ([fields.total, fields.subtotal, fields.tax, fields.shipping, fields.discount, ...fields.items.map(i => i.amount)].some(s => s.trim() && moneyCents(s) === null)) { setError("Revisa los importes de línea y los totales: usa punto decimal y hasta dos decimales. Los precios unitarios admiten hasta seis."); return; }
    if (mathErrors.length) { setError(mathErrors.join(" ")); return; }
    try { validatePurchaseInvoice(invoice); } catch (e) { setError((e as Error).message); return; }
    setBusy(true); setError("");
    try { if (await run({ action: "invoice", draftId: draft.id, invoice, categoryId: category, accountId: account, mode, paymentDate, reviewed, rememberItems })) onDone(); }
    finally { setBusy(false); }
  }}><fieldset disabled={busy}>
    {demo && <p className={styles.demo}>Factura ficticia para probar la revisión. No se guarda en las cuentas del negocio.</p>}
    <div className={styles.toolbar}>{draft.receiptUrl && <ReceiptLink url={draft.receiptUrl}>Descargar original</ReceiptLink>}<span className={styles.badge}>{draft.status === "reading" ? "Lectura en curso" : "Por revisar"}</span></div>
    {!demo && !draft.replacementOf && <InvoiceReaderSettings />}
    {draft.replacementOf && <p className={styles.warning}>Estás corrigiendo una factura anulada. Se conserva el original y se registra una sola compra vigente. Los vínculos de ingredientes y envases se conservan si el producto y su presentación no cambian; revisa los costos de las líneas modificadas.</p>}
    {draft.reader && <p className={styles.caption}>{draft.reader === "document_ai" ? "Lectura especializada · Document AI" : "Lectura básica"}{draft.rememberedItems ? ` · ${draft.rememberedItems} productos reconocidos de compras anteriores` : ""}</p>}
    {!!draft.reviewNotes?.length && <div className={styles.warning}><strong>Revisión de la lectura</strong><ul>{draft.reviewNotes.map((note, i) => <li key={i}>{note}</li>)}</ul></div>}
    {progress && <p role="status">{progress}</p>}
    {(error || draft.error) && <p role="alert" className={styles.warning}>{error || draft.error}</p>}
    {!draft.replacementOf && (draft.status === "reading" || draft.status === "failed" || (draft.status === "review" && !duplicate)) && <button type="button" className="btn" disabled={busy || demo} onClick={() => void retry()}>{draft.status === "reading" ? "Actualizar lectura" : "Reintentar lectura"}</button>}
    {duplicate && <p role="alert" className={styles.warning}>{draft.duplicateKind === "number" ? "Ya existe una factura con ese proveedor y número. Comprueba esos datos con el original y corrige cualquier error de lectura." : "Este archivo ya está registrado. Revisa el libro o las cuentas pendientes; no se volverá a cargar."}</p>}
    {duplicate && correctableDuplicate && onCorrect && <div><p>La factura anterior está anulada. Puedes preparar su corrección usando el original archivado.</p><button type="button" className="btn" disabled={busy || demo} onClick={async () => { if (busyRef.current) return; setBusy(true); try { await onCorrect(correctableDuplicate, draft.id); } finally { setBusy(false); } }}>Registrar factura corregida</button></div>}
    <p className={styles.caption}>Revisa los datos con el original. Las fechas numéricas se leen como mes/día/año; el estado de pago lo eliges tú.</p>
    <label>Proveedor<input value={fields.supplier} onChange={e => change("supplier", e.target.value)} required maxLength={120} /></label>
    <label>Número de factura o recibo<input value={fields.number} onChange={e => change("number", e.target.value)} maxLength={100} /></label>
    <div className={styles.twoFields}><label>Fecha de factura<input type="date" value={fields.date} max={ledgerToday()} onChange={e => change("date", e.target.value)} required /></label><label>Moneda<select value={fields.currency} onChange={e => change("currency", e.target.value)}>{fields.currency !== "USD" && <option>{fields.currency}</option>}<option value="USD">USD</option></select></label></div>
    <details className={styles.details} open><summary>Productos y recargos · {fields.items.length}</summary><p className={styles.caption}>Conservamos cantidades y precios para consultar esta compra. No modifica automáticamente las existencias.</p><p className={styles.caption}>Precio unitario: hasta 6 decimales (ej. 0.034567). Se conserva sin redondear; el importe de línea y los totales se expresan en centavos, con hasta 2 decimales.</p>{fields.items.map((item, i) => <div className={styles.invoiceItem} key={i}><strong>Línea {i + 1}</strong><label>Tipo<select value={item.kind} onChange={e => { const kind = e.target.value as "product" | "charge"; setFields(prev => ({ ...prev, items: prev.items.map((row, n) => n === i ? { ...row, kind } : row) })); setReviewed(false); }}><option value="product">Producto</option><option value="charge">Recargo</option></select></label>{([{ key: "description", label: "Producto", decimal: false }, { key: "quantity", label: "Cantidad", decimal: true }, { key: "unit", label: "Unidad (bolsa, caja…)", decimal: false }, { key: "packageSize", label: "Contenido por unidad (ej. 50 lb)", decimal: false }, { key: "productCode", label: "Código del proveedor", decimal: false }, { key: "price", label: "Precio unitario · USD", decimal: true }, { key: "amount", label: "Importe de línea · USD", decimal: true }] as const).map(f => <label key={f.key}>{f.label}<input value={item[f.key]} inputMode={f.decimal ? "decimal" : "text"} maxLength={f.key === "description" ? 180 : 30} onChange={e => { setFields(prev => ({ ...prev, items: prev.items.map((row, n) => n === i ? { ...row, [f.key]: e.target.value } : row) })); setReviewed(false); }} /></label>)}<button type="button" className={styles.link} onClick={() => { setFields(f => ({ ...f, items: f.items.filter((_, n) => n !== i) })); setReviewed(false); }}>Quitar producto {i + 1}</button></div>)}<button type="button" className="btn" disabled={fields.items.length >= 150} onClick={() => { setFields(f => ({ ...f, items: [...f.items, { sourceId: "", productCode: "", packageSize: "", kind: "product", description: "", quantity: "", unit: "", price: "", amount: "" }] })); setReviewed(false); }}>+ Añadir producto</button></details>
    <div className={styles.twoFields}>{([{ key: "subtotal", label: "Subtotal · USD" }, { key: "tax", label: "Impuestos · USD" }, { key: "shipping", label: "Envío · USD" }, { key: "discount", label: "Descuento · USD" }] as const).map(f => <label key={f.key}>{f.label}<input inputMode="decimal" value={fields[f.key]} onChange={e => change(f.key, e.target.value)} /></label>)}</div>
    <label>Total de la factura · USD<input inputMode="decimal" value={fields.total} onChange={e => change("total", e.target.value)} required /></label>
    <label>Categoría del gasto<select value={category} onChange={e => { setCategory(e.target.value); setReviewed(false); }}>{data.accounts.filter(a => a.type === "expense" && !a.archived).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Estado de esta factura<select value={mode} onChange={e => { setMode(e.target.value); setReviewed(false); }}><option value="payable">Por pagar</option><option value="paid">Ya pagada</option></select></label>
    {mode === "payable" ? <label>Fecha de vencimiento<input type="date" value={fields.dueDate} min={fields.date} onChange={e => change("dueDate", e.target.value)} required /></label> : <div className={styles.twoFields}><label>Cuenta utilizada<select value={account} onChange={e => setAccount(e.target.value)}>{data.accounts.filter(a => a.money && !a.archived).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Fecha del pago<input type="date" value={paymentDate} min={fields.date > data.config.startDate ? fields.date : data.config.startDate} max={ledgerToday()} onChange={e => setPaymentDate(e.target.value)} required /></label></div>}
    {warnings.length > 0 && <div className={styles.warning}><strong>Por comprobar</strong><ul>{warnings.map(w => <li key={w}>{w}</li>)}</ul></div>}
    {mathErrors.length > 0 && <div role="alert" className={styles.warning}><strong>Corrige los importes antes de guardar</strong><ul>{mathErrors.map(w => <li key={w}>{w}</li>)}</ul></div>}
    <label className={styles.check}><input type="checkbox" checked={rememberItems} onChange={e => setRememberItems(e.target.checked)} />Recordar los nombres, unidades y presentaciones confirmados de este proveedor. Las cantidades y precios se leerán de cada factura.</label>
    <label className={styles.check}><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} required />Revisé los datos contra el original</label>
    <button className="btn btn-primary" disabled={busy || !reviewed || mathErrors.length > 0 || duplicate || !draft.receiptUrl || draft.status === "reading"}>{busy ? progress || "Guardando…" : mode === "paid" ? "Guardar gasto pagado" : "Guardar factura por pagar"}</button>
    <button type="button" className={styles.link} disabled={busy || draft.status === "reading"} onClick={async () => { if (busyRef.current) return; setBusy(true); try { if (await run({ action: "dismiss-invoice", draftId: draft.id })) onDone(); } finally { setBusy(false); } }}>Descartar este borrador</button>
    <p className={styles.caption}>El original y el detalle se conservan con la factura. Guardar no realiza pagos ni transferencias.</p>
  </fieldset></form>;
}
