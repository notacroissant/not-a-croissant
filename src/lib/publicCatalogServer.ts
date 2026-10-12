import "server-only";
import { cache } from "react";
import { adminDb } from "@/lib/firebase/admin";
import { buildCatalog } from "@/lib/catalog";
import { kitchenConfig, preparationFor } from "@/lib/kitchen";

// Request-level deduplication only: never freeze a price during the build.
// Match /api/catalog's public projection. No wholesale prices or kitchen data.
export const getPublicCatalog = cache(async () => {
  try {
    const db = adminDb();
    const [snapshot, configuration] = await Promise.all([db.collection("products").get(), db.doc("kitchenConfig/settings").get()]);
    const docs: Record<string, Record<string, unknown>> = {};
    snapshot.forEach(doc => { docs[doc.id] = doc.data(); });
    // Empty/unreachable data is not permission to publish old code prices.
    if (snapshot.empty) return null;
    const products = buildCatalog(docs).filter(p => p.active !== false).map(p => ({ ...p, wholesalePriceCents: null, wholesaleDozenPriceCents: null }));
    const config = kitchenConfig(configuration.data());
    return { products, preparations: Object.fromEntries(products.map(p => [p.id, preparationFor(p.id, config)])) };
  } catch { return null; }
});
