"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { CATALOG_BY_ID, buildCatalog } from "@/lib/catalog";
import { ProductRow } from "./catalog/ProductRow";
import { AddProductForm } from "./catalog/AddProductForm";
import type { ProductActions } from "./catalog/types";

export function ProductosTab({
  actions,
  canPrice,
}: {
  actions: ProductActions;
  canPrice: boolean;
}) {
  const [docs, setDocs] = useState<Record<string, Record<string, unknown>>>({});

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, "products"),
      (snap) => {
        const next: Record<string, Record<string, unknown>> = {};
        snap.forEach((d) => (next[d.id] = d.data()));
        setDocs(next);
      },
      () => setDocs({}),
    );
    return unsub;
  }, []);

  const products = buildCatalog(docs);

  return (
    <>
      {/* Las fichas de producto también en dos columnas en un monitor: son
          largas —nombre, precios, mayorista, stock, mínimo— y una debajo de
          otra a 1200px de ancho es medio metro de scroll por cambiar un precio. */}
      <div className="admin-2col">
        {products.map((p) => (
          <ProductRow
            key={p.id}
            product={p}
            actions={actions}
            isCore={!!CATALOG_BY_ID[p.id]}
            canPrice={canPrice}
          />
        ))}
      </div>

      {canPrice && <AddProductForm onSave={actions.save} />}
    </>
  );
}
