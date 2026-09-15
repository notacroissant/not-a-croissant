"use client";
import { useState } from "react";
import type { Order } from "@/lib/types";
import { newYorkDateTime, parseNewYorkDateTime } from "@/lib/paymentDate";

export default function PaymentDateField({ order, save }: { order: Order; save: (payload: Record<string, unknown>) => Promise<string | null> }) {
  const [date, setDate] = useState(order.paidAt ? newYorkDateTime(order.paidAt) : "");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  if (order.paymentStatus !== "paid") return null;
  if (order.paidAtSource === "stripe" && order.paidAt) return <p style={{ fontSize: 12 }}>Cobrado {newYorkDateTime(order.paidAt).replace("T", " ")} · Nueva York · confirmado por Stripe</p>;
  return <div style={{ marginTop: 12 }}><label>Fecha de cobro · Nueva York<input type="datetime-local" className="field" value={date} onChange={e => setDate(e.target.value)} /></label>
    <button type="button" className="btn" disabled={busy || !date} onClick={async () => { const paidAt = parseNewYorkDateTime(date); if (!paidAt) { setMessage("Revisa la fecha y la hora."); return; } setBusy(true); setMessage(""); try { setMessage(await save({ orderId: order.id, paidAt }) || "Fecha guardada."); } catch { setMessage("No se pudo guardar la fecha."); } finally { setBusy(false); } }}>Guardar fecha de cobro</button>
    {!order.paidAt && <p>Completa la fecha que aparece en el banco o en tu registro. Este pago sigue incluido en el total histórico.</p>}{message && <p role="status">{message}</p>}</div>;
}
