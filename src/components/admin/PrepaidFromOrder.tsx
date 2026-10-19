"use client";
import { useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { fmtCents } from "@/lib/format";
import { newYorkDateTime, parseNewYorkDateTime } from "@/lib/paymentDate";
import { prepaidAmountError } from "@/lib/prepaidPlan";
import type { Order } from "@/lib/types";
import PrepaidPlanFields from "./PrepaidPlanFields";

export default function PrepaidFromOrder({ order }: { order: Order }) {
  const { getToken } = useAuth();
  const [active, setActive] = useState(false);
  const [weeks, setWeeks] = useState(4);
  const [amount, setAmount] = useState("");
  const [paidAt, setPaidAt] = useState(() => newYorkDateTime(order.paidAt || Date.now()));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false), requestId = useRef<string | null>(null);
  const date = order.confirmedDate || order.pickupDate || "";
  if (order.prepaidPlan || order.cancelledAt || order.paymentStatus === "refunded" || !["zelle", "cash"].includes(order.paymentMethod)) return null;
  async function submit() {
    if (lock.current) return;
    const amountCents = /^\d+(?:[.,]\d{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount.replace(",", ".")) * 100) : NaN;
    const error = prepaidAmountError(amountCents, order.totalCents, weeks);
    if (error || !confirmed) { setMessage(error || "Confirma el pago y la asignación a las entregas."); return; }
    lock.current = true; setBusy(true); setMessage("");
    try {
      requestId.current ||= crypto.randomUUID();
      const token = await getToken();
      const response = await fetch("/api/admin/prepaid-from-order", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({
        orderId: order.id, expectedTotalCents: order.totalCents, expectedTipCents: order.tipCents || 0, date, paymentMethod: order.paymentMethod, confirmPayment: true,
        prepaid: { deliveries: weeks, requestId: requestId.current, amountCents, paidAt: order.paymentStatus === "paid" ? order.paidAt : parseNewYorkDateTime(paidAt) },
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo confirmar el resultado. Reintenta con los mismos datos.");
      setMessage(`Paquete creado: ${weeks} entregas, incluida esta orden.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo confirmar el resultado."); }
    finally { lock.current = false; setBusy(false); }
  }
  return <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: "0 0 16px", minWidth: 0 }}>
    <h3>Agregar semanas a este pedido</h3>
    <PrepaidPlanFields active={active} onToggle={setActive} weeks={weeks} onWeeks={value => { setWeeks(value); setConfirmed(false); }} date={date} total={order.totalCents} amount={amount} onAmount={value => { setAmount(value); setConfirmed(false); }} paidAt={paidAt} onPaidAt={setPaidAt} dateLocked={order.paymentStatus === "paid"} />
    {active && <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
      <p style={{ margin: 0 }}>Este pedido es la primera entrega. Se conserva aquí el comprobante del pago único; solo se crean las semanas restantes, con los mismos productos y precio por entrega.</p>
      {!!order.tipCents && <p role="alert" style={{ margin: 0 }}>Hay {fmtCents(order.tipCents)} registrados como propina. Al confirmar, se eliminarán de propina y el pago total indicado se asignará a las entregas. Si esa propina era intencional, no confirmes esta conversión.</p>}
      <label style={{ display: "flex", gap: 10, alignItems: "start", minHeight: 44 }}><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Confirmo que recibí el pago total indicado para todas estas entregas y que no incluye propina.</label>
      <button className="btn" type="button" disabled={!confirmed || busy} onClick={submit} style={{ minHeight: 48 }}>{busy ? "Guardando…" : "Conservar este pedido y agregar las semanas"}</button>
    </div>}
    {message && <p role="status">{message}</p>}
  </fieldset>;
}
