"use client";

import { useState } from "react";
import type { Order } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";

type Driver = { uid: string; name: string; email: string };
export default function DriverAssignments({ orders }: { orders: Order[] }) {
  const { getToken, isAdmin } = useAuth();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const deliveries = orders.filter(o => o.fulfillment === "delivery" && o.status < 4 && !o.cancelledAt && o.paymentStatus !== "refunded");

  async function load() {
    setError("");
    setBusy("load");
    try {
      const token = await getToken();
      if (!token) throw new Error("Vuelve a iniciar sesión.");
      const res = await fetch("/api/admin/driver-assignments", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "No se pudo cargar el equipo.");
      setDrivers(body.drivers || []);
      setLoaded(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  }

  async function assign(order: Order, driverUid: string) {
    setError("");
    setBusy(order.id);
    try {
      const token = await getToken();
      if (!token) throw new Error("Vuelve a iniciar sesión.");
      const res = await fetch("/api/admin/driver-assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: order.id, driverUid: driverUid || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "No se pudo asignar el pedido.");
      setOverrides(previous => ({ ...previous, [order.id]: driverUid }));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  }

  if (!isAdmin) return null;
  return <details className="card" style={{ padding: 14, marginTop: 12 }} onToggle={e => {
    if (e.currentTarget.open && !loaded && !busy) void load();
  }}>
    <summary style={{ cursor: "pointer", fontWeight: 700 }}>Asignar entregas a repartidores</summary>
    <p style={{ marginBlock: 10, fontSize: 13 }}>Cada repartidor solo podrá ver y marcar como entregados los pedidos que le asignes aquí. Los administradores conservan acceso a todas las entregas.</p>
    {error && <p role="alert" style={{ color: "var(--danger, #a33)" }}>{error}</p>}
    <button className="btn" type="button" onClick={() => void load()} disabled={!!busy}>Actualizar equipo</button>
    {loaded && drivers.length === 0 && <p>Crea primero una cuenta con rol Repartidor en Equipo.</p>}
    {loaded && deliveries.length === 0 && <p>No hay entregas activas.</p>}
    {loaded && <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
      {deliveries.slice(0, 100).map(o => <label key={o.id} style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <span>{o.orderNum} · {o.customerName}</span>
        <select className="field" style={{ minWidth: 200 }} disabled={!!busy} aria-label={`Repartidor del pedido ${o.orderNum}`}
          value={overrides[o.id] ?? o.assignedDriverUid ?? ""} onChange={e => void assign(o, e.target.value)}>
          <option value="">Sin asignar</option>
          {drivers.map(d => <option key={d.uid} value={d.uid}>{d.name || d.email || d.uid}</option>)}
        </select>
      </label>)}
    </div>}
  </details>;
}
