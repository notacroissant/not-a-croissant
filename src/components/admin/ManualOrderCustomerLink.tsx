"use client";
import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { Order } from "@/lib/types";

export default function ManualOrderCustomerLink({ order }: { order: Order }) {
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  if (order.source !== "manual" || order.userId !== "manual" || order.cancelledAt || order.paymentStatus === "refunded") return null;

  async function createAndCopy() {
    if (busy) return;
    setBusy(true); setError(""); setCopied(false); setUrl("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Sesión expirada. Vuelve a iniciar sesión.");
      const res = await fetch("/api/admin/manual-order-link", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "No pudimos crear el enlace.");
      setUrl(data.url);
      try { await navigator.clipboard.writeText(data.url); setCopied(true); } catch { /* Manual copy fallback below */ }
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo crear el enlace."); }
    finally { setBusy(false); }
  }
  return <section className="card" style={{ padding: 13, marginBottom: 12, display: "grid", gap: 8 }}>
    <strong style={{ fontSize: 13 }}>Enlace privado para el cliente</strong>
    <p style={{ fontSize: 12, lineHeight: 1.5, margin: 0, color: "var(--text-faint)" }}>Para completar sus datos y subir el comprobante Zelle, si corresponde, sin crear otro pedido. Generar uno nuevo invalida el anterior. Válido 14 días.</p>
    <button type="button" className="btn btn-terracotta" onClick={() => void createAndCopy()} disabled={busy}>
      {busy ? "Creando…" : copied ? "✓ Enlace copiado · generar otro" : "Crear y copiar enlace del pedido"}
    </button>
    {url && <>
      <button type="button" className="btn" onClick={async () => {
        try {
          if (navigator.share) await navigator.share({ title: `Pedido ${order.orderNum} · Not a Croissant`, text: "Completa los datos de tu pedido aquí:", url });
          else { await navigator.clipboard.writeText(url); setCopied(true); }
        } catch { /* User may cancel the system share sheet; URL remains visible. */ }
      }}>Compartir con el cliente →</button>
      <label style={{ display: "grid", gap: 4, fontSize: 12 }}>{copied ? "Enlace privado" : "Copia este enlace"}<input aria-label="Enlace privado del pedido" className="field" readOnly value={url} onFocus={e => e.target.select()} /></label>
    </>}
    {error && <p role="alert" style={{ color: "var(--terracotta)", fontSize: 12 }}>{error}</p>}
  </section>;
}
