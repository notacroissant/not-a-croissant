"use client";
import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { Order } from "@/lib/types";
import DeliveryAreaException from "./DeliveryAreaException";

export default function ManualOrderAddressReview({ order }: { order: Order }) {
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deliveryAreaException, setDeliveryAreaException] = useState(false);
  const pending = order.manualCustomerAddressPending;
  if (!pending) return null;

  async function decide(action: "apply" | "reject") {
    if (busy) return;
    if (action === "apply" && !window.confirm("¿Has verificado con el cliente la dirección de entrega? Este cambio actualizará la ruta, pero no el precio ni la fecha.")) return;
    setBusy(true); setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Sesión expirada.");
      const res = await fetch("/api/admin/manual-order-address", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: order.id, action, ...(action === "apply" ? { deliveryAreaException } : {}) }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "No pudimos guardar el cambio.");
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  }
  return <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 12.5, lineHeight: 1.5 }}>
    <strong style={{ color: "var(--terracotta)" }}>Dirección enviada por el cliente · pendiente de revisión</strong>
    <div>{pending.line1}{pending.line2 ? ` · ${pending.line2}` : ""}</div>
    <div>{pending.city}, {pending.zip}</div>
    {pending.instructions && <div>Indicaciones: {pending.instructions}</div>}
    <DeliveryAreaException checked={deliveryAreaException} onChange={setDeliveryAreaException} />
    <small style={{ display: "block", margin: "7px 0", color: "var(--text-faint)" }}>No ha cambiado la ruta todavía. Confirma antes de aceptarla; si Google no la reconoce, el mapa no tendrá coordenadas.</small>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="btn btn-terracotta" disabled={busy} onClick={() => void decide("apply")}>{busy ? "Guardando…" : "Aplicar dirección"}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => void decide("reject")}>Rechazar cambio</button>
    </div>
    {error && <p role="alert" style={{ color: "var(--terracotta)" }}>{error}</p>}
  </div>;
}
