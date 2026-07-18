import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { CATALOG_BY_ID } from "@/lib/catalog";

export const runtime = "nodejs";

/**
 * Admin edits a product's price / availability. Persists an override in the
 * Firestore `products` collection; the code catalog remains the schema and the
 * fallback. Admin-only (products are otherwise server/console-write only).
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const db = adminDb();
  const roleSnap = await db.doc(`users/${decoded.uid}`).get();
  const role = roleSnap.exists ? (roleSnap.data()?.role as string) : "customer";
  if (role !== "admin") return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: { id?: string; priceCents?: number; active?: boolean; sub?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const id = String(body.id ?? "").trim();
  if (!id || !CATALOG_BY_ID[id]) {
    return NextResponse.json({ error: "Producto desconocido" }, { status: 400 });
  }

  const update: Record<string, unknown> = { updatedAt: Date.now() };
  if (body.priceCents !== undefined) {
    const cents = Math.round(Number(body.priceCents));
    if (!Number.isFinite(cents) || cents <= 0) {
      return NextResponse.json({ error: "Precio inválido" }, { status: 400 });
    }
    update.priceCents = cents;
  }
  if (typeof body.active === "boolean") update.active = body.active;
  if (typeof body.sub === "string") update.sub = body.sub.trim();

  await db.doc(`products/${id}`).set(update, { merge: true });

  return NextResponse.json({ ok: true });
}
