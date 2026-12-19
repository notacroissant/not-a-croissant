"use client";
import AuthenticatedPickupDetails from "@/components/portal/AuthenticatedPickupDetails";
import { canViewPickupDetails } from "@/lib/pickupDetails";
import PaidConfirmation from "@/components/portal/PaidConfirmation";
import OrderWhatsAppButton from "@/components/portal/OrderWhatsAppButton";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents } from "@/lib/format";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { orderDeliveryWindow, orderTimeWindowLabel } from "@/lib/serviceSchedule";
import { useI18n } from "@/context/I18nContext";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import { confirmationState } from "@/lib/orderState";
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
  const { getToken } = useAuth();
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

  const state = confirmationState(order);
  const paid = state === "paid";
  const reserved = state === "coordination";
  const acceptedReceipt = state === "zelleReview" && zelleOrderConfirmed(order);
  const canContinue = state === "pending" || state === "failed" || state === "zellePending";

  if (paid) return <PaidConfirmation order={order} />;

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 20px", gap: 14, overflowY: "auto", minHeight: 0, justifyContent: "flex-start", textAlign: "center" }}>
      {order && <GuestOrderNotice orderId={order.id} />}
      <div aria-hidden="true"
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
        {paid ? <Icon name="check" size={34} stroke={2.4} /> : <Icon name={state === "failed" ? "alert" : reserved ? "truck" : "clock"} size={34} />}
      </div>
      <h1 className="display" style={{ fontSize: 28, lineHeight: 1.15, margin: 0 }}>
        {t(`confirm.${state}Title`)}
      </h1>
      <div className="serif-italic" style={{ fontSize: 17, color: "var(--terracotta)" }}>
        {t("confirm.orderLine", { num: order.orderNum, total: fmtCents(order.totalCents) })}
      </div>
      <Chip tone={paid ? "green" : state === "zelleReview" ? "blue" : "amber"}>
        {t(paid ? "orders.paidConfirmed" : reserved ? "confirm.chipReserved" : state === "zelleReview" ? "confirm.chipZelle" : "confirm.unpaid")}
      </Chip>
      <div style={{ fontSize: 14, lineHeight: 1.6, maxWidth: 440, color: "rgb(var(--ink-rgb) / .8)" }}>
        <p role="status" style={{ margin: 0 }}>{t(acceptedReceipt ? "confirm.receiptAcceptedBody" : `confirm.${state}Body`)}</p>
        {paid && <p>{t(order.fulfillment === "delivery" ? "confirm.deliveryBody" : "confirm.pickupBody")}</p>}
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
      </div>
      {order && state !== "cancelled" && orderDeliveryWindow(order) && <p><strong>{orderTimeWindowLabel(order, locale)}</strong><br />{locale === "en" ? "Please have someone available to receive your order during this window." : "Asegúrate de que alguien pueda recibir el pedido durante todo el horario de reparto."}</p>}
      {order && canViewPickupDetails(order) && <AuthenticatedPickupDetails key={order.id} order={order} locale={locale} />}
      {canContinue && <Link href={`/app/pay?order=${order.id}`} className="btn btn-primary" style={{ minHeight: 48, padding: "14px 24px", maxWidth: "100%", whiteSpace: "normal" }}>
        {t(state === "zellePending" ? "confirm.continueZelle" : "confirm.continuePayment")}
      </Link>}
      <Link href="/app/orders" className="btn" style={{ padding: "14px 24px", minHeight: 48, maxWidth: "100%", whiteSpace: "normal", fontSize: 14, marginTop: 8 }}>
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



