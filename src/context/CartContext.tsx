"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { CATALOG } from "@/lib/catalog";
import type { OrderItem } from "@/lib/types";

/** Quantities keyed by product id. */
export type CartQty = Record<string, number>;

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
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [qty, setQtyState] = useState<CartQty>(EMPTY);
  const [hydrated, setHydrated] = useState(false);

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
    for (const p of CATALOG) {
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
  }, [qty]);

  const value: CartContextValue = {
    qty,
    setQty,
    setCart,
    clear,
    count,
    totalCents,
    hasItems: count > 0,
    lines,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within <CartProvider>");
  return ctx;
}
