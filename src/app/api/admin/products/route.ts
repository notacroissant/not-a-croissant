import { NextResponse } from "next/server";
import { adminDb, verifyAdmin, verifyStaff } from "@/lib/firebase/admin";
import { CATALOG_BY_ID, stockQty } from "@/lib/catalog";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";

export const runtime = "nodejs";

const CORE_IDS = new Set(Object.keys(CATALOG_BY_ID)); // cf/cz/dl/jq — can't be deleted, only hidden.

/** One-line Spanish summary of a product save, written for the owner. */
function describeProductSave(name: string, update: Record<string, unknown>, created: boolean): string {
  const bits: string[] = [];
  if (typeof update.priceCents === "number") bits.push(`precio ${fmtCents(update.priceCents)}`);
  if (typeof update.dozenPriceCents === "number") bits.push(`precio por docena ${fmtCents(update.dozenPriceCents)}`);
  else if (update.dozenPriceCents === null) bits.push("sin precio por docena");
  if (typeof update.halfDozenPriceCents === "number") bits.push(`media docena ${fmtCents(update.halfDozenPriceCents)}`);
  else if (update.halfDozenPriceCents === null) bits.push("sin media docena");
  if (typeof update.wholesalePriceCents === "number") bits.push(`mayorista ${fmtCents(update.wholesalePriceCents)}`);
  else if (update.wholesalePriceCents === null) bits.push("sin precio mayorista");
  if (typeof update.wholesaleDozenPriceCents === "number") bits.push(`mayorista por docena ${fmtCents(update.wholesaleDozenPriceCents)}`);
  else if (update.wholesaleDozenPriceCents === null) bits.push("sin mayorista por docena");
  if (typeof update.stock === "number") bits.push(`stock ${update.stock}`);
  else if (update.stock === null) bits.push("stock ilimitado");
  if (typeof update.minQty === "number") bits.push(`mínimo ${update.minQty}`);
  else if (update.minQty === null) bits.push("sin mínimo");
  if (typeof update.active === "boolean") bits.push(update.active ? "visible" : "oculto");
  // La unidad también es el precio: con el mismo importe, pasar de "unidad" a
  // "docena" multiplica lo que paga el cliente. Tiene que leerse en el Registro
  // igual que se lee un cambio de precio.
  if (update.unit === "dozen" || update.unit === "unit") bits.push(`se vende por ${update.unit === "dozen" ? "docena" : "unidad"}`);
  if (typeof update.dozenFactor === "number") bits.push(`piezas por docena ${update.dozenFactor}`);

  if (created) return `Creó el producto ${name}${bits.length ? ` (${bits.join(", ")})` : ""}`;
  // The two most common one-off edits get a phrase that reads like a sentence.
  if (bits.length === 1 && typeof update.priceCents === "number") {
    return `Cambió el precio de ${name} a ${fmtCents(update.priceCents)}`;
  }
  if (bits.length === 1 && typeof update.active === "boolean") {
    return `${update.active ? "Mostró" : "Ocultó"} ${name}`;
  }
  return bits.length ? `Cambió ${name}: ${bits.join(", ")}` : `Editó ${name}`;
}

/** Structured detail for the audit entry — the keys touched plus the money/stock ones. */
function productMeta(id: string, name: string, update: Record<string, unknown>): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    id,
    name,
    changed: Object.keys(update).filter((k) => k !== "updatedAt"),
  };
  for (const k of ["priceCents", "dozenPriceCents", "halfDozenPriceCents", "wholesalePriceCents", "wholesaleDozenPriceCents", "stock", "minQty", "active", "unit", "dozenFactor"] as const) {
    if (k in update) meta[k] = update[k];
  }
  return meta;
}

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
  // Editors keep the catalog looking right (photos, names, stock, visibility);
  // what something COSTS stays with the owner.
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin", "editor"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { decoded, role } = staff;
  const canPrice = role === "admin";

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
  if (body.priceCents !== undefined && canPrice) {
    const cents = Math.round(Number(body.priceCents));
    if (!Number.isFinite(cents) || cents <= 0) return NextResponse.json({ error: "Precio inválido" }, { status: 400 });
    update.priceCents = cents;
  }
  if (typeof body.active === "boolean") update.active = body.active;
  // `sub` IS a price: priceLabel() returns it verbatim and never looks at the
  // numbers, so whoever can write it decides what every customer is quoted.
  // It belongs behind the same gate as priceCents — otherwise an editor who
  // can't move a cent can still make the shop advertise anything.
  if (typeof body.sub === "string" && canPrice) update.sub = body.sub.trim();
  if (typeof body.emoji === "string") update.emoji = body.emoji.trim();
  if (typeof body.nameEs === "string") update.nameEs = body.nameEs.trim();
  if (typeof body.nameEn === "string") update.nameEn = body.nameEn.trim();
  if (typeof body.imageUrl === "string") update.imageUrl = body.imageUrl.trim() || null;
  // `unit` y `dozenFactor` TAMBIÉN son el precio, aunque no lo parezcan: con el
  // mismo `priceCents`, cambiar la unidad de "unidad" a "docena" hace que lo que
  // valía $8 la pieza pase a cobrarse por docena entera. Se escapaban del mismo
  // portón que `priceCents` y `sub`, así que un editor —que existe justamente
  // para no tocar precios— podía repreciar la tienda sin escribir una cifra.
  if ((body.unit === "dozen" || body.unit === "unit") && canPrice) update.unit = body.unit;
  if (typeof body.dozenFactor === "number" && canPrice) update.dozenFactor = body.dozenFactor;
  if (typeof body.sortOrder === "number") update.sortOrder = body.sortOrder;
  // Minimum a customer may order, in the product's own unit. Halves are
  // meaningful here: "½" on a dozen product is how the owner says a lone half
  // dozen is a complete sale, so it must not be rounded away.
  if (body.minQty === null) update.minQty = null;
  else if (body.minQty !== undefined) {
    const m = Math.round(Number(body.minQty) * 2) / 2;
    if (!Number.isFinite(m) || m < 0) return NextResponse.json({ error: "Mínimo inválido" }, { status: 400 });
    update.minQty = m > 0 ? m : null;
  }
  // Stock: number >= 0 (0 = sold out) or null to clear (= unlimited).
  if (body.stock === null) update.stock = null;
  else if (body.stock !== undefined) {
    const s = Number(body.stock);
    if (!Number.isFinite(s) || s < 0) return NextResponse.json({ error: "Stock inválido" }, { status: 400 });
    update.stock = s;
  }
  // Optional per-HALF-dozen price for dozen products: setting it is what enables
  // the "½ docena" option in the shop (null removes it).
  if (body.halfDozenPriceCents === null && canPrice) update.halfDozenPriceCents = null;
  else if (body.halfDozenPriceCents !== undefined && canPrice) {
    const h = Math.round(Number(body.halfDozenPriceCents));
    if (!Number.isFinite(h) || h <= 0) return NextResponse.json({ error: "Precio de media docena inválido" }, { status: 400 });
    update.halfDozenPriceCents = h;
  }
  // Optional per-dozen price for unit products (null clears the dozen deal).
  if (body.dozenPriceCents === null && canPrice) update.dozenPriceCents = null;
  else if (body.dozenPriceCents !== undefined && canPrice) {
    const d = Math.round(Number(body.dozenPriceCents));
    if (!Number.isFinite(d) || d <= 0) return NextResponse.json({ error: "Precio por docena inválido" }, { status: 400 });
    update.dozenPriceCents = d;
  }
  // La segunda lista de precios: la mayorista. Detrás del mismo `canPrice` que
  // el resto — es un precio, y un precio lo pone la dueña.
  if (body.wholesalePriceCents === null && canPrice) update.wholesalePriceCents = null;
  else if (body.wholesalePriceCents !== undefined && canPrice) {
    const w = Math.round(Number(body.wholesalePriceCents));
    if (!Number.isFinite(w) || w <= 0) return NextResponse.json({ error: "Precio mayorista inválido" }, { status: 400 });
    update.wholesalePriceCents = w;
  }
  if (body.wholesaleDozenPriceCents === null && canPrice) update.wholesaleDozenPriceCents = null;
  else if (body.wholesaleDozenPriceCents !== undefined && canPrice) {
    const w = Math.round(Number(body.wholesaleDozenPriceCents));
    if (!Number.isFinite(w) || w <= 0) return NextResponse.json({ error: "Precio mayorista por docena inválido" }, { status: 400 });
    update.wholesaleDozenPriceCents = w;
  }

  if (isCore) {
    if (!id) return NextResponse.json({ error: "Producto desconocido" }, { status: 400 });
    if (typeof update.stock === "number") update.stock = stockQty(CATALOG_BY_ID[id].unit, update.stock);
    await adminDb().doc(`products/${id}`).set(update, { merge: true });
    const name = CATALOG_BY_ID[id]?.nameEs ?? id;
    await auditLog({
      action: "product.save",
      actor: actorFrom(decoded),
      summary: describeProductSave(name, update, false),
      meta: productMeta(id, name, update),
      flagged: false,
    });
    return NextResponse.json({ ok: true, id });
  }

  // Custom product — creating or editing. A new product needs a price, which is
  // the one thing an editor can't set, so creation stays with the owner.
  if (!id && !canPrice) {
    return NextResponse.json(
      { error: "Un producto nuevo lo tiene que crear un administrador (lleva precio)." },
      { status: 403 }
    );
  }
  if (!id) {
    // Create: derive an id from the name.
    const nameEs = String(body.nameEs ?? "").trim();
    if (!nameEs) return NextResponse.json({ error: "El producto necesita un nombre" }, { status: 400 });
    id = slugify(nameEs) || `prod-${Object.keys(CATALOG_BY_ID).length + 1}`;
  }

  // For a brand-new custom product, require the essentials.
  const ref = adminDb().doc(`products/${id}`);
  const existing = await ref.get();
  if (typeof update.stock === "number") update.stock = stockQty((update.unit ?? existing.data()?.unit) === "dozen" ? "dozen" : "unit", update.stock);
  if (!existing.exists && isNew) {
    if (update.priceCents === undefined || !update.nameEs || !update.unit) {
      return NextResponse.json({ error: "Faltan nombre, precio o unidad" }, { status: 400 });
    }
    if (update.dozenFactor === undefined) update.dozenFactor = update.unit === "dozen" ? 1 : 1 / 12;
    if (update.active === undefined) update.active = true;
    if (update.sortOrder === undefined) update.sortOrder = 100;
    update.slug = slugify(String(update.nameEs));
  }

  const created = !existing.exists;
  await ref.set(update, { merge: true });
  const name = String(update.nameEs ?? existing.data()?.nameEs ?? id);
  await auditLog({
    action: "product.save",
    actor: actorFrom(decoded),
    summary: describeProductSave(name, update, created),
    meta: productMeta(id, name, update),
    flagged: false,
  });
  return NextResponse.json({ ok: true, id });
}

/** Delete a custom product (core products can only be hidden, not removed). */
export async function DELETE(req: Request) {
  // Deleting a product is not an editor's call.
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const id = new URL(req.url).searchParams.get("id")?.trim() || "";
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });
  if (CORE_IDS.has(id)) {
    return NextResponse.json({ error: "Este producto no se puede borrar, solo ocultar." }, { status: 400 });
  }
  // Read the name before it's gone — best-effort, never blocks the delete.
  const ref = adminDb().doc(`products/${id}`);
  const name = await ref
    .get()
    .then((s) => (s.data()?.nameEs as string | undefined) ?? id)
    .catch(() => id);
  await ref.delete();

  await auditLog({
    action: "product.delete",
    actor: actorFrom(decoded),
    summary: `Borró el producto ${name}`,
    meta: { id, name },
    flagged: true,
  });
  return NextResponse.json({ ok: true });
}
