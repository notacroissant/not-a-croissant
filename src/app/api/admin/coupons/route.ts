import { FieldValue } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { normalizeCode, couponFromData, validCouponCode, promotionConfig } from "@/lib/coupon";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import type { CouponType } from "@/lib/types";

export const runtime = "nodejs";

/** The coupon's deal in plain Spanish, e.g. "10% de descuento" / "$5.00 de descuento" / "envío gratis". */
function describeDeal(type: CouponType, value: number): string {
  if (type === "percent") return `${value}% de descuento`;
  if (type === "fixed") return `${fmtCents(value)} de descuento`;
  if (type === "none") return "productos de regalo";
  return "envío gratis";
}

/** List coupons (admin only). */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const snap = await adminDb().collection("coupons").get();
  const coupons = snap.docs
    .map((d) => couponFromData(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt - a.createdAt);
  return NextResponse.json({ coupons });
}

/** Create or update a coupon (admin only). Doc id = code (uppercase). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Cupón inválido" }, { status: 400 });
  const code = normalizeCode(body.code);
  if (!validCouponCode(code) || String(body.code ?? "").replace(/\s+/g, "").length > 40) return NextResponse.json({ error: "Usa de 3 a 40 letras, números, guiones o guiones bajos." }, { status: 400 });
  const type = body.type as CouponType;
  if (!["percent", "fixed", "shipping", "none"].includes(type)) return NextResponse.json({ error: "Selecciona un tipo de descuento válido." }, { status: 400 });
  const value = type === "shipping" || type === "none" ? 0 : Number(body.value);
  let extra;
  try { extra = promotionConfig(body); }
  catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 400 }); }
  const catalog = await getCatalogById();
  const minCents = Number(body.minCents ?? 0);
  const usageLimit = Number(body.usageLimit ?? 0);
  const startsAt = body.startsAt == null ? null : Number(body.startsAt);
  const expiresAt = body.expiresAt == null ? null : Number(body.expiresAt);
  const partner = typeof body.partner === "string" ? body.partner.trim().slice(0, 80) : "";
  const active = body.active !== false;
  if (body.memberGroupId) return NextResponse.json({ error: "Los descuentos se gestionan con códigos promocionales. Actualiza el formulario." }, { status: 400 });
  if (![value, minCents, usageLimit].every(n => Number.isSafeInteger(n) && n >= 0)
    || (type !== "shipping" && type !== "none" && value < 1) || (type === "percent" && value > 100)
    || [startsAt, expiresAt].some(n => n !== null && (!Number.isSafeInteger(n) || n <= 0 || n > 8640000000000000))
    || (startsAt && expiresAt && startsAt >= expiresAt)) {
    return NextResponse.json({ error: "Revisa el descuento, el mínimo, los usos y las fechas de vigencia." }, { status: 400 });
  }
  const ref = adminDb().doc(`coupons/${code}`);
  const existing = await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (body.createOnly === true && snap.exists) return null;
    if (body.editOnly === true && !snap.exists) return null;
    const effective = couponFromData(code, { ...snap.data(), ...extra, ...(body.bundle === null ? { bundle: null } : {}), type, value, active });
    if (type === "none" && !effective.freeShipping && !effective.gifts?.length) throw new Error("PROMO:Elige al menos un beneficio: descuento, delivery gratis o productos de regalo.");
    for (const id of [...(effective.gifts ?? []).map(g => g.productId), ...(effective.discountProductIds ?? []), ...(effective.bundle ? [effective.bundle.classicProductId, ...effective.bundle.filledProductIds] : [])]) {
      if (!catalog[id]) throw new Error("PROMO:Uno de los productos de la promoción ya no existe.");
    }
    if (effective.bundle && (type !== "fixed" || effective.freeShipping || effective.gifts?.length || effective.discountProductIds?.length || effective.maxDiscountCents)) throw new Error("PROMO:El combo requiere un descuento fijo sin otros beneficios acumulados.");
    if (effective.bundle && (!catalog[effective.bundle.classicProductId]?.active || effective.bundle.filledProductIds.some(id => !catalog[id]?.active))) throw new Error("PROMO:Los productos del combo deben estar activos.");
    if (active && effective.gifts?.some(g => !catalog[g.productId].active)) throw new Error("PROMO:Activa los productos de regalo o guarda esta promoción en pausa.");
    // Never overwrite a redemption count from an earlier read while an order is using it.
    tx.set(ref, {
      type, value, active, minCents, expiresAt, usageLimit,
      ...extra,
      ...(body.bundle === null ? { bundle: FieldValue.delete() } : {}),
      memberGroupId: FieldValue.delete(),
      ...(body.partner !== undefined || !snap.exists ? { partner } : {}),
      ...(body.startsAt !== undefined || !snap.exists ? { startsAt } : {}),
      ...(!snap.exists ? { usedCount: 0, createdAt: Date.now() } : {}),
      updatedAt: Date.now(),
    }, { merge: true });
    return snap;
  }).catch(error => {
    if (error instanceof Error && error.message.startsWith("PROMO:")) return { error: error.message.slice(6) };
    throw error;
  });
  if (existing && "error" in existing) return NextResponse.json({ error: existing.error }, { status: 400 });
  if (!existing) return NextResponse.json({ error: body.createOnly ? "Ese código ya existe. Edítalo desde la lista." : "Ese cupón ya no existe. Actualiza la lista." }, { status: 409 });

  await auditLog({
    action: "coupon.save",
    actor: actorFrom(decoded),
    summary: `${existing.exists ? "Editó" : "Creó"} el cupón ${code} (${describeDeal(type, value)})${
      active ? "" : ", desactivado"
    }`,
    meta: { code, type, value, active, minCents, usageLimit, startsAt, expiresAt, partner, ...extra },
    // An aggressive coupon gives money away the moment it exists: half-off or
    // more, or an active discount with no redemption cap, deserves the ⚠️.
    flagged: active && ((type === "percent" && value >= 50) || (type === "fixed" && value >= 2000) || usageLimit === 0),
  });
  return NextResponse.json({ ok: true, code });
}

/** Delete a coupon (admin only). */
export async function DELETE(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const code = normalizeCode(new URL(req.url).searchParams.get("code"));
  if (!validCouponCode(code)) return NextResponse.json({ error: "Código inválido" }, { status: 400 });
  const ref = adminDb().doc(`coupons/${code}`);
  const removed = await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (Number(snap.data()?.usedCount) > 0) return false;
    // A released reservation can return the counter to zero. Keep its history
    // and prevent reusing the same code for a different campaign.
    const history = await tx.get(adminDb().collection("orders").where("couponCode", "==", code).limit(1));
    if (!history.empty) return false;
    tx.delete(ref);
    return true;
  });
  if (!removed) return NextResponse.json({ error: "Este cupón tiene usos o pedidos asociados. Puedes pausarlo para conservar el historial." }, { status: 409 });

  await auditLog({
    action: "coupon.delete",
    actor: actorFrom(decoded),
    summary: `Borró el cupón ${code}`,
    meta: { code },
    flagged: true,
  });
  return NextResponse.json({ ok: true });
}
