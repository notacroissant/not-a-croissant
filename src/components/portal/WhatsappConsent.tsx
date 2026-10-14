"use client";
import { whatsappDisclosure } from "@/lib/whatsappConsent";
import styles from "./SmsConsent.module.css";

export default function WhatsappConsent({ checked, onChange, locale }: { checked: boolean; onChange: (checked: boolean) => void; locale: "en" | "es" }) {
  return <section className={`card ${styles.consent}`} aria-label={locale === "en" ? "Optional order WhatsApp" : "WhatsApp opcional del pedido"}>
    <label className={styles.checkbox}><input type="checkbox" name="whatsappConsent" checked={checked} onChange={e => onChange(e.target.checked)} /><span>{whatsappDisclosure[locale]}</span></label>
    <p>{locale === "en" ? "Choose either WhatsApp or SMS for order updates. Email remains available. WhatsApp updates will begin once the service is approved and activated, for new orders only." : "Elige WhatsApp o SMS para los avisos del pedido. El correo seguirá disponible. Los avisos de WhatsApp comenzarán cuando el servicio esté aprobado y activado, solo para pedidos nuevos."}</p>
    <p><a href="/privacy#whatsapp" target="_blank" rel="noopener noreferrer">{locale === "en" ? "Privacy and WhatsApp preferences" : "Privacidad y preferencias de WhatsApp"}</a></p>
  </section>;
}
