import { createHash } from "node:crypto";
import { FieldPath } from "firebase-admin/firestore";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { isTestOrder } from "@/lib/kitchen";
import { promotionOrder } from "@/lib/promotionMetrics";
import type { Order } from "@/lib/types";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const LIMIT = 250;
/** Page the entire order collection, not the partially-loaded admin feed.
 * No receipt URLs, addresses, notes, payment identifiers or email leave this API. */
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return Response.json({ error: "Sin permiso" }, { status: 403, headers });
  try {
    const url = new URL(req.url), cursor = url.searchParams.get("cursor"), rawAsOf = url.searchParams.get("asOf");
    const now = Date.now(), asOf = rawAsOf === null ? now : Number(rawAsOf);
    if (cursor && (cursor.length > 1500 || /[\/\x00-\x1f]/.test(cursor) || [".", ".."].includes(cursor))
      || !Number.isSafeInteger(asOf) || asOf <= 0 || asOf > now + 60_000) return Response.json({ error: "Página inválida. Actualiza las métricas." }, { status: 400, headers });
    const db = adminDb();
    let query = db.collection("orders").orderBy(FieldPath.documentId()).limit(LIMIT + 1);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get(), page = snapshot.docs.slice(0, LIMIT);
    const candidates = page.filter(d => typeof d.data().couponCode === "string" && d.data().couponCode.trim());
    const notes = candidates.length ? await db.getAll(...candidates.map(d => db.doc(`orderNotes/${d.id}`))) : [];
    const orders = []; let excluded = 0;
    for (let i = 0; i < candidates.length; i++) {
      const d = candidates[i], o = { ...d.data(), id: d.id } as Order;
      if (o.createdAt > asOf) continue;
      if (isTestOrder(o, String(notes[i]?.data()?.note || ""))) { excluded++; continue; }
      const email = typeof o.customerEmail === "string" ? o.customerEmail.trim().toLowerCase() : "";
      const uid = typeof o.userId === "string" ? o.userId : "";
      // Never collapse different manual customers into the shared 'manual' ID.
      const key = email ? `email:${email}` : uid && uid !== "manual" && !uid.startsWith("guest_") ? `uid:${uid}` : null;
      const identity = key ? createHash("sha256").update(key).digest("hex") : null;
      orders.push(promotionOrder(o, identity));
    }
    return Response.json({ orders, scanned: page.length, excluded, asOf, nextCursor: snapshot.size > LIMIT ? page[page.length - 1].id : null }, { headers });
  } catch {
    return Response.json({ error: "No se pudieron completar las métricas. Inténtalo de nuevo; no se han modificado pedidos." }, { status: 503, headers });
  }
}
