"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { collection, doc, onSnapshot, query, setDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { STATUS_LABELS, statusActionLabel } from "@/lib/catalog";
import { describeItems, formatAddress, mapsUrl } from "@/lib/format";
import { liveTrackingEnabled } from "@/lib/maps";
import type { Order } from "@/lib/types";

export default function DriverPage() {
  const { user, profile, loading, isDriver, getToken } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [ready, setReady] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [gpsError, setGpsError] = useState("");

  // Keep the current in-transit order ids in a ref so the geolocation callback
  // (registered once) always writes to the latest set.
  const enRouteIdsRef = useRef<string[]>([]);
  const watchId = useRef<number | null>(null);

  useEffect(() => {
    if (!loading && profile && !isDriver) router.replace("/app");
  }, [loading, profile, isDriver, router]);

  useEffect(() => {
    if (!user || !isDriver) return;
    const q = query(collection(db, "orders"), where("fulfillment", "==", "delivery"));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
          .sort((a, b) => b.createdAt - a.createdAt);
        setOrders(list);
        setReady(true);
      },
      (err) => {
        console.error("[driver] listener failed", err);
        setReady(true);
      }
    );
    return unsub;
  }, [user, isDriver]);

  const queue = orders.filter((o) => o.status === 2 || o.status === 3);
  const enRoute = orders.filter((o) => o.status === 3);
  const delivered = orders.filter((o) => o.status === 4);

  // Mirror en-route ids into the ref for the GPS writer.
  useEffect(() => {
    enRouteIdsRef.current = enRoute.map((o) => o.id);
  }, [enRoute]);

  const stopSharing = useCallback(() => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
    // Mark any in-transit location docs inactive.
    enRouteIdsRef.current.forEach((id) => {
      void setDoc(doc(db, "driverLocations", id), { active: false }, { merge: true });
    });
    setSharing(false);
  }, []);

  const startSharing = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGpsError("Tu dispositivo no permite compartir ubicación.");
      return;
    }
    setGpsError("");
    setSharing(true);
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, updatedAt: Date.now(), active: true };
        enRouteIdsRef.current.forEach((id) => {
          void setDoc(doc(db, "driverLocations", id), { orderId: id, ...loc }, { merge: true });
        });
      },
      (err) => {
        setGpsError(err.code === err.PERMISSION_DENIED ? "Permiso de ubicación denegado." : "No se pudo leer el GPS.");
        stopSharing();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  }, [stopSharing]);

  // Clean up the watcher on unmount.
  useEffect(() => {
    return () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, []);

  if (loading || (profile && !isDriver)) {
    return <div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>;
  }

  async function advance(o: Order) {
    const token = await getToken();
    if (!token) return;
    await fetch("/api/orders/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: o.id }),
    });
  }

  return (
    <>
      <div style={{ padding: "14px 20px 4px", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="display" style={{ fontSize: 22 }}>
          Reparto
        </div>
        <Link href="/app" className="serif-italic" style={{ fontSize: 14, color: "var(--terracotta)" }}>
          ver tienda →
        </Link>
      </div>

      <div style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {/* Live-location sharing banner (only when live tracking is enabled and something is en route) */}
        {liveTrackingEnabled() && enRoute.length > 0 && (
          <div style={{ background: sharing ? "var(--ink)" : "var(--cream-alt)", color: sharing ? "var(--cream)" : "var(--ink)", borderRadius: 14, padding: "12px 14px", flex: "none" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                {sharing ? "📍 Compartiendo ubicación en vivo" : "📍 Compartir ubicación en vivo"}
              </div>
              <button
                onClick={sharing ? stopSharing : startSharing}
                className="btn"
                style={{ background: sharing ? "var(--gold)" : "var(--terracotta)", color: sharing ? "var(--maroon)" : "#fff", padding: "7px 14px", fontSize: 12.5 }}
              >
                {sharing ? "Detener" : "Activar"}
              </button>
            </div>
            <div style={{ fontSize: 11, opacity: 0.8, marginTop: 6 }}>
              {sharing
                ? "El cliente ve tu posición en su mapa. Mantené esta pantalla abierta mientras manejás."
                : "Los clientes con pedido en camino verán tu ubicación en su mapa."}
            </div>
            {gpsError && <div style={{ fontSize: 11.5, color: "var(--gold)", marginTop: 6 }}>{gpsError}</div>}
          </div>
        )}

        {!ready ? (
          <div style={{ display: "grid", placeItems: "center", padding: 30 }}><div className="spinner" /></div>
        ) : queue.length === 0 ? (
          <div style={{ textAlign: "center", color: "rgba(59,10,10,.55)", fontSize: 13.5, padding: 24 }}>
            No hay entregas pendientes ahora mismo. 🚗
          </div>
        ) : (
          queue.map((o) => <DeliveryCard key={o.id} order={o} onAdvance={() => advance(o)} />)
        )}

        {delivered.length > 0 && (
          <>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none", marginTop: 6 }}>
              Entregados
            </div>
            {delivered.map((o) => (
              <div key={o.id} className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", fontSize: 13, flex: "none" }}>
                <span style={{ fontWeight: 700 }}>{o.orderNum} · {o.customerName}</span>
                <span style={{ color: "rgba(59,10,10,.5)" }}>✓ entregado</span>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

function DeliveryCard({ order: o, onAdvance }: { order: Order; onAdvance: () => void }) {
  const [busy, setBusy] = useState(false);
  const enRoute = o.status === 3;

  async function go() {
    setBusy(true);
    try {
      await onAdvance();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: "16px 18px", flex: "none", borderLeft: `4px solid ${enRoute ? "var(--gold)" : "var(--terracotta)"}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 14.5 }}>{o.orderNum} · {o.customerName}</div>
        <div style={{ background: enRoute ? "var(--gold)" : "var(--terracotta)", color: enRoute ? "var(--maroon)" : "#fff", borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700 }}>
          {STATUS_LABELS[o.status].toUpperCase()}
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.65)", margin: "6px 0 10px" }}>{describeItems(o.items)}</div>

      {o.address && (
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}>📍 {formatAddress(o.address)}</div>
      )}
      {o.address?.instructions && (
        <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.6)", fontStyle: "italic", marginBottom: 8 }}>“{o.address.instructions}”</div>
      )}

      <div style={{ display: "flex", gap: 8, margin: "8px 0 12px" }}>
        {o.address && (
          <a href={mapsUrl(o.address)} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "var(--ink)", color: "var(--cream)", padding: "10px", fontSize: 13 }}>
            🗺️ Cómo llegar
          </a>
        )}
        {o.customerPhone && (
          <a href={`tel:${o.customerPhone}`} className="btn" style={{ flex: 1, background: "#fff", border: "1px solid rgba(59,10,10,.25)", color: "var(--ink)", padding: "10px", fontSize: 13 }}>
            📞 Llamar
          </a>
        )}
      </div>

      <button onClick={go} className="btn btn-terracotta" disabled={busy} style={{ width: "100%", padding: 12, fontSize: 13.5 }}>
        {busy ? "..." : statusActionLabel(o.status, "delivery")}
      </button>
    </div>
  );
}
