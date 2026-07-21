"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents } from "@/lib/format";
import { useCart } from "@/context/CartContext";
import type { Order } from "@/lib/types";

function ConfirmInner() {
  const params = useSearchParams();
  const orderId = params.get("order");
  const { clear } = useCart();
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
    getDoc(doc(db, "orders", orderId))
      .then((snap) => {
        if (snap.exists()) setOrder({ id: snap.id, ...(snap.data() as Omit<Order, "id">) });
      })
      .finally(() => setLoading(false));
  }, [orderId]);

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", padding: "0 32px", gap: 14, textAlign: "center" }}>
      <div
        style={{
          width: 88,
          height: 88,
          borderRadius: "50%",
          background: "var(--ink)",
          color: "var(--gold)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 40,
        }}
      >
        ✓
      </div>
      <div className="display" style={{ fontSize: 28, lineHeight: 1.05 }}>
        ¡Pedido<br />recibido!
      </div>
      {loading ? (
        <div className="spinner" />
      ) : (
        <div className="serif-italic" style={{ fontSize: 17, color: "var(--terracotta)" }}>
          {order ? `Pedido ${order.orderNum} · ${fmtCents(order.totalCents)}` : "Tu pedido fue registrado"}
        </div>
      )}
      <div style={{ fontSize: 13.5, lineHeight: 1.6, color: "rgba(59,10,10,.7)" }}>
        Te confirmamos personalmente en pocas horas. Tu medialuna empieza su proceso de 72 horas — sin atajos.
        {order?.fulfillment === "delivery" && order?.paymentStatus === "pending" && (
          <>
            <br />
            <br />
            🚗 <b>Pedido reservado.</b> Te confirmamos la fecha de entrega y después habilitamos el pago desde “Mis pedidos”.
          </>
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
        {order?.paymentMethod === "zelle" && (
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
