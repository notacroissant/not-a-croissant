"use client";
import { useState } from "react";
import { fmtCents, formatOrderDate } from "@/lib/format";
import { formatPhoneDisplay } from "@/lib/phone";
import { zelleNeedsReview } from "@/lib/zelleReview";
import type { Order } from "@/lib/types";
import HelpTip from "@/components/ui/HelpTip";
import ComprobanteZelle from "./ComprobanteZelle";
const PAY_LABEL: Record<string, string> = { card: "Tarjeta", apple: "Apple Pay", google: "Google Pay", cash: "Efectivo", other: "Otro" };

export default function PendingPayments({ orders, onVerify, onOpen }: { orders: Order[]; onVerify: (o: Order) => Promise<void>; onOpen: (o: Order) => void }) {
  const [queue, setQueue] = useState("zelle");
  const [search, setSearch] = useState("");
  const zelle = orders.filter(o => o.paymentMethod === "zelle" && o.paymentStatus === "pending");
  const invoices = orders.filter(o => o.stripeInvoiceId && o.stripeInvoiceStatus !== "void" && (o.paymentStatus !== "paid" || o.stripeInvoiceSyncReview));
  const other = orders.filter(o => o.paymentStatus !== "paid" && o.paymentMethod !== "zelle" && (!o.stripeInvoiceId || o.stripeInvoiceStatus === "void"));
  const queues = [
    { key: "zelle", label: "Zelle con recibo", rows: zelle.filter(o => o.zelleProofUrl) },
    { key: "review", label: "Revisar recibos", rows: zelle.filter(zelleNeedsReview) },
    { key: "missing", label: "Zelle sin recibo", rows: zelle.filter(o => !o.zelleProofUrl) },
    { key: "invoices", label: "Facturas Stripe", rows: invoices },
    { key: "other", label: "Otros pendientes", rows: other },
  ];
  const queryText = search.trim().toLowerCase();
  const rows = (queues.find(q => q.key === queue)?.rows ?? []).filter(o => `${o.orderNum} ${o.customerName} ${o.customerEmail}`.toLowerCase().includes(queryText));
  return <>
    <div className="payment-queues" role="group" aria-label="Tipo de pago pendiente">{queues.map(q => <button type="button" key={q.key} aria-pressed={queue === q.key} onClick={() => setQueue(q.key)}>{q.label} · {q.rows.length}</button>)}</div>
    <input type="search" className="field" aria-label="Buscar pago" placeholder="Nº de pedido, nombre o email" value={search} onChange={e => setSearch(e.target.value)} />
    {queue === "review" && <p style={{ fontSize: 13, margin: 0 }}>Estos avisos requieren revisión; no demuestran por sí solos que un recibo sea falso.</p>}
    {queue === "invoices" && <p style={{ fontSize: 13, margin: 0 }}>El estado se comprueba directamente en Stripe. Si hay una diferencia, abre el pedido para revisarla.</p>}
    {!rows.length && <div className="card" style={{ padding: 24 }}>No hay pagos en esta vista{queryText ? " para esa búsqueda" : ""}.</div>}
    {rows.map(o => queue === "invoices" || queue === "other" ? <article key={o.id} className="card payment-invoice"><div><strong>{o.orderNum} · {o.customerName}</strong><p>{fmtCents(o.balanceDueCents || o.totalCents)} · {o.stripeInvoiceId ? o.stripeInvoiceStatus === "paid" ? "Stripe informa pagada · revisar pedido" : "Factura pendiente" : PAY_LABEL[o.paymentMethod] || "Pago pendiente"}</p>{o.stripeInvoiceSyncReview && <p className="zelle-review-alert">{o.stripeInvoiceSyncReview}</p>}</div><button className="btn btn-primary" onClick={() => onOpen(o)}>Ver pedido →</button></article> : <div key={o.id}><button className="btn" style={{ width: "100%", marginBottom: 8 }} onClick={() => onOpen(o)}>Abrir pedido {o.orderNum} →</button><ZelleVerifyCard order={o} onVerify={() => onVerify(o)} /></div>)}
  </>;
}

export function ZelleVerifyCard({ order: o, onVerify }: { order: Order; onVerify: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const noProof = !o.zelleProofUrl;
  const needsReview = zelleNeedsReview(o);
  async function go() {
    if (
      (noProof || needsReview) &&
      !confirm(
        `${noProof ? "Este pedido no tiene comprobante." : "Este comprobante tiene avisos que requieren revisión."}\n\nConfirma sólo si viste en tu banco el ingreso correspondiente al pedido ${o.orderNum}, por ${fmtCents(o.totalCents)} más la propina que corresponda. Revisa que esa transferencia no cubra ya otro pedido.\n\n¿Confirmar el ingreso comprobado en el banco?`
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onVerify();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo confirmar el pago.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card" style={{ padding: "14px 16px", flex: "none", borderLeft: "4px solid var(--gold)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
          {o.orderNum} · {o.customerName}
          {o.source === "manual" && (
            <span style={{ marginLeft: 6, background: "var(--cream-alt)", color: "var(--terracotta)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 6px", borderRadius: 999, verticalAlign: "middle" }}>MANUAL</span>
          )}
        </div>
        <div style={{ fontWeight: 700, color: "var(--terracotta)" }}>{fmtCents(o.totalCents)}</div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-faint)", margin: "3px 0 10px" }}>
        {o.customerEmail || formatPhoneDisplay(o.customerPhone) || "Pedido manual"} · {formatOrderDate(o.createdAt)}
      </div>
      {!o.zelleProofUrl && <p style={{ fontSize: 13 }}>Todavía no se adjuntó un comprobante.</p>}

      {/* El mismo control que en el pop-up de editar: un solo componente, para
          que no acaben diciendo cosas distintas. Aquí con miniatura, que es lo
          que hace falta para verificar un pago de un vistazo. */}
      <div style={{ marginTop: 8 }}>
        <ComprobanteZelle order={o} />
      </div>

      <button
        onClick={go}
        className={noProof ? "btn" : "btn btn-primary"}
        disabled={busy}
        style={{
          width: "100%",
          padding: 11,
          fontSize: 12.5,
          marginTop: 10,
          ...(noProof ? { background: "transparent", border: "1.5px solid var(--terracotta)", color: "var(--terracotta)", fontWeight: 700 } : null),
        }}
      >
        {busy ? "Confirmando…" : "Confirmar ingreso en el banco"}
      </button>
      {error && <p role="alert" className="zelle-review-alert">{error}</p>}
      <HelpTip align="right" text="Confirma esto solo después de ver que la transferencia de Zelle llegó realmente a tu cuenta. Marca el pedido como pagado y le avisa al cliente. Queda registrado a tu nombre en el Registro de actividad." />
    </div>
  );
}
