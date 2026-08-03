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
import { allowsHalfDozen, buildCatalog, lineTotalCents, snapQty } from "@/lib/catalog";
import type { OrderItem, Product } from "@/lib/types";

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
  /** Effective catalog = code catalog + live admin overrides (price/active/sub). */
  catalog: Product[];
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [qty, setQtyState] = useState<CartQty>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  const [productDocs, setProductDocs] = useState<Record<string, Record<string, unknown>>>({});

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

  // Subscribe to the products collection (public read): admin edits + new
  // products. Falls back silently to the code catalog if empty/unreachable.
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, "products"),
      (snap) => {
        const next: Record<string, Record<string, unknown>> = {};
        snap.forEach((d) => (next[d.id] = d.data()));
        setProductDocs(next);
      },
      () => setProductDocs({})
    );
    return unsub;
  }, []);

  // Effective catalog = code catalog + live admin edits + new products.
  const catalog = useMemo<Product[]>(() => buildCatalog(productDocs), [productDocs]);

  // Persist on change.
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(qty));
    } catch {
      /* ignore */
    }
  }, [qty, hydrated]);

  /**
   * Change a line's quantity. `delta` is in the product's own step: 0.5 for
   * products the owner priced by the half dozen, 1 otherwise — snapQty keeps a
   * stale/crafted value on a legal step.
   */
  const setQty = (id: string, delta: number) =>
    setQtyState((st) => {
      const p = catalog.find((x) => x.id === id);
      const raw = Math.max(0, (st[id] || 0) + delta);
      return { ...st, [id]: p ? snapQty(p, raw) : Math.floor(raw) };
    });

  /** Drop halves that are no longer sellable (the owner removed the ½ price). */
  const sanitize = (next: CartQty): CartQty => {
    const out: CartQty = { ...next };
    for (const p of catalog) {
      const q = out[p.id];
      if (typeof q !== "number" || q <= 0) continue;
      out[p.id] = allowsHalfDozen(p) ? snapQty(p, q) : Math.floor(q);
    }
    return out;
  };

  const setCart = (next: CartQty) => setQtyState(sanitize({ ...EMPTY, ...next }));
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
        const lineTotal = lineTotalCents(p, q);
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
