import "server-only";
import { adminDb } from "./admin";
import { CATALOG_BY_ID, buildCatalog } from "@/lib/catalog";
import type { Product } from "@/lib/types";

/**
 * Effective catalog for server-side order totals: the code catalog
 * (`src/lib/catalog.ts`) with admin overrides AND new products from the
 * Firestore `products` collection layered on top. Any Firestore issue falls
 * back to the code catalog, so totals never break — and only valid, positively
 * priced products are included.
 */
/**
 * The effective catalog as an ORDERED list of what's actually for sale — what
 * the public landing renders. Same never-throws contract as getCatalogById.
 */
export async function getActiveCatalog(): Promise<Product[]> {
  const byId = await getCatalogById();
  return Object.values(byId)
    .filter((p) => p.active !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function getCatalogById(options?: { requireLive: boolean }): Promise<Record<string, Product>> {
  try {
    const snap = await adminDb().collection("products").get();
    if (options?.requireLive && snap.empty) throw new Error("Catálogo vacío");
    const docs: Record<string, Record<string, unknown>> = {};
    snap.forEach((doc) => (docs[doc.id] = doc.data()));
    const list = buildCatalog(docs);
    return Object.fromEntries(list.map((p) => [p.id, p]));
  } catch (error) {
    // Never replace an unavailable private price list with public defaults.
    if (options?.requireLive) throw error;
    // Firestore unreachable/misconfigured → use the code catalog as-is.
    return { ...CATALOG_BY_ID };
  }
}
