"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { canViewPickupDetails, pickupDetailsCopy, type PrivatePickupDetails } from "@/lib/pickupDetails";
import type { Order } from "@/lib/types";
import PickupDetails from "./PickupDetails";
import styles from "./pickupDetails.module.css";

export default function AuthenticatedPickupDetails({ order, locale }: { order: Order; locale: "en" | "es" }) {
  const { getToken, user } = useAuth();
  const eligible = canViewPickupDetails(order);
  const key = `${user?.uid ?? ""}:${order.id}`;
  const [result, setResult] = useState<{ key: string; details: PrivatePickupDetails | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!eligible || !user) return;
    let active = true;
    const controller = new AbortController();
    async function read() {
      try {
        const token = await getToken();
        if (!token) throw new Error("No session");
        const response = await fetch(`/api/orders/pickup-details?orderId=${encodeURIComponent(order.id)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Pickup unavailable");
        const data = await response.json();
        if (active) setResult({ key, details: data.pickupDetails ?? null });
      } catch { if (active) setResult({ key, details: null }); }
    }
    void read();
    return () => { active = false; controller.abort(); };
  }, [eligible, user, getToken, order.id, key, attempt]);
  if (!eligible) return null;
  const copy = pickupDetailsCopy(locale);
  if (result?.key !== key) return <p role="status">{locale === "en" ? "Loading pickup details…" : "Cargando los datos de recogida…"}</p>;
  if (result.details) return <PickupDetails details={result.details} locale={locale} />;
  return <div className={styles.panel} role="status"><p>{copy.unavailable}</p><button type="button" onClick={() => setAttempt(n => n + 1)}>{copy.retry}</button></div>;
}
