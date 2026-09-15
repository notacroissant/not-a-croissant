"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { Order } from "@/lib/types";

export function usePaymentDates(orders: Order[]) {
  const { getToken, user } = useAuth();
  const [tick, setTick] = useState(0);
  const attempted = useRef(new Set<string>()), running = useRef(false);
  useEffect(() => {
    if (!user || running.current) return;
    const ids = orders.filter(o => o.paymentStatus === "paid" && !o.paidAt && (o.stripeInvoiceId || o.stripePaymentIntentId) && !attempted.current.has(o.id)).slice(0, 2).map(o => o.id);
    if (!ids.length) return;
    ids.forEach(id => attempted.current.add(id)); running.current = true;
    void getToken().then(token => token ? fetch("/api/admin/payment-dates", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ ids }) }) : null).catch(() => {}).finally(() => { running.current = false; setTick(n => n + 1); });
  }, [orders, user, getToken, tick]);
}
