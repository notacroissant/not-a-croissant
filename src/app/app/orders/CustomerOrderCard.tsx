"use client";
import { hasDeliveryPhoto } from "@/lib/deliveryPhoto";
import DeliveryPhotoView from "@/components/DeliveryPhotoView";

import Link from "next/link";
import { useRef, useState } from "react";
import { useI18n } from "@/context/I18nContext";
import { useStoreConfig } from "@/components/useStoreConfig";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import OrderWhatsAppButton from "@/components/portal/OrderWhatsAppButton";
import OrderJourney from "@/components/portal/OrderJourney";
import AuthenticatedPickupDetails from "@/components/portal/AuthenticatedPickupDetails";
import { canViewPickupDetails, pickupDetailsCopy } from "@/lib/pickupDetails";
import DeliveryTracker from "./DeliveryTracker";
import { customerOrderCardState } from "@/lib/customerOrderCardState";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import { effectiveTimeSlot, orderDeliveryWindow, orderTimeWindowLabel, serviceDateLabel } from "@/lib/serviceSchedule";
import { describeItems, fmtCents, formatAddress } from "@/lib/format";
import type { Order } from "@/lib/types";
import styles from "./orders.module.css";

export default function CustomerOrderCard({ order, onRepeat }: { order: Order; onRepeat: (order: Order) => void }) {
  const { locale } = useI18n();
  const en = locale === "en";
  const state = customerOrderCardState(order, locale);
  const kind = order.fulfillment === "pickup" ? (en ? "Pickup" : "Retiro") : (en ? "Delivery" : "Entrega");
  const stage = order.paymentStatus === "paid" || zelleOrderConfirmed(order) || order.status > 0;
  const requested = order.confirmedDate || order.pickupDate;
  const slot = effectiveTimeSlot(order);
  const dateLabel = order.confirmedDate ? (en ? "Confirmed date" : "Fecha confirmada")
    : requested ? (en ? "Requested date" : "Fecha solicitada")
    : (en ? "Date pending confirmation" : "Fecha por confirmar");
  const dateText = requested ? serviceDateLabel(requested, locale) : (en ? "Not yet set" : "Por confirmar");

  return <article
    id={`order-${order.id}`}
    tabIndex={-1}
    className={styles.card}
    data-group={state.group}
    data-action={state.action}
    aria-label={en ? `Order ${order.orderNum}` : `Pedido ${order.orderNum}`}
  >
    <div className={styles.cardHead}>
      <span className={styles.cardId}>{en ? "ORDER" : "PEDIDO"} {order.orderNum} · {kind}</span>
      <strong className={styles.total}>{fmtCents(order.totalCents)}</strong>
    </div>
    <h3 className={styles.cardTitle}>{state.title}</h3>
    <p className={styles.cardNote}>{state.description}</p>
    {hasDeliveryPhoto(order) && <DeliveryPhotoView key={order.id + order.deliveryPhotoAt} access={{ orderId: order.id }} locale={locale} />}
    <p className={styles.summaryLine}>{describeItems(order.items ?? [], locale)}</p>

    <div className={styles.meta}>
      <div className={styles.metaItem}>
        <span className={styles.metaIcon} aria-hidden="true">◷</span>
        <span>{dateLabel}: <strong>{dateText}</strong>
          {requested && !order.confirmedDate ? <span> · {en ? "Not confirmed yet" : "Aún sin confirmar"}</span> : null}
        </span>
      </div>
      {slot && <div className={styles.metaItem}>
        <span>{orderTimeWindowLabel(order, locale)}{!orderDeliveryWindow(order) && (" · " + (order.confirmedTimeSlot ? (en ? "agreed" : "acordado") : (en ? "requested" : "solicitado")))}</span>
      </div>}
    </div>

    {canViewPickupDetails(order) && <AuthenticatedPickupDetails key={order.id} order={order} locale={locale} />}
    {order.fulfillment === "pickup" && !order.cancelledAt && order.paymentStatus === "pending" && <p className={styles.cardNote}>{pickupDetailsCopy(locale).pending}</p>}
    {state.action === "zelle" && <ZellePaymentPanel order={order} />}
    {state.action === "pay" && <Link className={styles.actionButton} href={`/app/pay?order=${encodeURIComponent(order.id)}`}>
      {en ? "Complete payment" : "Completar pago"} <span aria-hidden="true">→</span>
    </Link>}
    {state.action === "contact" && <OrderWhatsAppButton orderNum={order.orderNum} compact />}
    {state.group === "history" && <div className={styles.historyActions}>
      <button type="button" className={styles.textButton} onClick={() => onRepeat(order)}>{en ? "Order again" : "Volver a pedir"}</button>
    </div>}

    <details className={styles.detail}>
      <summary>{en ? "Order details and tracking" : "Detalles y seguimiento"}<span aria-hidden="true">+</span></summary>
      <div className={styles.detailBody}>
        {stage && state.group !== "history" && <div className={styles.progressPanel}><OrderJourney order={order} /></div>}
        {order.fulfillment === "delivery" && order.status === 3 && <DeliveryTracker order={order} />}
        {order.fulfillment === "delivery" && order.address && <p><strong>{en ? "Delivery address" : "Dirección de entrega"}:</strong> {formatAddress(order.address)}</p>}
        <p><strong>{en ? "Payment method" : "Método de pago"}:</strong> {order.paymentMethod === "zelle" ? "Zelle" : order.paymentMethod === "card" ? (en ? "Card" : "Tarjeta") : order.paymentMethod === "apple" ? "Apple Pay" : order.paymentMethod === "google" ? "Google Pay" : order.paymentMethod}</p>
        <p><strong>{en ? "Placed" : "Realizado"}:</strong> {order.createdAt > Date.UTC(2020, 0, 1) ? new Intl.DateTimeFormat(en ? "en-US" : "es-US", { dateStyle: "medium", timeZone: "America/New_York" }).format(order.createdAt) : "—"}</p>
        {state.action !== "contact" && <OrderWhatsAppButton orderNum={order.orderNum} compact />}
      </div>
    </details>
  </article>;
}

function ZellePaymentPanel({ order }: { order: Order }) {
  const { locale } = useI18n();
  const en = locale === "en";
  const store = useStoreConfig();
  const uploadProof = useZelleUpload();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState<"recipient" | "reference" | null>(null);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  async function copy(value: string, field: "recipient" | "reference") {
    setError("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setCopied(field);
    } catch {
      setCopied(null);
      setError(en ? "Hold the value above to select and copy it manually." : "Mantén pulsado el dato de arriba para seleccionarlo y copiarlo.");
    }
  }
  function choose(next: File | null) {
    if (!next) return;
    if (!next.type.startsWith("image/")) {
      setFile(null);
      setError(en ? "Choose a photo or screenshot." : "Selecciona una foto o captura.");
      return;
    }
    setFile(next); setError("");
  }
  async function send() {
    if (!file || sending.current || submitted) return;
    sending.current = true; setBusy(true); setError("");
    try {
      await uploadProof(order.id, file);
      setSubmitted(true);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : en ? "Couldn't upload receipt. Try again." : "No se pudo subir el comprobante.");
    } finally {
      sending.current = false; setBusy(false);
    }
  }

  return <section className={styles.zelleBox} aria-label={en ? "Pay by Zelle" : "Pagar por Zelle"}>
    {submitted ? <p className={styles.success} role="status">{en ? "Receipt received. NOT will verify the transfer. Do not pay again." : "Comprobante recibido. NOT verificará la transferencia. No vuelvas a pagar."}</p> : <>
      <p className={styles.zelleTitle}>{en ? "1 · Pay by Zelle" : "1 · Paga por Zelle"} · {fmtCents(order.totalCents)}</p>
      <p className={styles.zelleText}>{en ? "Open your bank app and send the transfer to these exact details:" : "Abre la app de tu banco y envía la transferencia a estos datos:"}</p>
      <div className={styles.zelleInfo}>
        <div className={styles.zelleRow}>
          <span className={styles.zelleLabel}>{en ? "Recipient name" : "Titular"}</span>
          <strong className={styles.zelleValue}>{store.zelleName}</strong>
        </div>
        <div className={styles.zelleRow}>
          <span className={styles.zelleLabel}>{en ? "Zelle email / Send to" : "Correo Zelle / Enviar a"}</span>
          <div className={styles.copyLine}>
            <span className={styles.zelleValue}>{store.zelleRecipient}</span>
            <button type="button" className={styles.copyButton} onClick={() => void copy(store.zelleRecipient, "recipient")}>
              {copied === "recipient" ? (en ? "Copied" : "Copiado") : (en ? "Copy" : "Copiar")}
            </button>
          </div>
        </div>
        <div className={styles.zelleRow}>
          <span className={styles.zelleLabel}>{en ? "Memo / order reference" : "Concepto / referencia"}</span>
          <div className={styles.copyLine}>
            <span className={styles.zelleValue}>{order.orderNum}</span>
            <button type="button" className={styles.copyButton} onClick={() => void copy(order.orderNum, "reference")}>
              {copied === "reference" ? (en ? "Copied" : "Copiado") : (en ? "Copy" : "Copiar")}
            </button>
          </div>
        </div>
      </div>
      <hr className={styles.zelleDivide}/>
      <p className={styles.zelleTitle}>{en ? "2 · Upload your receipt" : "2 · Sube tu comprobante"}</p>
      <p className={styles.zelleText}>{en
        ? "After paying, attach the bank confirmation showing the recipient, amount, date and confirmation number."
        : "Después de pagar, adjunta la captura del banco con destinatario, importe, fecha y número de confirmación."}</p>
      <div className={styles.uploadActions}>
        <input
          ref={fileInput} type="file" accept="image/*" disabled={busy}
          aria-label={en ? "Choose Zelle receipt photo" : "Elegir foto del comprobante Zelle"}
          style={{ display: "none" }}
          onChange={e => choose(e.target.files?.[0] ?? null)}
        />
        {file && <p className={styles.proofFile} role="status">{en ? "Selected" : "Seleccionado"}: {file.name}</p>}
        <button type="button" className={styles.actionButton} disabled={busy} onClick={() => file ? void send() : fileInput.current?.click()}>
          {busy ? (en ? "Sending receipt…" : "Enviando comprobante…") : file ? (en ? "Send receipt" : "Enviar comprobante") : (en ? "Choose receipt photo" : "Elegir foto del comprobante")}
        </button>
        <p className={styles.zelleText}>{en ? "Your order remains unpaid until we verify the bank transfer." : "El pedido sigue pendiente hasta verificar el dinero recibido en el banco."}</p>
      </div>
    </>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {order.checkoutMode !== "zelle-link" && <Link href={`/app/pay?order=${encodeURIComponent(order.id)}`} className={styles.textButton} style={{ textAlign: "center", textDecoration: "none" }}>
      {en ? "Pay another way" : "Pagar de otra forma"}
    </Link>}
  </section>;
}

