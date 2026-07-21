"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { enablePush, pushConfigured } from "@/lib/firebase/messaging";

/** Admin button to enable order push notifications on this device. */
export default function PushToggle() {
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState(false);

  if (!pushConfigured()) return null; // no VAPID key configured → hide

  async function enable() {
    setBusy(true);
    setMsg("");
    try {
      const fcmToken = await enablePush();
      const token = await getToken();
      if (!token) throw new Error("Sesión expirada, iniciá sesión de nuevo.");
      const res = await fetch("/api/admin/push-register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ token: fcmToken }),
      });
      if (!res.ok) throw new Error("No se pudo registrar el dispositivo.");
      setDone(true);
      setMsg("✓ Notificaciones activadas en este dispositivo.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: "12px 16px", flex: "none" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>🔔 Avisos al teléfono</div>
          <div style={{ fontSize: 11.5, color: "rgba(59,10,10,.55)" }}>Push de pedidos nuevos y Zelle</div>
        </div>
        <button
          onClick={enable}
          disabled={busy || done}
          className="btn"
          style={{ background: done ? "rgba(59,10,10,.12)" : "var(--terracotta)", color: done ? "rgba(59,10,10,.6)" : "#fff", padding: "8px 14px", fontSize: 12.5, fontWeight: 700 }}
        >
          {busy ? "Activando…" : done ? "Activadas ✓" : "Activar"}
        </button>
      </div>
      {msg && <div style={{ fontSize: 11.5, marginTop: 8, color: done ? "var(--terracotta)" : "var(--maroon)" }}>{msg}</div>}
      <div style={{ fontSize: 11, color: "rgba(59,10,10,.5)", marginTop: 6 }}>
        📱 En iPhone: primero “Compartir → Agregar a inicio”, abrí la app desde el ícono y activá desde ahí.
      </div>
    </div>
  );
}
