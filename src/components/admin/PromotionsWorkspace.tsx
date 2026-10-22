"use client";

import CuponesTab, { type CouponActions } from "@/components/admin/CouponsTab";
import { useState } from "react";
import { useCart } from "@/context/CartContext";
import HelpTip from "@/components/ui/HelpTip";
import Icon, { IconLabel } from "@/components/ui/Icon";

function AnuncioTab({
  onSend,
}: {
  onSend: (subject: string, message: string) => Promise<{ sent: number; total: number } | null>;
}) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState("");

  const canSend = subject.trim() !== "" && message.trim() !== "" && !busy;

  async function send() {
    setError("");
    setResult(null);
    if (!subject.trim() || !message.trim()) return;
    if (!confirm("¿Enviar este anuncio a todos los suscriptores?")) return;
    setBusy(true);
    try {
      const r = await onSend(subject.trim(), message.trim());
      if (!r) {
        setError("No se pudo enviar. Revisa que el email esté configurado (Resend).");
        return;
      }
      setResult(
        r.total === 0
          ? "No hay suscriptores todavía."
          : `✓ Enviado a ${r.sent} de ${r.total} suscriptores.`,
      );
      if (r.sent > 0) {
        setSubject("");
        setMessage("");
      }
    } catch {
      setError("No se pudo enviar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div
        className="card"
        style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}
      >
        <div style={{ fontWeight: 700, fontSize: 14 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Icon name="megaphone" size={14} />
            Anuncio a clientes{" "}
            <HelpTip
              align="left"
              text="Manda un email a TODOS los suscriptores de la lista de una sola vez (por ejemplo, para avisar una horneada nueva). Te pide confirmación antes de enviar."
            />
          </span>
        </div>
        <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: -4 }}>
          Se envía por email a todos los suscriptores de la lista.
        </div>
        <label style={{ display: "block" }}>
          <div
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: ".06em",
              textTransform: "uppercase",
              color: "var(--text-faint)",
              marginBottom: 5,
            }}
          >
            Asunto
          </div>
          <input
            className="field"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={140}
            placeholder="Nueva horneada este viernes 🥐"
          />
        </label>
        <label style={{ display: "block" }}>
          <div
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              letterSpacing: ".06em",
              textTransform: "uppercase",
              color: "var(--text-faint)",
              marginBottom: 5,
            }}
          >
            Mensaje
          </div>
          <textarea
            className="field"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={4000}
            rows={6}
            placeholder="Cuenta la novedad… (los saltos de línea se respetan)"
            style={{ width: "100%", resize: "vertical" }}
          />
        </label>
        {error && (
          <div style={{ fontSize: 12.5, color: "var(--terracotta)" }}>
            <IconLabel name="alert" size={12}>
              {error}
            </IconLabel>
          </div>
        )}
        {result && (
          <div style={{ fontSize: 12.5, color: "var(--ink)", fontWeight: 600 }}>{result}</div>
        )}
        <button
          onClick={send}
          className="btn btn-terracotta"
          disabled={!canSend}
          style={{ padding: 13, fontSize: 13.5 }}
        >
          {busy ? "Enviando…" : "Enviar anuncio"}
        </button>
      </div>
    </>
  );
}

export function PromosTab({
  couponActions,
  onSend,
  canPrice,
}: {
  couponActions: CouponActions;
  onSend: (subject: string, message: string) => Promise<{ sent: number; total: number } | null>;
  canPrice: boolean;
}) {
  const { catalog } = useCart();
  return canPrice ? (
    <CuponesTab
      actions={couponActions}
      catalog={catalog}
      announcement={<AnuncioTab onSend={onSend} />}
    />
  ) : (
    <AnuncioTab onSend={onSend} />
  );
}
