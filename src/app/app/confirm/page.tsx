"use client";

import { Suspense, useEffect, useState } from "react";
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

function ConfirmInner() {
  const params = useSearchParams();
  const orderId = params.get("order");
  const { clear } = useCart();
  const { getToken } = useAuth();
  const { t, locale } = useI18n();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);

  // Cart is empty after a successful order (covers the wallet-redirect flow too).
  useEffect(() => {
    clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!orderId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      // Safety net: reconcile the payment against Stripe first, so a missed webhook
      // never leaves a genuinely-paid order stuck as "pending". Best-effort.
      try {
        const token = await getToken();
        if (token) {
          await fetch("/api/orders/confirm-payment", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ orderId }),
          });
        }
      } catch {
        // ignore — fall through to read whatever state exists
      }
      try {
        const snap = await getDoc(doc(db, "orders", orderId));
        if (!cancelled && snap.exists()) setOrder({ id: snap.id, ...(snap.data() as Omit<Order, "id">) });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const reserved = !!order && order.fulfillment === "delivery" && order.paymentStatus !== "paid" && !order.confirmedDate;
  const paid = order?.paymentStatus === "paid";
  const confirmed = !!order && zelleOrderConfirmed(order);
  const zellePending = !!order && order.paymentMethod === "zelle" && order.paymentStatus !== "paid" && !reserved;

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", padding: "0 32px", gap: 14, textAlign: "center" }}>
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
      {loading ? (
        <div className="spinner" />
      ) : (
        <>
          <div className="serif-italic" style={{ fontSize: 17, color: "var(--terracotta)" }}>
            {order ? t("confirm.orderLine", { num: order.orderNum, total: fmtCents(order.totalCents) }) : t("confirm.registered")}
          </div>
          {reserved ? (
            <Chip tone="amber" icon={<Icon name="lock" size={13} stroke={2.2} />}>{t("confirm.chipReserved")}</Chip>
          ) : paid ? (
            <Chip tone="green" icon={<Icon name="check" size={14} stroke={2.4} />}>{t("orders.paidConfirmed")}</Chip>
          ) : confirmed ? (
            <Chip tone="green" icon={<Icon name="check" size={14} />}>{locale === "en" ? "Receipt accepted" : "Comprobante aceptado"}</Chip>
          ) : zellePending ? (
            <Chip tone="blue" icon={<Icon name="bank" size={13} stroke={2} />}>{t("confirm.chipZelle")}</Chip>
          ) : null}
        </>
      )}
      <div style={{ fontSize: 13.5, lineHeight: 1.6, color: "rgb(var(--ink-rgb) / .7)" }}>
        {reserved ? (
          <>
            <b>{t("confirm.reservedBodyBold")}</b> {order?.checkoutMode === "zelle-link" ? (locale === "en" ? "We will confirm your delivery and send you a link with Zelle payment instructions." : "Confirmaremos la entrega y te enviaremos un enlace con las instrucciones para pagar por Zelle.") : t("confirm.reservedBodyRest")}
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
              : t("confirm.zellePending")}
          </>
        )}
      </div>
      {order?.checkoutMode === "zelle-link" && order.zelleProofUrl && !paid && !order.cancelledAt && <ZelleOrderStatus order={order} />}
      <Link href="/app/orders" className="btn btn-primary" style={{ padding: "15px 34px", fontSize: 14, marginTop: 8 }}>
        {t("confirm.viewStatus")}
      </Link>
      <Link href="/app" style={{ fontSize: 13, fontWeight: 700, color: "var(--terracotta)" }}>
        {t("confirm.keepShopping")}
      </Link>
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
