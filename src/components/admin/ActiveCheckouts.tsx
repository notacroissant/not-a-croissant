"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";

type Presence = { count: number; sampledAt: number; limited: boolean };

export default function ActiveCheckouts() {
  const { getToken } = useAuth();
  const [data, setData] = useState<Presence | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let closed = false, inFlight = false;
    async function update() {
      if (closed || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const token = await getToken();
        if (!token) throw new Error("Sesión no disponible");
        const response = await fetch("/api/admin/analytics/live-checkouts", {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
        });
        if (!response.ok) throw new Error("Actividad no disponible");
        const value = await response.json() as Presence;
        if (!closed) { setData(value); setError(false); }
      } catch { if (!closed) setError(true); }
      finally { inFlight = false; }
    }
    void update();
    const interval = window.setInterval(() => { void update(); }, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => { closed = true; window.clearInterval(interval); document.removeEventListener("visibilitychange", update); };
  }, [getToken]);

  return <section className="card" aria-label="Actividad del checkout" style={{ padding: "14px 16px", display: "grid", gap: 5 }}>
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
      <strong style={{ fontSize: 14 }}>Preparando un pedido</strong>
      <strong style={{ fontSize: 22, color: "var(--terracotta)" }} aria-live="polite">
        {error ? "—" : data ? (data.limited ? `${data.count}+` : data.count) : "…"}
      </strong>
    </div>
    <small style={{ color: "var(--text-faint)", lineHeight: 1.5 }}>
      {error ? "No se pudo actualizar. Volveremos a intentarlo."
        : "Sesiones activas aproximadas en los últimos 2 minutos. Sólo visitantes con analítica aceptada; no son pedidos confirmados."}
    </small>
  </section>;
}
