"use client";
import { useState } from "react";
import { fmtCents, formatOrderDate } from "@/lib/format";
import { formatPhoneDisplay } from "@/lib/phone";
import { needsPaymentReview, awaitingCustomerProof } from "@/lib/adminWorkQueues";
import OrderSummaryRow from "./OrderSummaryRow";
import styles from "./dailyWork.module.css";
import { zelleNeedsReview } from "@/lib/zelleReview";
import type { Order } from "@/lib/types";
import HelpTip from "@/components/ui/HelpTip";
import ComprobanteZelle from "./ComprobanteZelle";
import WholesaleBalances from "./WholesaleBalances";

export default function PendingPayments({ orders, onOpen, partial, loadMore, loading }: { orders: Order[]; onVerify: (o: Order) => Promise<void>; onOpen: (o: Order) => void; partial?: boolean; loadMore?: () => void; loading?: boolean }) {
  const [queue, setQueue] = useState("all");
  const [search, setSearch] = useState("");
  const pending = orders.filter(needsPaymentReview);
  const waiting = orders.filter(awaitingCustomerProof);
  const refunds = pending.filter(o => o.refundOperation && o.refundOperation.status !== "completed");
  const zelle = pending.filter(o => !o.cancelledAt && o.paymentMethod === "zelle" && o.paymentStatus === "pending");
  const invoices = pending.filter(o => !o.cancelledAt && o.stripeInvoiceId && o.stripeInvoiceStatus !== "void" && (o.paymentStatus !== "paid" || o.stripeInvoiceSyncReview));
  const other = pending.filter(o => !zelle.includes(o) && !invoices.includes(o) && !refunds.includes(o));
  const queues = [
    { key: "all", label: "Todos por revisar", rows: pending },
    { key: "zelle", label: "Zelle con comprobante", rows: zelle.filter(o => o.zelleProofUrl) },
    { key: "review", label: "Comprobantes con avisos", rows: zelle.filter(zelleNeedsReview) },
    { key: "missing", label: "Esperando comprobante · cliente", rows: waiting },
    { key: "invoices", label: "Facturas Stripe", rows: invoices },
    { key: "other", label: "Saldos y otros pagos", rows: other },
    { key: "refunds", label: "Devoluciones por resolver", rows: refunds },
  ];
  const query = search.trim().toLocaleLowerCase();
  const rows = (queues.find(q => q.key === queue)?.rows ?? []).filter(o => `${o.orderNum} ${o.customerName} ${o.customerEmail}`.toLocaleLowerCase().includes(query));
  return <section className={styles.queue} aria-label="Cobros por revisar">
    <WholesaleBalances orders={orders} onOpen={onOpen} search={query} partial={partial} loadMore={loadMore} loading={loading} />
    <div className={styles.tools}>
      <label>Buscar pago<input type="search" className="field" placeholder="Pedido o cliente…" value={search} onChange={e => setSearch(e.target.value)} /></label>
      <label>Qué revisar<select className="field" value={queue} onChange={e => setQueue(e.target.value)}>{queues.map(q => <option key={q.key} value={q.key}>{q.label} · {q.rows.length}</option>)}</select></label>
    </div>
    <p className={styles.hint}>Los pedidos Zelle sin comprobante están en «Esperando comprobante · cliente», separados de los cobros que debes revisar. La captura no confirma que el dinero haya llegado al banco.</p>
    <p role="status" className={styles.hint}>{rows.length} pedidos en esta vista · datos cargados.</p>
    {!rows.length && <p className="card" style={{ padding: 20 }}>No hay pagos en esta vista{query ? " para esa búsqueda" : ""}.</p>}
    {rows.map(order => <OrderSummaryRow key={order.id} order={order} onOpen={onOpen} />)}
  </section>;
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

