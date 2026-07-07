"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { collection, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { STATUS_LABELS, statusActionLabel } from "@/lib/catalog";
import { describeItems, fmtCents, fmtCentsShort } from "@/lib/format";
import type { Order, OrderStatus } from "@/lib/types";

const PAY_LABEL: Record<string, string> = {
  apple: "Apple Pay",
  google: "Google Pay",
  card: "Tarjeta",
  venmo: "Venmo/Zelle",
};

export default function AdminPage() {
  const { user, profile, loading, isAdmin } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [ready, setReady] = useState(false);

  // Redirect non-admins once the profile has resolved.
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

  const activeOrders = orders.filter((o) => o.status < 3);
  const dozens = Math.ceil(activeOrders.reduce((a, o) => a + (o.dozens || 0), 0));
  const revenueCents = orders.reduce((a, o) => a + o.totalCents, 0);

  async function advance(o: Order) {
    if (o.status >= 3) return;
    await updateDoc(doc(db, "orders", o.id), { status: (o.status + 1) as OrderStatus });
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
        {/* stats */}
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

function AdminOrderCard({ order: o, onAdvance }: { order: Order; onAdvance: () => void }) {
  const chipBg =
    o.status === 0 ? "var(--cream-alt)" : o.status === 1 ? "var(--terracotta)" : o.status === 2 ? "var(--ink)" : "rgba(59,10,10,.08)";
  const chipC = o.status === 0 ? "var(--terracotta)" : o.status === 3 ? "rgba(59,10,10,.5)" : "var(--cream)";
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
        <div style={{ background: chipBg, color: chipC, borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700, letterSpacing: ".04em" }}>
          {STATUS_LABELS[o.status].toUpperCase()}
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.65)", margin: "6px 0 12px" }}>
        {describeItems(o.items)} · <b>{fmtCents(o.totalCents)}</b> · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}
        {o.paymentStatus === "paid" ? " ✓" : o.paymentStatus === "pending" ? " · pendiente" : ""}
        {o.fulfillment === "delivery" ? " · 🚗 delivery" : ""}
      </div>
      {o.status < 3 ? (
        <button onClick={go} className="btn btn-primary" disabled={busy} style={{ width: "100%", padding: 11, fontSize: 12.5 }}>
          {busy ? "..." : statusActionLabel(o.status)}
        </button>
      ) : (
        <div style={{ textAlign: "center", fontSize: 12, color: "rgba(59,10,10,.5)", padding: 4 }}>
          ✓ Entregado — ¡a disfrutar!
        </div>
      )}
    </div>
  );
}
