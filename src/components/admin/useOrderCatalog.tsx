"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { useCart } from "@/context/CartContext";
import { db } from "@/lib/firebase/client";
import { buildCatalog, hasWholesalePrice, priceLabel } from "@/lib/catalog";
import type { Product } from "@/lib/types";

// The public cart intentionally strips both wholesale fields. Only an open
// wholesale form subscribes to the same staff-only products as ProductCatalog.
export function useOrderCatalog(wholesaleOpen: boolean) {
  const { catalog: retail } = useCart();
  const [prices, setPrices] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wholesaleOpen) {
      setPrices(null);
      setFailed(false);
      return;
    }
    let active = true;
    function fail() {
      if (!active) return;
      setPrices(null);
      setFailed(true);
    }
    let timer = setTimeout(fail, 12000);
    const stop = onSnapshot(collection(db, "products"), { includeMetadataChanges: true }, snap => {
      if (!active) return;
      // Wait for server confirmation even if a local copy exists.
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) {
        clearTimeout(timer);
        timer = setTimeout(fail, 12000);
        setPrices(null);
        return;
      }
      clearTimeout(timer);
      if (snap.empty) return fail();
      const docs: Record<string, Record<string, unknown>> = {};
      snap.forEach(doc => { docs[doc.id] = doc.data(); });
      setPrices(buildCatalog(docs));
      setFailed(false);
    }, fail);
    return () => { active = false; clearTimeout(timer); stop(); };
  }, [wholesaleOpen, attempt]);

  const catalog = wholesaleOpen ? prices : retail;
  const notice = catalog ? null : failed ? (
    <div role="alert">No se pudieron confirmar los precios mayoristas.{" "}
      <button type="button" className="btn" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Reintentar</button>
    </div>
  ) : <p role="status">Consultando precios mayoristas…</p>;
  return { catalog: catalog ?? [], notice };
}

export function wholesaleLabel(product: Product) {
  // The public subtitle can contain a retail price.
  const label = priceLabel({ ...product, sub: "" });
  if (!hasWholesalePrice(product)) return label + " · precio normal";
  return product.wholesalePriceCents ? label : label + " · precio normal en unidades sueltas";
}
