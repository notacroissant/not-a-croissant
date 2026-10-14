"use client";
import { useI18n } from "@/context/I18nContext";
import Icon from "@/components/ui/Icon";
import { orderWhatsappLink } from "@/lib/whatsapp";
import styles from "./orderWhatsAppButton.module.css";

/** Customer initiates the chat. Never include private order access tokens. */
export default function OrderWhatsAppButton({ orderNum, dark = false, compact = false }: { orderNum: string; dark?: boolean; compact?: boolean }) {
  const { locale } = useI18n();
  const en = locale === "en";
  return <div className={`${styles.root} ${dark ? styles.dark : ""} ${compact ? styles.compact : ""}`}>
    <a href={orderWhatsappLink(orderNum, locale)} target="_blank" rel="noopener noreferrer" className={styles.button} aria-label={en ? `Message NOT on WhatsApp about order ${orderNum}` : `Escribir a NOT por WhatsApp sobre el pedido ${orderNum}`}>
      <Icon name="whatsapp" size={19} /><span>{en ? "Chat with NOT" : "Hablar con NOT"}<small>WhatsApp · {orderNum}</small></span><span aria-hidden="true">↗</span>
    </a>
    {!compact && <p>{en ? "Questions about your order? Your order number is already in the message. Review it and tap send in WhatsApp." : "¿Una duda sobre tu pedido? El mensaje ya incluye su número. Revísalo y pulsa enviar en WhatsApp."}</p>}
  </div>;
}
