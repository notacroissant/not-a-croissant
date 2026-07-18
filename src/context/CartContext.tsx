"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { CATALOG } from "@/lib/catalog";
import type { OrderItem, Product } from "@/lib/types";

/** Quantities keyed by product id. */
export type CartQty = Record<string, number>;

/** Admin-editable fields overlaid on the code catalog. */
type Override = Partial<Pick<Product, "priceCents" | "active" | "sub">>;

const STORAGE_KEY = "nac_cart_v1";
const EMPTY: CartQty = { cf: 0, cz: 0, dl: 0, jq: 0 };

interface CartContextValue {
  qty: CartQty;
  setQty: (id: string, delta: number) => void;
  setCart: (qty: CartQty) => void;
  clear: () => void;
  count: number;
  totalCents: number;
  hasItems: boolean;
  lines: OrderItem[];
  /** Effective catalog = code catalog + live admin overrides (price/active/sub). */
  catalog: Product[];
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [qty, setQtyState] = useState<CartQty>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});

  // Load persisted cart once on mount.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setQtyState({ ...EMPTY, ...JSON.parse(raw) });
    } catch {
      /* ignore */
    }
    setHydrated(true);
  }, []);

  // Subscribe to admin catalog overrides (public read). Falls back silently to
  // the code catalog if the collection is empty or unreachable.
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, "products"),
      (snap) => {
        const next: Record<string, Override> = {};
        snap.forEach((d) => {
          const data = d.data() as Override;
          const o: Override = {};
          if (typeof data.priceCents === "number" && data.priceCents > 0) o.priceCents = Math.round(data.priceCents);
          if (typeof data.active === "boolean") o.active = data.active;
          if (typeof data.sub === "string" && data.sub.trim()) o.sub = data.sub.trim();
          next[d.id] = o;
        });
        setOverrides(next);
      },
      () => setOverrides({})
    );
    return unsub;
  }, []);

  // Effective catalog = code catalog with live overrides layered on.
  const catalog = useMemo<Product[]>(
    () => CATALOG.map((p) => (overrides[p.id] ? { ...p, ...overrides[p.id] } : p)),
    [overrides]
  );

  // Persist on change.
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(qty));
    } catch {
      /* ignore */
    }
  }, [qty, hydrated]);

  const setQty = (id: string, delta: number) =>
    setQtyState((st) => ({ ...st, [id]: Math.max(0, (st[id] || 0) + delta) }));

  const setCart = (next: CartQty) => setQtyState({ ...EMPTY, ...next });
  const clear = () => setQtyState(EMPTY);

  const { count, totalCents, lines } = useMemo(() => {
    let count = 0;
    let totalCents = 0;
    const lines: OrderItem[] = [];
    for (const p of catalog) {
      if (p.active === false) continue; // inactive products don't count (matches the server).
      const q = qty[p.id] || 0;
      count += q;
      if (q > 0) {
        const lineTotal = p.priceCents * q;
        totalCents += lineTotal;
        lines.push({
          productId: p.id,
          name: p.nameEs,
          emoji: p.emoji,
          unit: p.unit,
          qty: q,
          unitPriceCents: p.priceCents,
          lineTotalCents: lineTotal,
        });
      }
    }
    return { count, totalCents, lines };
  }, [qty, catalog]);

  const value: CartContextValue = {
    qty,
    setQty,
    setCart,
    clear,
    count,
    totalCents,
    hasItems: count > 0,
    lines,
    catalog,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within <CartProvider>");
  return ctx;
}
