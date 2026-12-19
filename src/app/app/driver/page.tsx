"use client";
import { DeliveryPhotoPicker, useDeliveryPhoto } from "@/components/DeliveryPhotoPicker";

import { useCallback, useEffect, useRef, useState } from "react";
import { matchesSlot, orderTimeWindowLabel, slotRank, timeSlotLabel, type TimeSlot, type SlotFilter } from '@/lib/serviceSchedule';
import { telHref } from "@/lib/phone";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import PanelTour from "@/components/admin/PanelTour";
import { useI18n } from "@/context/I18nContext";
import { describeItems, formatAddress, mapsUrl } from "@/lib/format";
import { liveTrackingEnabled } from "@/lib/maps";
import type { MessageKey } from "@/lib/i18n";
import type { DeliveryAddress, OrderItem, OrderStatus } from "@/lib/types";
import { IconLabel } from "@/components/ui/Icon";

// A driver only ever sees these three states, so the panel carries its own
// labels instead of the Spanish-only STATUS_LABELS the obrador panel uses.
const STATUS_KEY: Partial<Record<OrderStatus, MessageKey>> = {
  2: "driver.status2",
  3: "driver.status3",
  4: "driver.status4",
};
const ACTION_KEY: Partial<Record<OrderStatus, MessageKey>> = {
  2: "driver.action2",
  3: "driver.action3",
};

/** Lo que el servidor le manda al repartidor: ver /api/driver/deliveries. */
interface Entrega {
  id: string;
  orderNum: string;
  customerName: string;
  customerPhone: string | null;
  address: DeliveryAddress | null;
  items: Pick<OrderItem, "productId" | "name" | "emoji" | "qty" | "unit">[];
  status: OrderStatus;
  createdAt: number;
  confirmedDate: string | null;
  pickupDate: string | null;
  timeSlot?: TimeSlot | null;
  deliveryWindowStart?: string;
  deliveryWindowEnd?: string;
}

export default function DriverPage() {
  const { user, profile, loading, isDriver, getToken } = useAuth();
  const { t, locale } = useI18n();
  const [slot, setSlot] = useState<SlotFilter>('all');
  const router = useRouter();
  const [orders, setOrders] = useState<Entrega[]>([]);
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

  /**
   * Las entregas vienen del servidor, no de Firestore.
   *
   * Antes esto era un listener directo sobre `orders`, y las reglas se lo
   * permitían: le daba al repartidor el documento ENTERO de todas las entregas
   * de la historia —dirección, teléfono y email de cada cliente, las notas
   * internas del obrador y el enlace al comprobante bancario— cuando para
   * repartir hace falta a quién, dónde y qué lleva. Las reglas no saben
   * esconder campos, así que la lista la recorta el servidor.
   *
   * Se pierde el tiempo real y se gana con una recarga cada medio minuto y otra
   * al volver a la pantalla, que para un puñado de entregas es de sobra.
   */
  const cargar = useCallback(async () => {
    const token = await getToken();
    if (!token) return;
    try {
      const res = await fetch("/api/driver/deliveries", { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { entregas: Entrega[] };
      setOrders(data.entregas ?? []);
    } catch (err) {
      console.error("[driver] no se pudieron cargar las entregas", err);
    } finally {
      setReady(true);
    }
  }, [getToken]);

  useEffect(() => {
    if (!user || !isDriver) return;
    void cargar();
    const cada = setInterval(() => void cargar(), 30_000);
    const alVolver = () => {
      if (document.visibilityState === "visible") void cargar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(cada);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [user, isDriver, cargar]);

  const queue = orders.filter(o => (o.status === 2 || o.status === 3) && matchesSlot(o.timeSlot, slot)).sort((a, b) => (a.confirmedDate || a.pickupDate || '9999').localeCompare(b.confirmedDate || b.pickupDate || '9999') || slotRank(a.timeSlot) - slotRank(b.timeSlot));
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
    // Only this authenticated driver may deactivate their own locations.
    if (user?.uid) enRouteIdsRef.current.forEach((id) => {
      void setDoc(doc(db, "driverLocations", id), { active: false, driverUid: user.uid }, { merge: true }).catch(() => {});
    });
    setSharing(false);
  }, [user?.uid]);

  const startSharing = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGpsError(t("driver.gpsUnsupported"));
      return;
    }
    setGpsError("");
    setSharing(true);
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude, updatedAt: Date.now(), active: true };
        if (!user?.uid) return;
        enRouteIdsRef.current.forEach((id) => {
          void setDoc(doc(db, "driverLocations", id), { orderId: id, driverUid: user.uid, ...loc }, { merge: true })
            .catch(() => setGpsError(t("driver.gpsFailed")));
        });
      },
      (err) => {
        setGpsError(err.code === err.PERMISSION_DENIED ? t("driver.gpsDenied") : t("driver.gpsFailed"));
        stopSharing();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  }, [stopSharing, t, user?.uid]);

  // Clean up the watcher on unmount.
  useEffect(() => {
    return () => {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    };
  }, []);

  if (loading || (profile && !isDriver)) {
    return <div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>;
  }

  async function advance(o: Entrega, deliveryPhoto?: string) {
    const token = await getToken();
    if (!token) throw new Error();
    const res = await fetch("/api/orders/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: o.id, expectedStatus: o.status, deliveryPhoto }),
    });
    if (!res.ok) throw new Error();
    setOrders(list => list.map(row => row.id === o.id ? { ...row, status: o.status === 3 ? 4 : 3 } : row));
    void cargar();
  }

  return (
    <>
      {user && <PanelTour role="driver" uid={user.uid} />}
      <div style={{ padding: "14px 20px 4px", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div className="display" style={{ fontSize: 22 }}>
          {t("driver.title")}
        </div>
        <div style={{ display: "flex", gap: 14, alignItems: "baseline" }}>
          <Link href="/app/ayuda" style={{ fontSize: 13, fontWeight: 700, color: "var(--text-faint)", textDecoration: "none" }}>
            ? Ayuda
          </Link>
          <Link href="/app" className="serif-italic" style={{ fontSize: 14, color: "var(--terracotta)" }}>
            {t("driver.viewStore")}
          </Link>
        </div>
      </div>

      <div style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {/* Live-location sharing banner (only when live tracking is enabled and something is en route) */}
        {liveTrackingEnabled() && enRoute.length > 0 && (
          <div style={{ background: sharing ? "var(--ink)" : "var(--cream-alt)", color: sharing ? "var(--cream)" : "var(--ink)", borderRadius: 14, padding: "12px 14px", flex: "none" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                <IconLabel name="pin" size={12}>{sharing ? t("driver.shareOn") : t("driver.shareOff")}</IconLabel>
              </div>
              <button
                onClick={sharing ? stopSharing : startSharing}
                className="btn"
                style={{ background: sharing ? "var(--gold)" : "var(--terracotta)", color: sharing ? "var(--maroon)" : "#fff", padding: "7px 14px", fontSize: 12.5 }}
              >
                {sharing ? t("driver.stop") : t("driver.start")}
              </button>
            </div>
            <div style={{ fontSize: 11, opacity: 0.8, marginTop: 6 }}>
              {sharing ? t("driver.shareHintOn") : t("driver.shareHintOff")}
            </div>
            {gpsError && <div style={{ fontSize: 11.5, color: "var(--gold)", marginTop: 6 }}>{gpsError}</div>}
          </div>
        )}

        <label style={{ fontSize: 13, fontWeight: 700 }}>{locale === 'en' ? 'Filter deliveries by time of day' : 'Filtrar reparto por franja'}<select className="field" value={slot} onChange={e => setSlot(e.target.value as SlotFilter)}><option value="all">{locale === 'en' ? 'All time slots' : 'Todas las franjas'}</option>{(['morning', 'midday', 'unassigned'] as const).map(s => <option key={s} value={s}>{timeSlotLabel(s, locale)}</option>)}</select></label>
        <div data-tour="entregas" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {!ready ? (
            <div style={{ display: "grid", placeItems: "center", padding: 30 }}><div className="spinner" /></div>
          ) : queue.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13.5, padding: 24 }}>
              {t("driver.empty")}
            </div>
          ) : (
            queue.map((o) => <DeliveryCard key={o.id} order={o} onAdvance={photo => advance(o, photo)} />)
          )}
        </div>

        {delivered.length > 0 && (
          <>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none", marginTop: 6 }}>
              {t("driver.deliveredTitle")}
            </div>
            {delivered.map((o) => (
              <div key={o.id} className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", fontSize: 13, flex: "none" }}>
                <span style={{ fontWeight: 700 }}>{o.orderNum} · {o.customerName}</span>
                <span style={{ color: "var(--text-faint)" }}>{t("driver.deliveredMark")}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

function DeliveryCard({ order: o, onAdvance }: { order: Entrega; onAdvance: (photo?: string) => Promise<void> }) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const enRoute = o.status === 3;
  const photo = useDeliveryPhoto();
  const [failed, setFailed] = useState(false);

  async function go() {
    setBusy(true);
    try {
      setFailed(false);
      await onAdvance(enRoute ? photo.photo : undefined);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: "16px 18px", flex: "none", borderLeft: `4px solid ${enRoute ? "var(--gold)" : "var(--terracotta)"}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 14.5 }}>{o.orderNum} · {o.customerName}</div>
        <div style={{ background: enRoute ? "var(--gold)" : "var(--terracotta)", color: enRoute ? "var(--maroon)" : "#fff", borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700 }}>
          {(STATUS_KEY[o.status] ? t(STATUS_KEY[o.status]!) : "").toUpperCase()}
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", margin: "6px 0 10px" }}>{describeItems(o.items, locale)}</div>

      <p style={{ fontSize: 14, fontWeight: 700, margin: '10px 0' }}>{o.confirmedDate || o.pickupDate || (locale === 'en' ? 'No date' : 'Sin fecha')} · {orderTimeWindowLabel({ ...o, fulfillment: "delivery" }, locale)}</p>
      {o.address && (
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 2 }}><IconLabel name="pin" size={13}>{formatAddress(o.address)}</IconLabel></div>
      )}
      {o.address?.instructions && (
        <div style={{ fontSize: 12.5, color: "var(--text-faint)", fontStyle: "italic", marginBottom: 8 }}>“{o.address.instructions}”</div>
      )}

      <div style={{ display: "flex", gap: 8, margin: "8px 0 12px" }}>
        {o.address && (
          <a href={mapsUrl(o.address)} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "var(--ink)", color: "var(--cream)", padding: "10px", fontSize: 13 }}>
            <IconLabel name="map" size={13}>{t("driver.directions")}</IconLabel>
          </a>
        )}
        {o.customerPhone && (
          <a href={telHref(o.customerPhone) ?? "#"} className="btn" style={{ flex: 1, minHeight: 40, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "10px", fontSize: 13 }}>
            <IconLabel name="phone" size={13}>{t("driver.call")}</IconLabel>
          </a>
        )}
      </div>

      {/* Un pedido ENTREGADO no tiene siguiente paso, así que tampoco botón:
          pintaba una barra granate vacía, que además se podía tocar. */}
      {enRoute && <DeliveryPhotoPicker value={photo} busy={busy} en={locale === "en"} />}
      {failed && <p role="alert">{locale === "en" ? "Could not confirm. Check the order before trying again." : "No se pudo confirmar. Revisa el pedido antes de volver a intentar."}</p>}
      {ACTION_KEY[o.status] && (
        <button data-tour="avanzar" onClick={go} className="btn btn-terracotta" disabled={busy || photo.processing || photo.failed} style={{ width: "100%", minHeight: 44, padding: 12, fontSize: 13.5 }}>
          {busy ? "…" : enRoute && photo.photo ? (locale === "en" ? "Mark delivered with photo" : "Marcar entregado con foto") : t(ACTION_KEY[o.status]!)}
        </button>
      )}
    </div>
  );
}

