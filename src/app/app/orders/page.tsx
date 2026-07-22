"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useCart, type CartQty } from "@/context/CartContext";
import { customerSteps, progressPercent, statusNote } from "@/lib/catalog";
import { describeItems, fmtCents, formatAddress, formatOrderDate } from "@/lib/format";
import { liveTrackingEnabled } from "@/lib/maps";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import Chip from "@/components/ui/Chip";
import Icon from "@/components/ui/Icon";
import { SkeletonCard } from "@/components/ui/Skeleton";
import PageHeader from "@/components/ui/PageHeader";
import { needsAction } from "@/lib/orderState";
import type { Fulfillment, Order } from "@/lib/types";

// Maps pull in @googlemaps/js-api-loader — load only when a delivery is being tracked.
const LiveDeliveryMap = dynamic(() => import("@/components/portal/LiveDeliveryMap"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 180, borderRadius: 14, marginTop: 8 }} />,
});

export default function OrdersPage() {
  const { user } = useAuth();
  const { setCart } = useCart();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    // No orderBy → avoids a composite index; we sort client-side by createdAt.
    const q = query(collection(db, "orders"), where("userId", "==", user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
          .sort((a, b) => b.createdAt - a.createdAt);
        setOrders(list);
        setError("");
        setLoading(false);
      },
      (err) => {
        console.error("[orders] listener failed", err);
        setError("No pudimos cargar tus pedidos. Revisá tu conexión y recargá.");
        setLoading(false);
      }
    );
    return unsub;
  }, [user]);

  const active = orders.filter((o) => o.status < 4);
  const toPay = active.filter(needsAction);
  const inProgress = active.filter((o) => !needsAction(o));
  const past = orders.filter((o) => o.status === 4);

  function repeat(o: Order) {
    const qty: CartQty = { cf: 0, cz: 0, dl: 0, jq: 0 };
    for (const i of o.items) qty[i.productId] = (qty[i.productId] || 0) + i.qty;
    setCart(qty);
    router.push("/app/checkout");
  }

  return (
    <>
      <PageHeader eyebrow="Tu actividad" title="Mis pedidos" />
      <div style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {error && (
          <div className="card" style={{ padding: "12px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13, color: "var(--terracotta)" }}>
            ⚠ {error}
          </div>
        )}
        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <SkeletonCard height={150} />
            <SkeletonCard height={150} />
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
              <>
                {toPay.length > 0 && (
                  <>
                    <GroupLabel icon={<Icon name="lock" size={13} stroke={2.2} color="var(--terracotta)" />} count={toPay.length}>
                      Necesitan tu acción
                    </GroupLabel>
                    {toPay.map((o) => <ActiveOrderCard key={o.id} order={o} />)}
                  </>
                )}
                {inProgress.length > 0 && (
                  <>
                    <GroupLabel count={inProgress.length}>En preparación</GroupLabel>
                    {inProgress.map((o) => <ActiveOrderCard key={o.id} order={o} />)}
                  </>
                )}
              </>
            )}

            {past.length > 0 && (
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none", marginTop: 4 }}>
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

  if (!liveTrackingEnabled()) return null;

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
  const note = statusNote(o.status, fulfillment, o.paymentStatus === "paid");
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
      {o.confirmedDate ? (
        <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 8, color: "var(--gold)", fontWeight: 700 }}>📅 Fecha confirmada: {o.confirmedDate} ✅</div>
      ) : o.pickupDate ? (
        <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 8 }}>📅 Fecha preferida (a coordinar): {o.pickupDate}</div>
      ) : null}
      {fulfillment === "delivery" && o.address && (
        <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 8 }}>📍 {formatAddress(o.address)}</div>
      )}
      {fulfillment === "delivery" && o.status === 3 && <DeliveryTracker order={o} />}

      {/* Payment status / action — visually distinct per state */}
      {o.cancelledAt ? (
        <ChipRow><Chip dark tone="gray" icon={<Icon name="x" size={13} stroke={2.4} />}>Pedido cancelado</Chip></ChipRow>
      ) : o.paymentStatus === "paid" ? (
        <ChipRow><Chip dark tone="green" icon={<Icon name="check" size={13} stroke={2.4} />}>Pago confirmado</Chip></ChipRow>
      ) : fulfillment === "delivery" ? (
        !o.confirmedDate ? (
          <div style={{ marginTop: 10 }}>
            <Chip dark tone="amber" icon={<Icon name="lock" size={12} stroke={2.2} />}>Reservado · sin pagar</Chip>
            <div style={{ fontSize: 11.5, opacity: 0.7, marginTop: 6 }}>
              Todavía no pagaste nada. Te avisamos cuando confirmemos la fecha para habilitar el pago.
            </div>
          </div>
        ) : o.paymentMethod === "zelle" && o.zelleProofUrl ? (
          <ChipRow><Chip dark tone="blue" icon={<Icon name="bank" size={13} stroke={2} />}>Comprobante recibido · verificando</Chip></ChipRow>
        ) : (
          <PayNowLink id={o.id} totalCents={o.totalCents} />
        )
      ) : o.paymentMethod === "zelle" && o.zelleProofUrl ? (
        <ChipRow><Chip dark tone="blue" icon={<Icon name="bank" size={13} stroke={2} />}>Comprobante recibido · verificando</Chip></ChipRow>
      ) : o.paymentMethod === "zelle" ? (
        <ZellePending order={o} />
      ) : (
        // Pickup with an unfinished online payment — let them complete it.
        <PayNowLink id={o.id} totalCents={o.totalCents} />
      )}
    </div>
  );
}

function ChipRow({ children }: { children: React.ReactNode }) {
  return <div style={{ marginTop: 10 }}>{children}</div>;
}

/** Section header for a group of orders, with an optional icon and a count pill. */
function GroupLabel({ children, count, icon }: { children: React.ReactNode; count?: number; icon?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 4, flex: "none" }}>
      {icon}
      <span className="section-label">{children}</span>
      {count != null && (
        <span style={{ background: "var(--cream-alt)", color: "var(--terracotta)", borderRadius: 999, fontSize: 11, fontWeight: 700, padding: "1px 8px" }}>
          {count}
        </span>
      )}
    </div>
  );
}

function PayNowLink({ id, totalCents }: { id: string; totalCents: number }) {
  return (
    <Link
      href={`/app/pay?order=${id}`}
      style={{ display: "block", textAlign: "center", background: "var(--gold)", color: "var(--maroon)", padding: "11px", fontSize: 13, fontWeight: 700, borderRadius: 12, marginTop: 10 }}
    >
      💳 Pagar ahora — {fmtCents(totalCents)}
    </Link>
  );
}

/** Zelle payment status + inline receipt upload for a pending order. */
function ZellePending({ order: o }: { order: Order }) {
  const uploadProof = useZelleUpload();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFile(f: File | null) {
    if (!f) return;
    setBusy(true);
    setError("");
    try {
      await uploadProof(o.id, f);
      // onSnapshot refreshes the card with zelleProofUrl set.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (o.zelleProofUrl) {
    return (
      <div style={{ fontSize: 11.5, opacity: 0.8, marginTop: 8 }}>
        🏦 Comprobante recibido — verificando tu pago por Zelle.
      </div>
    );
  }

  return (
    <div style={{ marginTop: 10 }}>
      <input ref={inputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      <button
        onClick={() => inputRef.current?.click()}
        className="btn"
        disabled={busy}
        style={{ width: "100%", background: "var(--gold)", color: "var(--maroon)", padding: "10px", fontSize: 12.5, fontWeight: 700 }}
      >
        {busy ? "Subiendo…" : "🏦 Subir comprobante de Zelle"}
      </button>
      {error && <div style={{ fontSize: 11, color: "var(--gold)", marginTop: 6 }}>{error}</div>}
    </div>
  );
}
