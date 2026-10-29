"use client";
import { useEffect, useRef, useState } from "react";

type Props = {
  locale: string;
  email: string;
  token: () => Promise<string | null>;
  onVerified: () => void;
};

export default function GuestPromotionVerification({ locale, email, token, onVerified }: Props) {
  const en = locale === "en";
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (challenge) input.current?.focus(); }, [challenge]);

  async function act(action: "send" | "verify") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const bearer = await token();
      if (!mounted.current) return;
      if (!bearer) throw new Error(en ? "Complete your contact details first." : "Completa primero tus datos de contacto.");
      const response = await fetch("/api/guest/promotion-verification", {
        method: "POST",
        headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action, locale, challengeId: challenge, code }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await response.json();
      if (!mounted.current) return;
      if (!response.ok) throw new Error(en
        ? response.status === 429 ? "Please wait before trying again." : "Could not verify your email. Check the code or request a new one."
        : data.error || "No se pudo verificar el correo.");
      if (action === "send") {
        if (typeof data.challengeId !== "string" || !data.challengeId) throw new Error(en ? "Try again." : "Inténtalo de nuevo.");
        setChallenge(data.challengeId);
        setCode("");
      } else if (data.verified === true) {
        onVerified();
      } else {
        throw new Error(en ? "Could not verify your email." : "No se pudo verificar el correo.");
      }
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : en ? "Try again." : "Inténtalo de nuevo.");
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <div style={{ marginTop: 12, display: "grid", gap: 8, minWidth: 0 }}>
    <p style={{ margin: 0 }}>{en ? "Verify your email to use this promotion. No account or password needed." : "Verifica tu correo para usar esta promoción. No necesitas cuenta ni contraseña."}</p>
    <button type="button" className="btn" disabled={busy} onClick={() => void act("send")}>
      {challenge ? en ? "Send a new code" : "Enviar otro código" : en ? "Email me a code" : "Enviarme un código"}
    </button>
    {challenge && <>
      <p role="status" style={{ overflowWrap: "anywhere", margin: 0 }}>{en ? `Code sent to ${email}. Valid for 10 minutes.` : `Código enviado a ${email}. Válido durante 10 minutos.`}</p>
      <label>{en ? "Six-digit code" : "Código de seis dígitos"}
        <input ref={input} className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
          value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))}
          aria-invalid={!!error} aria-describedby={error ? "guest-promotion-error" : undefined}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (code.length === 6) void act("verify"); } }} />
      </label>
      <button type="button" className="btn" disabled={busy || code.length !== 6} onClick={() => void act("verify")}>
        {en ? "Verify and apply" : "Verificar y aplicar"}
      </button>
    </>}
    {busy && <span role="status">{en ? "Please wait…" : "Un momento…"}</span>}
    {error && <span id="guest-promotion-error" role="alert">{error}</span>}
  </div>;
}
