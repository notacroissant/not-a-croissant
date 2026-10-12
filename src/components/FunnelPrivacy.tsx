"use client";
import { openPrivacyPreferences, usePrivacy } from "@/lib/privacyClient";
export function PrivacyButton({ en, footer = false }: { en: boolean; footer?: boolean }) {
  return <button type="button" onClick={openPrivacyPreferences} className={footer ? undefined : "btn btn-outline"}
    style={footer ? { color: "inherit", background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", textDecoration: "underline" } : undefined}>
    {en ? "Cookie preferences" : "Preferencias de cookies"}
  </button>;
}
export default function FunnelPrivacy({ en }: { en: boolean }) {
  const { ready, allowed, signal } = usePrivacy();
  return <div>
    <PrivacyButton en={en} />
    <p role="status" style={{ fontSize: 12 }}>{!ready ? "" : en
      ? `Optional analytics is ${allowed ? "on" : "off"} in this browser.${signal ? " Your browser privacy signal takes priority." : ""}`
      : `La analítica opcional está ${allowed ? "activada" : "desactivada"} en este navegador.${signal ? " La señal de privacidad de tu navegador tiene prioridad." : ""}`}</p>
  </div>;
}
