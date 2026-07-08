"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useCart, type CartQty } from "@/context/CartContext";
import { customerSteps, progressPercent, statusNote } from "@/lib/catalog";
import { describeItems, fmtCents, formatAddress, formatOrderDate } from "@/lib/format";
import { mapsEnabled } from "@/lib/maps";
import LiveDeliveryMap from "@/components/portal/LiveDeliveryMap";
import type { Fulfillment, Order } from "@/lib/types";

export default function OrdersPage() {
  const { user } = useAuth();
  const { setCart } = useCart();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    // No orderBy → avoids a composite index; we sort client-side by createdAt.
    const q = query(collection(db, "orders"), where("userId", "==", user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
        .sort((a, b) => b.createdAt - a.createdAt);
      setOrders(list);
      setLoading(false);
    });
    return unsub;
  }, [user]);

  const active = orders.filter((o) => o.status < 4);
  const past = orders.filter((o) => o.status === 4);

  function repeat(o: Order) {
    const qty: CartQty = { cf: 0, cz: 0, dl: 0, jq: 0 };
    for (const i of o.items) qty[i.productId] = (qty[i.productId] || 0) + i.qty;
    setCart(qty);
    router.push("/app/checkout");
  }

  return (
    <>
      <div style={{ padding: "14px 20px 4px" }}>
        <div className="display" style={{ fontSize: 22 }}>
          Mis pedidos
        </div>
      </div>
      <div style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {loading ? (
          <div style={{ display: "grid", placeItems: "center", padding: 40 }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            {active.length === 0 ? (
              <div style={{ textAlign: "center", padding: "26px 20px", color: "rgba(59,10,10,.55)", fontSize: 13.5, flex: "none" }}>
                No tienes pedidos activos.
                <br />
                <span onClick={() => router.push("/app")} style={{ color: "var(--terracotta)", fontWeight: 700, cursor: "pointer" }}>
                  Ordena la horneada del viernes →
                </span>
              </div>
            ) : (
              active.map((o) => <ActiveOrderCard key={o.id} order={o} />)
            )}

            {past.length > 0 && (
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none" }}>
                Anteriores
              </div>
            )}
            {past.map((o) => (
              <div key={o.id} className="card" style={{ padding: "15px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                    {o.orderNum} · {formatOrderDate(o.createdAt)}
                  </div>
                  <div style={{ fontSize: 12, color: "rgba(59,10,10,.6)", marginTop: 2 }}>
                    {describeItems(o.items)} · {fmtCents(o.totalCents)}
                  </div>
                </div>
                <button
                  onClick={() => repeat(o)}
                  className="btn"
                  style={{ border: "1px solid var(--terracotta)", background: "transparent", color: "var(--terracotta)", padding: "8px 14px", fontSize: 12 }}
                >
                  Repetir
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

/** Live driver tracking shown to the customer while an order is "En camino". */
function DeliveryTracker({ order }: { order: Order }) {
  const [driver, setDriver] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "driverLocations", order.id), (snap) => {
      const d = snap.data();
      if (d && d.active && typeof d.lat === "number" && typeof d.lng === "number") {
        setDriver({ lat: d.lat, lng: d.lng });
      } else {
        setDriver(null);
      }
    });
    return unsub;
  }, [order.id]);

  if (!mapsEnabled()) return null;

  const a = order.address;
  const dest = a && a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null;

  return (
    <>
      <LiveDeliveryMap driver={driver} destination={dest} />
      <div style={{ fontSize: 11, opacity: 0.75, marginTop: 6 }}>
        {driver ? "🚗 Seguí a tu repartidor en vivo" : "Esperando la ubicación del repartidor…"}
      </div>
    </>
  );
}

function ActiveOrderCard({ order: o }: { order: Order }) {
  const gold = "var(--gold)";
  const dim = "rgba(246,239,228,.5)";
  const fulfillment = o.fulfillment as Fulfillment;
  const steps = customerSteps(fulfillment);
  const note = statusNote(o.status, fulfillment);
  return (
    <div style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 20, padding: "18px 20px", flex: "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--gold)" }}>
          Pedido {o.orderNum} · {fulfillment === "delivery" ? "delivery" : "pickup"}
        </span>
        <span style={{ fontSize: 11.5, opacity: 0.7 }}>{formatOrderDate(o.createdAt)}</span>
      </div>
      <div style={{ fontWeight: 700, fontSize: 14.5, margin: "9px 0 16px" }}>{describeItems(o.items)}</div>
      <div style={{ height: 5, background: "rgba(246,239,228,.2)", borderRadius: 99, overflow: "hidden" }}>
        <div style={{ height: "100%", background: "var(--gold)", borderRadius: 99, width: progressPercent(o.status, fulfillment) + "%", transition: "width .4s ease" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, fontWeight: 700, marginTop: 7 }}>
        {steps.map((s) => (
          <span key={s.status} style={{ color: o.status >= s.status ? gold : dim }}>
            {s.label}
          </span>
        ))}
      </div>
      {note && (
        <div className="serif-italic" style={{ fontSize: 13.5, color: "var(--gold)", marginTop: 12 }}>
          {note}
        </div>
      )}
      {fulfillment === "delivery" && o.address && (
        <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 8 }}>📍 {formatAddress(o.address)}</div>
      )}
      {fulfillment === "delivery" && o.status === 3 && <DeliveryTracker order={o} />}
      {o.paymentStatus === "pending" && o.paymentMethod === "venmo" && (
        <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 8 }}>💬 Pago pendiente — coordinamos por DM</div>
      )}
    </div>
  );
}
