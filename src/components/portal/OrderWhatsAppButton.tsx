"use client";
import { useI18n } from "@/context/I18nContext";
import { useState } from "react";
import Icon from "@/components/ui/Icon";
import { NOT_WHATSAPP_DISPLAY, NOT_WHATSAPP_PHONE, orderWhatsappLink } from "@/lib/whatsapp";
import { ORDER_SUPPORT_EMAIL } from "@/lib/orderSupport";
import type { Locale } from "@/lib/i18n";
import styles from "./orderWhatsAppButton.module.css";

type Props = { orderNum?: string; dark?: boolean; compact?: boolean };
export default function OrderWhatsAppButton(props: Props) {
  const { locale } = useI18n();
  return <OrderSupport {...props} locale={locale} />;
}

/** Only send the display reference to the selected app, never the private tracking link. */
export function OrderSupport({ orderNum = "", dark = false, compact = false, locale }: Props & { locale: Locale }) {
  const en = locale === "en";
  const [copy, setCopy] = useState<"done" | "manual" | null>(null);
  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(NOT_WHATSAPP_PHONE);
      setCopy("done");
    } catch { setCopy("manual"); }
  }
  const label = en ? "Message NOT on WhatsApp" : "Escribir a NOT por WhatsApp";
  const subject = (en ? "Help with my order" : "Ayuda con mi pedido") + (orderNum ? " " + orderNum : "");
  return <div className={`${styles.root} ${dark ? styles.dark : ""} ${compact ? styles.compact : ""}`}>
    <a href={orderWhatsappLink(orderNum, locale)} rel="noopener noreferrer" className={styles.button} aria-label={`${label} ${NOT_WHATSAPP_DISPLAY} ${orderNum}`.trim()}>
      <Icon name="whatsapp" size={21} /><span>{en ? "Chat with NOT on WhatsApp" : "Hablar con NOT por WhatsApp"}<small>{NOT_WHATSAPP_DISPLAY}</small></span><span aria-hidden="true">↗</span>
    </a>
    {!compact && orderNum && <p>{en ? "Your order number is in the message. Review it and tap send in WhatsApp." : "El mensaje incluye tu número de pedido. Revísalo y pulsa enviar en WhatsApp."}</p>}
    <div className={styles.alternatives}>
      <button type="button" onClick={copyNumber}>{en ? "Copy number" : "Copiar número"}</button>
      <a href={`mailto:${ORDER_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`}>{ORDER_SUPPORT_EMAIL}</a>
    </div>
    {copy && <p role="status">{copy === "done" ? (en ? "Number copied" : "Número copiado") :
      <>{en ? "Select and copy this number" : "Selecciona y copia este número"} <strong className={styles.select}>{NOT_WHATSAPP_DISPLAY}</strong></>}</p>}
  </div>;
}
