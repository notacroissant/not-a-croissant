"use client";
import { useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/context/AuthContext";
import type { AssistantResult } from "@/lib/businessAssistant";
const BusinessAssistant = dynamic(() => import("./BusinessAssistant"));
export default function DailyBrief() {
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [result, setResult] = useState<AssistantResult | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const lock = useRef(false), attempt = useRef<string | null>(null);
  async function generate() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    attempt.current ||= crypto.randomUUID();
    try {
      const token = await getToken(); if (!token) throw new Error("Inicia sesión de nuevo.");
      const response = await fetch("/api/admin/assistant", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ mode: "today", question: "¿Qué necesita mi atención hoy? Resume prioridades usando los datos y sus referencias.", requestId: attempt.current }), signal: AbortSignal.timeout(90_000) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "No se pudo preparar el resumen.");
      setResult(data); attempt.current = null;
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo preparar el resumen."); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div style={{ minWidth: 0 }}>
    <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)} style={{ minHeight: 44, padding: "8px 14px", fontSize: 13 }}>Asistente</button>
    {open && <section id={panelId} className="card" style={{ padding: 18, minWidth: 0, marginTop: 10 }} aria-label="Resumen IA de hoy">
    <h2 style={{ marginTop: 0 }}>Tu día en NOT</h2>
    <p>Prioridades de pedidos, producción y mensajes. Se consulta solo cuando lo pides.</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void generate()}>{busy ? "Preparando resumen…" : result ? "Actualizar resumen IA" : "Resumir mi día con IA"}</button><BusinessAssistant /></div>
    {busy && <p role="status">Consultando los datos actuales…</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" className="btn" disabled={busy} onClick={() => { attempt.current = null; void generate(); }}>Nueva consulta</button></div>}
    {result && <div style={{ overflowWrap: "anywhere" }}>
      <p><small>Lectura del {new Date(result.createdAt).toLocaleString("es", { timeZone: "America/New_York" })} · Nueva York. Los datos pueden haber cambiado.</small></p>
      <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{result.answer}</p>
      {result.warnings.map(w => <p key={w}><small>{w}</small></p>)}
      <details><summary style={{ padding: "12px 0", cursor: "pointer" }}>Ver datos y abrir pedidos</summary>{result.facts.map(f => <p key={f.id}><a href={f.href}>{f.label}</a><br />{f.value}</p>)}</details>
    </div>}
  </section>}
  </div>;
}
