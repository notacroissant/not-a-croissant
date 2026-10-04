"use client";
import { smsDisclosure } from "@/lib/smsConsent";

export default function SmsConsent({ checked, onChange, locale }: { checked: boolean; onChange: (value: boolean) => void; locale: "en" | "es" }) {
  const en = locale === "en";
  return <section id="sms-consent" className="card" style={{ padding: 16, flex: "none", fontSize: 13, lineHeight: 1.6 }}>
    <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
      <input name="smsConsent" type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ width: 20, height: 20, flexShrink: 0, marginTop: 3, accentColor: "var(--terracotta)" }} />
      <span>{smsDisclosure[locale]}</span>
    </label>
    <p style={{ margin: "10px 0 0" }}><a href="/privacy#sms" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>{en ? "Privacy Policy" : "Política de privacidad"}</a>{" · "}<a href="/terms#sms" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>{en ? "Terms & Conditions" : "Términos y condiciones"}</a></p>
    <p style={{ margin: "8px 0 0" }}>{en ? "SMS activation is pending. For now, keep the order link sent by email. You can order without checking this box." : "La activación de SMS está pendiente. Por ahora, guarda el enlace del pedido enviado por correo. Puedes comprar sin marcar esta casilla."}</p>
  </section>;
}
