"use client";

import { useState } from "react";
import type { LockedOrderLink } from "@/lib/customerOrderSummary";
import { customerOrderStatus } from "@/lib/customerOrderSummary";
import { ORDER_SUPPORT_EMAIL } from "@/lib/orderSupport";
import styles from "@/app/complete-order/tracking.module.css";

type Props = {
  locked: LockedOrderLink;
  locale: "es" | "en";
  endpoint: string;
  credentials: { token: string; orderId?: string };
  onVerified: () => void;
};

export default function OrderLinkVerification({ locked, locale, endpoint, credentials, onVerified }: Props) {
  const en = locale === "en";
  const [sent, setSent] = useState(false), [code, setCode] = useState("");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");

  async function submit(action: "send-code" | "verify-code") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ ...credentials, action, locale, ...(action === "verify-code" ? { code } : {}) }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        if (result?.code === "INVALID_CODE") throw new Error(en ? "That code is incorrect or expired. Try again or request a new code." : "El código es incorrecto o ha caducado. Inténtalo de nuevo o pide otro.");
        if (response.status === 429) throw new Error(en ? "Too many attempts. Wait a few minutes before trying again." : "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
        throw new Error(en ? "We couldn't verify access. Try again or contact us." : "No pudimos verificar el acceso. Inténtalo de nuevo o contáctanos.");
      }
      if (action === "verify-code") {
        onVerified();
        return;
      }
      setSent(true);
      setCode("");
      setMessage(en ? "Code sent to the email on your order. It expires in 10 minutes." : "Enviamos un código al correo del pedido. Caduca en 10 minutos.");
    } catch (e) {
      setError(e instanceof Error ? e.message : (en ? "Please try again." : "Inténtalo de nuevo."));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <section className={`${styles.card} ${styles.status}`} aria-label={en ? "Order status" : "Estado del pedido"}>
      <h2 aria-live="polite">{customerOrderStatus(locked.tracking, locale)}</h2>
    </section>
    <section className={styles.card}>
      <h2>{en ? "Verify your email" : "Verifica tu correo"}</h2>
      {locked.canVerify ? <>
        <p>{en ? "To see the private details of this order, use the code we send to the email on the order." : "Para ver los detalles privados del pedido, usa el código que enviaremos al correo registrado."}</p>
        {sent ? <form className={styles.form} onSubmit={event => { event.preventDefault(); void submit("verify-code"); }}>
          <label className={styles.field}>{en ? "6-digit code" : "Código de 6 dígitos"}
            <input className="field" value={code} onChange={event => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
          </label>
          <button className="btn btn-terracotta" disabled={busy}>{en ? "Verify code" : "Verificar código"}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void submit("send-code")}>{en ? "Send another code" : "Enviar otro código"}</button>
        </form> : <button type="button" className="btn btn-terracotta" disabled={busy} onClick={() => void submit("send-code")}>{en ? "Email me a code" : "Enviarme un código"}</button>}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </> : <p>{en ? "Contact us to verify your access to this order." : "Contáctanos para verificar tu acceso a este pedido."}</p>}
      <a href={`mailto:${ORDER_SUPPORT_EMAIL}`}>{en ? "Get help with this order" : "Pedir ayuda con este pedido"}</a>
    </section>
  </>;
}
