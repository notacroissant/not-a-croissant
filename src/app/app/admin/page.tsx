"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { STATUS_LABELS, statusActionLabel } from "@/lib/catalog";
import { describeItems, fmtCents, fmtCentsShort, formatAddress, mapsUrl } from "@/lib/format";
import type { Fulfillment, Order } from "@/lib/types";

const PAY_LABEL: Record<string, string> = {
  apple: "Apple Pay",
  google: "Google Pay",
  card: "Tarjeta",
  venmo: "Venmo/Zelle",
};

export default function AdminPage() {
  const { user, profile, loading, isAdmin, getToken } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!loading && profile && !isAdmin) router.replace("/app");
  }, [loading, profile, isAdmin, router]);

  useEffect(() => {
    if (!user || !isAdmin) return;
    const unsub = onSnapshot(collection(db, "orders"), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
        .sort((a, b) => b.createdAt - a.createdAt);
      setOrders(list);
      setReady(true);
    });
    return unsub;
  }, [user, isAdmin]);

  if (loading || (profile && !isAdmin)) {
    return <div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>;
  }

  const activeOrders = orders.filter((o) => o.status < 4);
  const dozens = Math.ceil(activeOrders.reduce((a, o) => a + (o.dozens || 0), 0));
  const revenueCents = orders.reduce((a, o) => a + o.totalCents, 0);

  async function advance(o: Order) {
    const token = await getToken();
    if (!token) return;
    await fetch("/api/orders/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: o.id }),
    });
    // The onSnapshot listener reflects the new status live.
  }

  return (
    <>
      <div style={{ padding: "14px 20px 4px", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="display" style={{ fontSize: 22 }}>
          Obrador
        </div>
        <Link href="/app" className="serif-italic" style={{ fontSize: 14, color: "var(--terracotta)" }}>
          ver tienda →
        </Link>
      </div>

      <div style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        <div style={{ display: "flex", gap: 10, flex: "none" }}>
          <Stat value={String(activeOrders.length)} label="Activos" dark />
          <Stat value={String(dozens)} label="Docenas" />
          <Stat value={fmtCentsShort(revenueCents)} label="Semana" />
        </div>

        <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none" }}>
          Pedidos de la horneada
        </div>

        {!ready ? (
          <div style={{ display: "grid", placeItems: "center", padding: 30 }}><div className="spinner" /></div>
        ) : orders.length === 0 ? (
          <div style={{ textAlign: "center", color: "rgba(59,10,10,.55)", fontSize: 13.5, padding: 24 }}>
            Todavía no hay pedidos.
          </div>
        ) : (
          orders.map((o) => <AdminOrderCard key={o.id} order={o} onAdvance={() => advance(o)} />)
        )}
      </div>
    </>
  );
}

function Stat({ value, label, dark }: { value: string; label: string; dark?: boolean }) {
  return (
    <div
      className={dark ? undefined : "card"}
      style={{
        flex: 1,
        borderRadius: 16,
        padding: 14,
        textAlign: "center",
        background: dark ? "var(--ink)" : "#fff",
        color: dark ? "var(--cream)" : undefined,
        boxShadow: dark ? undefined : "var(--card-shadow)",
      }}
    >
      <div className="display" style={{ fontSize: 24, color: dark ? "var(--gold)" : "var(--terracotta)" }}>
        {value}
      </div>
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: ".08em",
          textTransform: "uppercase",
          color: dark ? undefined : "rgba(59,10,10,.6)",
          opacity: dark ? 0.8 : 1,
          marginTop: 2,
        }}
      >
        {label}
      </div>
    </div>
  );
}

// Chip background/text per status 0..4.
const CHIP_BG = ["var(--cream-alt)", "var(--terracotta)", "var(--ink)", "var(--gold)", "rgba(59,10,10,.08)"];
const CHIP_C = ["var(--terracotta)", "var(--cream)", "var(--cream)", "var(--maroon)", "rgba(59,10,10,.5)"];

function AdminOrderCard({ order: o, onAdvance }: { order: Order; onAdvance: () => void }) {
  const fulfillment = o.fulfillment as Fulfillment;
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    try {
      await onAdvance();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: "16px 18px", flex: "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>
          {o.orderNum} · {o.customerName}
        </div>
        <div style={{ background: CHIP_BG[o.status], color: CHIP_C[o.status], borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700, letterSpacing: ".04em" }}>
          {STATUS_LABELS[o.status].toUpperCase()}
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.65)", margin: "6px 0 10px" }}>
        {describeItems(o.items)} · <b>{fmtCents(o.totalCents)}</b> · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}
        {o.paymentStatus === "paid" ? " ✓" : o.paymentStatus === "pending" ? " · pendiente" : ""}
      </div>

      {/* Fulfillment detail */}
      {fulfillment === "delivery" && o.address ? (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}>🚗 Delivery</div>
          <div style={{ color: "rgba(59,10,10,.75)", marginTop: 2 }}>{formatAddress(o.address)}</div>
          {o.address.instructions && (
            <div style={{ color: "rgba(59,10,10,.6)", fontStyle: "italic", marginTop: 2 }}>“{o.address.instructions}”</div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <a href={mapsUrl(o.address)} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "var(--ink)", color: "var(--cream)", padding: "8px 10px", fontSize: 12 }}>
              🗺️ Mapa
            </a>
            {o.customerPhone && (
              <a href={`tel:${o.customerPhone}`} className="btn" style={{ flex: 1, background: "#fff", border: "1px solid rgba(59,10,10,.25)", color: "var(--ink)", padding: "8px 10px", fontSize: 12 }}>
                📞 Llamar
              </a>
            )}
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: "rgba(59,10,10,.55)", marginBottom: 12 }}>
          📍 Pickup{o.pickupDate ? ` · ${o.pickupDate}` : ""}
        </div>
      )}

      {o.status < 4 ? (
        <button onClick={go} className="btn btn-primary" disabled={busy} style={{ width: "100%", padding: 11, fontSize: 12.5 }}>
          {busy ? "..." : statusActionLabel(o.status, fulfillment)}
        </button>
      ) : (
        <div style={{ textAlign: "center", fontSize: 12, color: "rgba(59,10,10,.5)", padding: 4 }}>
          ✓ {fulfillment === "delivery" ? "Entregado" : "Retirado"} — ¡a disfrutar!
        </div>
      )}
    </div>
  );
}
