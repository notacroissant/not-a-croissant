import "server-only";
import { adminDb } from "./admin";
import { CATALOG_BY_ID } from "@/lib/catalog";
import type { Product } from "@/lib/types";

/**
 * Effective catalog for server-side order totals: the code catalog
 * (`src/lib/catalog.ts`) with admin overrides (price / active / sub) from the
 * Firestore `products` collection layered on top. Any Firestore issue falls back
 * to the code catalog, so totals never break — and only sane overrides are applied.
 */
export async function getCatalogById(): Promise<Record<string, Product>> {
  const merged: Record<string, Product> = {};
  for (const [id, p] of Object.entries(CATALOG_BY_ID)) merged[id] = { ...p };

  try {
    const snap = await adminDb().collection("products").get();
    snap.forEach((doc) => {
      const base = merged[doc.id];
      if (!base) return; // ignore unknown products; the code catalog is the schema.
      const data = doc.data() as Partial<Product>;
      if (typeof data.priceCents === "number" && data.priceCents > 0) base.priceCents = Math.round(data.priceCents);
      if (typeof data.active === "boolean") base.active = data.active;
      if (typeof data.sub === "string" && data.sub.trim()) base.sub = data.sub.trim();
    });
  } catch {
    // Firestore unreachable/misconfigured → use the code catalog as-is.
  }

  return merged;
}
