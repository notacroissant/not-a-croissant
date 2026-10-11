import { FieldPath } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { normalizeCode, couponFromData, validCouponCode } from "@/lib/coupon";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import type { CouponType } from "@/lib/types";

export const runtime = "nodejs";

/** The coupon's deal in plain Spanish, e.g. "10% de descuento" / "$5.00 de descuento" / "envío gratis". */
function describeDeal(type: CouponType, value: number): string {
  if (type === "percent") return `${value}% de descuento`;
  if (type === "fixed") return `${fmtCents(value)} de descuento`;
  return "envío gratis";
}

/** List coupons (admin only). */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const cursor = new URL(req.url).searchParams.get("cursor");
  if (cursor && !validCouponCode(cursor)) return NextResponse.json({ error: "Página inválida" }, { status: 400 });
  try {
    let query = adminDb().collection("coupons").orderBy(FieldPath.documentId()).limit(201);
    if (cursor) query = query.startAfter(cursor);
    const snap = await query.get(), page = snap.docs.slice(0, 200);
    const coupons = page.map(d => couponFromData(d.id, d.data()));
    return NextResponse.json({ coupons, nextCursor: snap.size > 200 ? page[199].id : null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "No se pudieron cargar las promociones." }, { status: 503 }); }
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
  if (!["percent", "fixed", "shipping"].includes(type)) return NextResponse.json({ error: "Selecciona un tipo de descuento válido." }, { status: 400 });
  const value = type === "shipping" ? 0 : Number(body.value);
  const minCents = Number(body.minCents ?? 0);
  const usageLimit = Number(body.usageLimit ?? 0);
  const startsAt = body.startsAt == null ? null : Number(body.startsAt);
  const expiresAt = body.expiresAt == null ? null : Number(body.expiresAt);
  const partner = typeof body.partner === "string" ? body.partner.trim().slice(0, 80) : "";
  const active = body.active !== false;
  const memberGroupId = body.memberGroupId ?? "";
  const maxDiscountCents = body.maxDiscountCents == null ? null : Number(body.maxDiscountCents);
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
  if (maxDiscountCents !== null && (!Number.isSafeInteger(maxDiscountCents) || maxDiscountCents <= 0)) return NextResponse.json({ error: "El tope de descuento debe ser un importe positivo." }, { status: 400 });
  if (![value, minCents, usageLimit].every(n => Number.isSafeInteger(n) && n >= 0)
    || (type !== "shipping" && value < 1) || (type === "percent" && value > 100)
    || [startsAt, expiresAt].some(n => n !== null && (!Number.isSafeInteger(n) || n <= 0 || n > 8640000000000000))
    || (startsAt && expiresAt && startsAt >= expiresAt)) {
    return NextResponse.json({ error: "Revisa el descuento, el mínimo, los usos y las fechas de vigencia." }, { status: 400 });
  }
  const ref = adminDb().doc(`coupons/${code}`);
  const existing = await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (body.createOnly === true && snap.exists) return null;
    if (body.editOnly === true && !snap.exists) return null;
    if (snap.data()?.memberGroupId) {
      // A retired restriction can only be paused, never silently made public.
      if (active) return { blocked: true as const };
      tx.update(ref, { active: false, updatedAt: Date.now() });
      return snap;
    }
    if (memberGroupId) return { blocked: true as const };
    if (!snap.exists) {
      const history = await tx.get(adminDb().collection("orders").where("couponCode", "==", code).limit(1));
      if (!history.empty) return { history: true as const };
    }
    // Never overwrite a redemption count from an earlier read while an order is using it.
    tx.set(ref, {
      type, value, active, minCents, expiresAt, usageLimit,
      ...(body.maxDiscountCents !== undefined || !snap.exists ? { maxDiscountCents: type === "percent" ? maxDiscountCents : null } : {}),
      ...(body.notes !== undefined || !snap.exists ? { notes } : {}),
      ...(body.memberGroupId !== undefined || !snap.exists ? { memberGroupId } : {}),
      ...(body.partner !== undefined || !snap.exists ? { partner } : {}),
      ...(body.startsAt !== undefined || !snap.exists ? { startsAt } : {}),
      ...(!snap.exists ? { usedCount: 0, createdAt: Date.now() } : {}),
      updatedAt: Date.now(),
    }, { merge: true });
    return snap;
  });
  if (!existing) return NextResponse.json({ error: body.createOnly ? "Ese código ya existe. Edítalo desde la lista." : "Ese cupón ya no existe. Actualiza la lista." }, { status: 409 });

  if ("blocked" in existing) return NextResponse.json({ error: "El programa de membresías está cerrado. Duplica el descuento con un código nuevo, sin restricción de membresía, y actívalo cuando corresponda." }, { status: 409 });
  if ("history" in existing) return NextResponse.json({ error: "Ese código tiene pedidos históricos. Utiliza un código nuevo para no mezclar campañas." }, { status: 409 });
  await auditLog({
    action: "coupon.save",
    actor: actorFrom(decoded),
    summary: `${existing.exists ? "Editó" : "Creó"} el cupón ${code} (${describeDeal(type, value)})${
      active ? "" : ", desactivado"
    }`,
    meta: { code, type, value, active, minCents, usageLimit, startsAt, expiresAt, partner, maxDiscountCents },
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
    const history = await tx.get(adminDb().collection("orders").where("couponCode", "==", code).limit(1));
    if (Number(snap.data()?.usedCount) > 0 || !history.empty) return false;
    tx.delete(ref);
    return true;
  });
  if (!removed) return NextResponse.json({ error: "Este cupón tiene usos. Puedes pausarlo para conservar el historial." }, { status: 409 });

  await auditLog({
    action: "coupon.delete",
    actor: actorFrom(decoded),
    summary: `Borró el cupón ${code}`,
    meta: { code },
    flagged: true,
  });
  return NextResponse.json({ ok: true });
}
