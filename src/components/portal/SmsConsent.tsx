"use client";

import { smsDisclosure } from "@/lib/smsConsent";
import styles from "./SmsConsent.module.css";

export default function SmsConsent({ checked, onChange, locale }: { checked: boolean; onChange: (checked: boolean) => void; locale: "es" | "en" }) {
  const en = locale === "en";
  return <section id="sms-consent" className={`card ${styles.consent}`} aria-label={en ? "Optional order SMS" : "SMS opcionales del pedido"}>
    <h3>{en ? "Order updates by SMS (optional)" : "Avisos del pedido por SMS (opcional)"}</h3>
    <label className={styles.checkbox}>
      <input type="checkbox" name="smsConsent" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>{smsDisclosure[locale]}</span>
    </label>
    <p><a href="/privacy#sms" target="_blank" rel="noopener noreferrer">{en ? "Privacy Policy" : "Política de privacidad"}</a>{" · "}<a href="/terms#sms" target="_blank" rel="noopener noreferrer">{en ? "SMS Terms & Conditions" : "Términos y condiciones SMS"}</a></p>
    <p>{en ? "You can order without checking this box. Your private order link will also be sent by email. SMS is sent once the service is approved and activated." : "Puedes comprar sin marcar esta casilla. También recibirás el enlace privado por correo. Los SMS se envían cuando el servicio está aprobado y activado."}{" "}<a href="/sms#availability" target="_blank" rel="noopener noreferrer">{en ? "SMS service status and help" : "Estado del servicio SMS y ayuda"}</a></p>
  </section>;
}
