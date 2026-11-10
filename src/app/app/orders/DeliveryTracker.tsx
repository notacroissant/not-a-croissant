"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useI18n } from "@/context/I18nContext";
import { liveTrackingEnabled } from "@/lib/maps";
import type { Order } from "@/lib/types";

const LiveDeliveryMap = dynamic(() => import("@/components/portal/LiveDeliveryMap"), { ssr: false });

/** Existing real-time driver location remains available within order details. */
export default function DeliveryTracker({ order }: { order: Order }) {
  const { t } = useI18n();
  const [driver, setDriver] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!liveTrackingEnabled()) return;
    const unsubscribe = onSnapshot(doc(db, "driverLocations", order.id), snap => {
      const data = snap.data();
      if (data?.active && typeof data.lat === "number" && typeof data.lng === "number") {
        setDriver({ lat: data.lat, lng: data.lng });
      } else setDriver(null);
    });
    return unsubscribe;
  }, [order.id]);

  if (!liveTrackingEnabled()) return null;
  const a = order.address;
  const destination = a && a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null;
  return <div>
    <LiveDeliveryMap driver={driver} destination={destination} />
    <p style={{ fontSize: 12, marginTop: 8 }}>{driver ? t("orders.trackLive") : t("orders.trackWaiting")}</p>
  </div>;
}
