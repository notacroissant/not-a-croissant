"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents } from "@/lib/format";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import Chip from "@/components/ui/Chip";
import Icon from "@/components/ui/Icon";
import type { Order } from "@/lib/types";

function ConfirmInner() {
  const params = useSearchParams();
  const orderId = params.get("order");
  const { clear } = useCart();
  const { getToken } = useAuth();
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
  const zellePending = !!order && order.paymentMethod === "zelle" && order.paymentStatus !== "paid" && !reserved;

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", padding: "0 32px", gap: 14, textAlign: "center" }}>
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
        {reserved ? "🚗" : "✓"}
      </div>
      <div className="display" style={{ fontSize: 28, lineHeight: 1.05 }}>
        {reserved ? <>¡Reserva<br />hecha!</> : <>¡Pedido<br />recibido!</>}
      </div>
      {loading ? (
        <div className="spinner" />
      ) : (
        <>
          <div className="serif-italic" style={{ fontSize: 17, color: "var(--terracotta)" }}>
            {order ? `Pedido ${order.orderNum} · ${fmtCents(order.totalCents)}` : "Tu pedido fue registrado"}
          </div>
          {reserved ? (
            <Chip tone="amber" icon={<Icon name="lock" size={13} stroke={2.2} />}>Reservado · todavía no pagaste</Chip>
          ) : paid ? (
            <Chip tone="green" icon={<Icon name="check" size={14} stroke={2.4} />}>Pago confirmado</Chip>
          ) : zellePending ? (
            <Chip tone="blue" icon={<Icon name="bank" size={13} stroke={2} />}>Pago por Zelle en verificación</Chip>
          ) : null}
        </>
      )}
      <div style={{ fontSize: 13.5, lineHeight: 1.6, color: "rgba(59,10,10,.7)" }}>
        {reserved ? (
          <>
            <b>No te cobramos nada todavía.</b> Confirmamos la fecha de entrega y recién ahí habilitamos el pago (tarjeta o Zelle) desde “Mis pedidos”.
          </>
        ) : order?.fulfillment === "delivery" ? (
          <>Te avisamos cuando tu pedido salga para tu dirección. Gracias por elegir hecho a mano. 🥐</>
        ) : (
          <>Te avisamos cuando tu horneada esté lista para retirar. Gracias por elegir hecho a mano. 🥐</>
        )}
        {order?.confirmedDate ? (
          <>
            <br />
            <br />
            📅 Fecha confirmada: <b>{order.confirmedDate}</b> ✅
          </>
        ) : order?.pickupDate ? (
          <>
            <br />
            <br />
            📅 Fecha preferida: <b>{order.pickupDate}</b> — coordinamos la fecha final por WhatsApp/DM.
          </>
        ) : null}
        {!reserved && order?.paymentMethod === "zelle" && (
          <>
            <br />
            <br />
            {order.zelleProofUrl
              ? "Recibimos tu comprobante de Zelle. Lo verificamos y te confirmamos el pago a la brevedad. ✓"
              : "Pago por Zelle pendiente. Cuando lo envíes, subí la foto del comprobante desde “Mis pedidos” para que lo verifiquemos."}
          </>
        )}
      </div>
      <Link href="/app/orders" className="btn btn-primary" style={{ padding: "15px 34px", fontSize: 14, marginTop: 8 }}>
        Ver estado del pedido
      </Link>
      <Link href="/app" style={{ fontSize: 13, fontWeight: 700, color: "var(--terracotta)" }}>
        Seguir comprando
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
