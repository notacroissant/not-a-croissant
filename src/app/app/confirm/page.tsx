"use client";
import OrderWhatsAppButton from "@/components/portal/OrderWhatsAppButton";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents } from "@/lib/format";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import ZelleOrderStatus from "@/components/portal/ZelleOrderStatus";
import GuestOrderNotice from "@/components/portal/GuestOrderNotice";
import Chip from "@/components/ui/Chip";
import Icon from "@/components/ui/Icon";
import type { Order } from "@/lib/types";
import { consumeCheckoutOrder } from "@/lib/checkoutCart";
import { CONFIRM_TOKEN_WAIT_MS, CONFIRM_PAYMENT_WAIT_MS, CONFIRM_ORDER_WAIT_MS, withConfirmationDeadline } from "@/lib/confirmationLoad";

function ConfirmInner() {
  const params = useSearchParams();
  const orderId = params.get("order");
  const { clear, lines } = useCart();
  const { getToken, isGuest } = useAuth();
  const { t, locale } = useI18n();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<"missing" | "unavailable" | "cancelled" | null>(null);
  const [retry, setRetry] = useState(0);
  const current = useRef({ clear, lines, getToken });
  current.current = { clear, lines, getToken };

  useEffect(() => {
    setOrder(null);
    setLoadError(null);
    if (!orderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      setLoadError("missing");
      setLoading(false);
      return;
    }
    setLoading(true);
    const lifecycle = new AbortController(), paymentRequest = new AbortController();
    (async () => {
      // Safety net: reconcile the payment against Stripe first, so a missed webhook
      // never leaves a genuinely-paid order stuck as "pending". Best-effort.
      try {
        const token = await withConfirmationDeadline(current.current.getToken(), CONFIRM_TOKEN_WAIT_MS, lifecycle.signal);
        if (lifecycle.signal.aborted) return;
        if (token) {
          try {
            await withConfirmationDeadline(fetch("/api/orders/confirm-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ orderId }),
              signal: paymentRequest.signal,
            }), CONFIRM_PAYMENT_WAIT_MS, lifecycle.signal);
          } finally { paymentRequest.abort(); }
        }
      } catch {
        // ignore — fall through to read whatever state exists
      }
      if (lifecycle.signal.aborted) return;
      try {
        const snap = await withConfirmationDeadline(getDoc(doc(db, "orders", orderId)), CONFIRM_ORDER_WAIT_MS, lifecycle.signal);
        if (lifecycle.signal.aborted) return;
        if (!snap.exists()) {
          setLoadError("missing");
          return;
        }
        const loaded = { ...(snap.data() as Omit<Order, "id">), id: snap.id };
        if (loaded.cancelledAt || loaded.paymentStatus === "refunded") {
          setLoadError("cancelled");
          return;
        }
        setOrder(loaded);
        // A same-tab Stripe return may clear the checkout it belongs to. Matching
        // products alone would also erase a new, identical basket from an old URL.
        if (consumeCheckoutOrder(orderId, current.current.lines, loaded.items)) {
          current.current.clear();
        }
      } catch {
        if (!lifecycle.signal.aborted) setLoadError("unavailable");
      } finally {
        if (!lifecycle.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      lifecycle.abort();
      paymentRequest.abort();
    };
  }, [orderId, retry]);

  if (loading) return <div role="status" style={{ flex: 1, display: "grid", placeContent: "center", justifyItems: "center", gap: 16, padding: 32 }}><div className="spinner" /><p>{t("confirm.checking")}</p></div>;
  if (loadError || !order) return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 32, gap: 16 }}>
      <h1 className="display" style={{ fontSize: 28 }}>{t(loadError === "cancelled" ? "confirm.cancelledTitle" : "confirm.unavailableTitle")}</h1>
      <p role="alert" style={{ maxWidth: 420, lineHeight: 1.6 }}>{t(loadError === "cancelled" ? "confirm.cancelledBody" : "confirm.unavailableBody")}</p>
      {loadError === "unavailable" && <button type="button" className="btn btn-primary" onClick={() => setRetry(n => n + 1)}>{t("confirm.retry")}</button>}
      <Link href="/app/orders" className="btn btn-primary">{t("confirm.viewStatus")}</Link>
      <Link href="/app">{t("confirm.keepShopping")}</Link>
    </div>
  );

  const reserved = !!order && order.fulfillment === "delivery" && order.paymentStatus !== "paid" && !order.confirmedDate;
  const paid = order?.paymentStatus === "paid";
  const confirmed = !!order && zelleOrderConfirmed(order);
  const zellePending = !!order && order.paymentMethod === "zelle" && order.paymentStatus !== "paid" && !reserved;

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 20px", gap: 14, overflowY: "auto", minHeight: 0, justifyContent: "flex-start", textAlign: "center" }}>
      {order && <GuestOrderNotice orderId={order.id} />}
      <div
        style={{
          width: 88,
          height: 88,
          borderRadius: "50%",
          background: reserved ? "var(--gold)" : "var(--ink)",
          color: reserved ? "var(--maroon)" : "var(--gold)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 40,
        }}
      >
        {reserved ? <Icon name="truck" size={34} /> : <Icon name="check" size={34} stroke={2.4} />}
      </div>
      <div className="display" style={{ fontSize: 28, lineHeight: 1.05 }}>
        {confirmed ? (locale === "en" ? "Order confirmed" : "Pedido confirmado") : reserved ? <>{t("confirm.reservedTitle1")}<br />{t("confirm.reservedTitle2")}</> : <>{t("confirm.receivedTitle1")}<br />{t("confirm.receivedTitle2")}</>}
      </div>
        <>
          <div className="serif-italic" style={{ fontSize: 17, color: "var(--terracotta)" }}>
            {t("confirm.orderLine", { num: order.orderNum, total: fmtCents(order.totalCents) })}
          </div>
          {reserved ? (
            <Chip tone="amber" icon={<Icon name="lock" size={13} stroke={2.2} />}>{t("confirm.chipReserved")}</Chip>
          ) : paid ? (
            <Chip tone="green" icon={<Icon name="check" size={14} stroke={2.4} />}>{t("orders.paidConfirmed")}</Chip>
          ) : confirmed ? (
            <Chip tone="green" icon={<Icon name="check" size={14} />}>{locale === "en" ? "Receipt accepted" : "Comprobante aceptado"}</Chip>
          ) : zellePending ? (
            <Chip tone={order.zelleProofUrl ? "blue" : "amber"} icon={<Icon name="bank" size={13} stroke={2} />}>{t(order.zelleProofUrl ? "confirm.chipZelle" : "confirm.chipZellePending")}</Chip>
          ) : null}
        </>
      <div style={{ fontSize: 13.5, lineHeight: 1.6, color: "rgb(var(--ink-rgb) / .7)" }}>
        {reserved ? (
          <>
            <b>{t("confirm.reservedBodyBold")}</b> {order?.checkoutMode === "zelle-link" ? (locale === "en" ? "We will confirm your delivery and send you a link with Zelle payment instructions." : "Confirmaremos la entrega y te enviaremos un enlace con las instrucciones para pagar por Zelle.") : t(isGuest ? "checkout.reserveGuestRest" : "confirm.reservedBodyRest")}
          </>
        ) : confirmed ? (
          <>{locale === "en" ? "Your order is booked for the date below." : "Tu pedido queda reservado para la fecha indicada."}</>
        ) : order?.fulfillment === "delivery" ? (
          <>{t("confirm.deliveryBody")}</>
        ) : (
          <>{t("confirm.pickupBody")}</>
        )}
        {order?.confirmedDate ? (
          <>
            <br />
            <br />
            <Icon name="calendar" size={13} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} />{t("confirm.dateConfirmedLabel")} <b>{order.confirmedDate}</b> <Icon name="check" size={14} stroke={2.4} style={{ display: "inline-block", verticalAlign: "-2px" }} />
          </>
        ) : order?.pickupDate ? (
          <>
            <br />
            <br />
            <Icon name="calendar" size={13} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} />{t("confirm.datePreferredLabel")} <b>{order.pickupDate}</b> {t("confirm.datePreferredNote")}
          </>
        ) : null}
        {!reserved && !confirmed && order?.paymentMethod === "zelle" && (
          <>
            <br />
            <br />
            {order.zelleProofUrl
              ? t("confirm.zelleReceived")
              : t(isGuest ? "confirm.zellePendingGuest" : "confirm.zellePending")}
          </>
        )}
      </div>
      {order?.checkoutMode === "zelle-link" && order.zelleProofUrl && !paid && !order.cancelledAt && <ZelleOrderStatus order={order} />}
      <Link href="/app/orders" className="btn btn-primary" style={{ padding: "15px 34px", fontSize: 14, marginTop: 8 }}>
        {t("confirm.viewStatus")}
      </Link>
      <OrderWhatsAppButton orderNum={order.orderNum} />
      <Link href="/app" style={{ fontSize: 13, fontWeight: 700, color: "var(--terracotta)" }}>
        {t("confirm.keepShopping")}
      </Link>
      <a href="mailto:orders@notacroissant.com" style={{ fontSize: 12, color: "var(--text-faint)" }}>orders@notacroissant.com</a>
    </div>
  );
}

export default function ConfirmPage() {
  return (
    <Suspense fallback={<div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>}>
      <ConfirmInner />
    </Suspense>
  );
}


