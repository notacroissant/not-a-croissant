"use client";

import { useId, useState } from "react";
import { useI18n } from "@/context/I18nContext";
import { useStoreConfig } from "@/components/useStoreConfig";
import { fmtCents } from "@/lib/format";
import styles from "./ZelleInstructions.module.css";

/** The same transfer instructions for a new order and a returning guest. */
export default function ZelleInstructions({ orderNum, totalCents }: { orderNum: string; totalCents: number }) {
  const { locale } = useI18n();
  const store = useStoreConfig();
  const en = locale === "en";
  const inputId = useId();
  const [copied, setCopied] = useState("");
  const [message, setMessage] = useState("");
  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key); setMessage(en ? "Copied. Paste it in your bank app." : "Copiado. Pégalo en la app de tu banco.");
    } catch {
      setCopied(""); setMessage(en ? "Select the value above and copy it manually." : "Selecciona el dato de arriba y cópialo manualmente.");
    }
  }
  return <section className={styles.card} aria-label={en ? "Zelle transfer details" : "Datos para la transferencia Zelle"}>
    <div className={styles.heading}><span aria-hidden="true">1</span><h2>{en ? "Send with Zelle" : "Envía por Zelle"}</h2><strong>{fmtCents(totalCents)}</strong></div>
    <p className={styles.hint}>{en ? "Open your bank app and use these details." : "Abre la app de tu banco y usa estos datos."}</p>
    <div className={styles.row}><span id={`${inputId}-recipient-label`}>{en ? "Send to" : "Enviar a"}</span><div><span id={`${inputId}-recipient`} className={styles.value} aria-labelledby={`${inputId}-recipient-label`}>{store.zelleRecipient}</span><button type="button" aria-describedby={`${inputId}-recipient`} onClick={() => copy(store.zelleRecipient, "recipient")}>{copied === "recipient" ? (en ? "Copied" : "Copiado") : (en ? "Copy recipient" : "Copiar destinatario")}</button></div></div>
    <p className={styles.holder}>{store.zelleName}</p>
    <div className={styles.row}><span id={`${inputId}-reference-label`}>{en ? "Memo / order reference" : "Nota / referencia del pedido"}</span><div><span id={`${inputId}-reference`} className={styles.value} aria-labelledby={`${inputId}-reference-label`}>{orderNum}</span><button type="button" aria-describedby={`${inputId}-reference`} onClick={() => copy(orderNum, "reference")}>{copied === "reference" ? (en ? "Copied" : "Copiado") : (en ? "Copy reference" : "Copiar referencia")}</button></div></div>
    {message && <p className={styles.hint} role="status">{message}</p>}
    <p className={styles.hint}>{en ? "Then return here with a screenshot of the full confirmation." : "Después vuelve aquí con una captura de la confirmación completa."}</p>
  </section>;
}
