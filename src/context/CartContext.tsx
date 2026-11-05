"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { allowsHalfDozen, buildCatalog, lineTotalCents, snapQty } from "@/lib/catalog";
import { isPreparation, type Preparation } from "@/lib/kitchen";
import { isTimeSlot, type TimeSlot } from '@/lib/serviceSchedule';
import { invalidateCheckoutCart } from "@/lib/checkoutCart";
import type { OrderItem, Product } from "@/lib/types";

export type CartQty = Record<string, number>;
const STORAGE_KEY = "nac_cart_v1";
const EMPTY: CartQty = { cf: 0, cz: 0, dl: 0, jq: 0 };
interface CartContextValue {
  hydrated: boolean;
  qty: CartQty;
  preferredDate: string;
  timeSlot: TimeSlot | null;
  setTimeSlot: (slot: TimeSlot | null) => void;
  setPreferredDate: (date: string) => void;
  fulfillment: "pickup" | "delivery";
  setFulfillment: (value: "pickup" | "delivery") => void;
  setQty: (id: string, qty: number) => void;
  setCart: (qty: CartQty) => void;
  clear: () => void;
  count: number;
  totalCents: number;
  hasItems: boolean;
  lines: OrderItem[];
  catalog: Product[];
  preparations: Record<string, Preparation>;
}
const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children, initialCatalog, initialPreparations }: {
  children: ReactNode; initialCatalog?: Product[]; initialPreparations?: Record<string, Preparation>;
}) {
  const [preferredDate, setPreferredDate] = useState("");
  const [timeSlot, setTimeSlot] = useState<TimeSlot | null>(null);
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [qty, setQtyState] = useState<CartQty>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  const [productDocs, setProductDocs] = useState<Record<string, Record<string, unknown>>>({});
  const [preparations, setPreparations] = useState<Record<string, Preparation>>(initialPreparations ?? {});
  // The same public retail projection is used for server HTML and first hydration.
  // Live Firestore updates and the /api/catalog fallback still take precedence.
  const [delServidor, setDelServidor] = useState<Product[] | null>(initialCatalog ?? null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setQtyState({ ...EMPTY, ...JSON.parse(raw) });
      const plan = JSON.parse(sessionStorage.getItem("nac_order_plan_v1") || "{}");
      if (typeof plan.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(plan.date)) setPreferredDate(plan.date);
      if (isTimeSlot(plan.timeSlot)) setTimeSlot(plan.timeSlot);
      if (plan.fulfillment === "delivery") setFulfillment("delivery");
    } catch { /* ignore */ }
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try { sessionStorage.setItem("nac_order_plan_v1", JSON.stringify({ date: preferredDate, fulfillment, timeSlot })); } catch { /* optional persistence */ }
  }, [preferredDate, fulfillment, timeSlot, hydrated]);

  useEffect(() => {
    let vivo = true;
    let fetching = false;
    async function red() {
      if (fetching) return;
      fetching = true;
      try {
        const res = await fetch("/api/catalog");
        if (!res.ok) return;
        const data = (await res.json()) as { productos?: Product[]; preparations?: Record<string, unknown> };
        if (vivo && Array.isArray(data.productos) && data.productos.length) setDelServidor(data.productos);
        if (vivo && data.preparations) setPreparations(Object.fromEntries(Object.entries(data.preparations).filter((entry): entry is [string, Preparation] => isPreparation(entry[1]))));
      } catch { /* Retain the last successful public catalog. */ }
      finally { fetching = false; }
    }
    void red();
    const unsub = onSnapshot(collection(db, "products"), snap => {
      const next: Record<string, Record<string, unknown>> = {};
      snap.forEach(d => (next[d.id] = d.data()));
      setProductDocs(next);
      if (snap.empty) void red();
    }, () => void red());
    return () => { vivo = false; unsub(); };
  }, []);
  const catalog = useMemo<Product[]>(
    () => (Object.keys(productDocs).length ? buildCatalog(productDocs) : delServidor ?? buildCatalog(productDocs)),
    [productDocs, delServidor]
  );
  useEffect(() => {
    if (!hydrated) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(qty)); } catch { /* ignore */ }
  }, [qty, hydrated]);
  const setQty = (id: string, next: number) => {
    invalidateCheckoutCart();
    setQtyState(st => {
      const p = catalog.find(x => x.id === id);
      const raw = Math.max(0, next);
      return { ...st, [id]: p ? snapQty(p, raw) : Math.floor(raw) };
    });
  };
  const sanitize = (next: CartQty): CartQty => {
    const out: CartQty = { ...next };
    for (const p of catalog) {
      const q = out[p.id];
      if (typeof q !== "number" || q <= 0) continue;
      out[p.id] = allowsHalfDozen(p) ? snapQty(p, q) : Math.floor(q);
    }
    return out;
  };
  useEffect(() => {
    if (!hydrated || catalog.length === 0) return;
    setQtyState(st => {
      const next = sanitize(st);
      const changed = Object.keys(next).some(k => next[k] !== st[k]);
      return changed ? next : st;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, catalog]);
  const setCart = (next: CartQty) => { invalidateCheckoutCart(); setQtyState(sanitize({ ...EMPTY, ...next })); };
  const clear = () => { invalidateCheckoutCart(); setQtyState(EMPTY); setPreferredDate(""); setTimeSlot(null); setFulfillment("pickup"); };
  const { count, totalCents, lines } = useMemo(() => {
    let count = 0;
    let totalCents = 0;
    const lines: OrderItem[] = [];
    for (const p of catalog) {
      if (p.active === false) continue;
      const q = qty[p.id] || 0;
      count += q;
      if (q > 0) {
        const lineTotal = lineTotalCents(p, q);
        totalCents += lineTotal;
        lines.push({ productId: p.id, name: p.nameEs, emoji: p.emoji, unit: p.unit, qty: q, unitPriceCents: p.priceCents, lineTotalCents: lineTotal });
      }
    }
    return { count, totalCents, lines };
  }, [qty, catalog]);
  const value: CartContextValue = {
    hydrated, qty, preferredDate,
    setPreferredDate: value => { if (value !== preferredDate) invalidateCheckoutCart(); setPreferredDate(value); },
    timeSlot, setTimeSlot: value => { if (value !== timeSlot) invalidateCheckoutCart(); setTimeSlot(value); },
    fulfillment, setFulfillment: value => { if (value !== fulfillment) invalidateCheckoutCart(); setFulfillment(value); },
    setQty, setCart, clear, count, totalCents, hasItems: count > 0, lines, catalog, preparations,
  };
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within <CartProvider>");
  return ctx;
}
