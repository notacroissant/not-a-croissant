"use client";
import { useId } from "react";
import { whatsappDisclosure } from "@/lib/whatsappConsent";
import styles from "./SmsConsent.module.css";

export default function WhatsappConsent({ checked, onChange, locale }: { checked: boolean; onChange: (checked: boolean) => void; locale: "en" | "es" }) {
  const id = useId();
  return <section className={styles.consent} aria-label={locale === "en" ? "Optional order WhatsApp" : "WhatsApp opcional del pedido"}>
    <label className={styles.checkbox}>
      <input type="checkbox" name="whatsappConsent" checked={checked} onChange={e => onChange(e.target.checked)} aria-labelledby={`${id}-title`} aria-describedby={`${id}-disclosure ${id}-availability`} />
      <strong id={`${id}-title`} className={styles.title}>{locale === "en" ? "I agree to WhatsApp order updates (optional)" : "Acepto avisos de mi pedido por WhatsApp (opcional)"}</strong>
      <span id={`${id}-disclosure`} className={styles.disclosure}>{whatsappDisclosure[locale]}</span>
    </label>
    <p id={`${id}-availability`}>{locale === "en" ? "Choose either WhatsApp or SMS for order updates. Email remains available. WhatsApp updates will begin once the service is approved and activated, for new orders only." : "Elige WhatsApp o SMS para los avisos del pedido. El correo seguirá disponible. Los avisos de WhatsApp comenzarán cuando el servicio esté aprobado y activado, solo para pedidos nuevos."}</p>
    <p><a href="/privacy#whatsapp" target="_blank" rel="noopener noreferrer">{locale === "en" ? "Privacy and WhatsApp preferences" : "Privacidad y preferencias de WhatsApp"}</a></p>
  </section>;
}

