import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { CATALOG_BY_ID } from "@/lib/catalog";

export const runtime = "nodejs";

const CORE_IDS = new Set(Object.keys(CATALOG_BY_ID)); // cf/cz/dl/jq — can't be deleted, only hidden.

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Admin creates/edits a product. Core products (cf/cz/dl/jq) accept partial
 * edits (price/active/sub/emoji/image); brand-new products require name, price
 * and unit. Persists to the Firestore `products` collection.
 */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  let id = String(body.id ?? "").trim();
  const isCore = CORE_IDS.has(id);
  const isNew = !isCore && !id ? true : !isCore; // non-core = create/edit a custom product

  const update: Record<string, unknown> = { updatedAt: Date.now() };

  // Price
  if (body.priceCents !== undefined) {
    const cents = Math.round(Number(body.priceCents));
    if (!Number.isFinite(cents) || cents <= 0) return NextResponse.json({ error: "Precio inválido" }, { status: 400 });
    update.priceCents = cents;
  }
  if (typeof body.active === "boolean") update.active = body.active;
  if (typeof body.sub === "string") update.sub = body.sub.trim();
  if (typeof body.emoji === "string") update.emoji = body.emoji.trim();
  if (typeof body.nameEs === "string") update.nameEs = body.nameEs.trim();
  if (typeof body.nameEn === "string") update.nameEn = body.nameEn.trim();
  if (typeof body.imageUrl === "string") update.imageUrl = body.imageUrl.trim() || null;
  if (body.unit === "dozen" || body.unit === "unit") update.unit = body.unit;
  if (typeof body.dozenFactor === "number") update.dozenFactor = body.dozenFactor;
  if (typeof body.sortOrder === "number") update.sortOrder = body.sortOrder;
  // Stock: number >= 0 (0 = sold out) or null to clear (= unlimited).
  if (body.stock === null) update.stock = null;
  else if (body.stock !== undefined) {
    const s = Math.round(Number(body.stock));
    if (!Number.isFinite(s) || s < 0) return NextResponse.json({ error: "Stock inválido" }, { status: 400 });
    update.stock = s;
  }
  // Optional per-dozen price for unit products (null clears the dozen deal).
  if (body.dozenPriceCents === null) update.dozenPriceCents = null;
  else if (body.dozenPriceCents !== undefined) {
    const d = Math.round(Number(body.dozenPriceCents));
    if (!Number.isFinite(d) || d <= 0) return NextResponse.json({ error: "Precio por docena inválido" }, { status: 400 });
    update.dozenPriceCents = d;
  }

  if (isCore) {
    if (!id) return NextResponse.json({ error: "Producto desconocido" }, { status: 400 });
    await adminDb().doc(`products/${id}`).set(update, { merge: true });
    return NextResponse.json({ ok: true, id });
  }

  // Custom product — creating or editing.
  if (!id) {
    // Create: derive an id from the name.
    const nameEs = String(body.nameEs ?? "").trim();
    if (!nameEs) return NextResponse.json({ error: "El producto necesita un nombre" }, { status: 400 });
    id = slugify(nameEs) || `prod-${Object.keys(CATALOG_BY_ID).length + 1}`;
  }

  // For a brand-new custom product, require the essentials.
  const ref = adminDb().doc(`products/${id}`);
  const existing = await ref.get();
  if (!existing.exists && isNew) {
    if (update.priceCents === undefined || !update.nameEs || !update.unit) {
      return NextResponse.json({ error: "Faltan nombre, precio o unidad" }, { status: 400 });
    }
    if (update.dozenFactor === undefined) update.dozenFactor = update.unit === "dozen" ? 1 : 1 / 12;
    if (update.active === undefined) update.active = true;
    if (update.sortOrder === undefined) update.sortOrder = 100;
    update.slug = slugify(String(update.nameEs));
  }

  await ref.set(update, { merge: true });
  return NextResponse.json({ ok: true, id });
}

/** Delete a custom product (core products can only be hidden, not removed). */
export async function DELETE(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const id = new URL(req.url).searchParams.get("id")?.trim() || "";
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });
  if (CORE_IDS.has(id)) {
    return NextResponse.json({ error: "Este producto no se puede borrar, solo ocultar." }, { status: 400 });
  }
  await adminDb().doc(`products/${id}`).delete();
  return NextResponse.json({ ok: true });
}
