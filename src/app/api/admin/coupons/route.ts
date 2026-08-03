import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { normalizeCode, couponFromData } from "@/lib/coupon";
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

  const snap = await adminDb().collection("coupons").limit(200).get();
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

  const code = normalizeCode(body.code);
  if (!code || code.length < 3) {
    return NextResponse.json({ error: "El código debe tener al menos 3 caracteres" }, { status: 400 });
  }
  const type: CouponType = (["percent", "fixed", "shipping"] as CouponType[]).includes(body.type as CouponType)
    ? (body.type as CouponType)
    : "percent";

  // Value: percent 1-100, fixed = dollars→cents (already cents from client), shipping ignored.
  let value = 0;
  if (type === "percent") value = Math.max(1, Math.min(100, Math.round(Number(body.value) || 0)));
  else if (type === "fixed") value = Math.max(1, Math.round(Number(body.value) || 0));

  const minCents = Math.max(0, Math.round(Number(body.minCents) || 0));
  const usageLimit = Math.max(0, Math.round(Number(body.usageLimit) || 0));
  const rawExpiry = Number(body.expiresAt);
  const expiresAt = Number.isFinite(rawExpiry) && rawExpiry > 0 ? rawExpiry : null;
  const active = body.active !== false;

  const ref = adminDb().doc(`coupons/${code}`);
  const existing = await ref.get();
  await ref.set(
    {
      type,
      value,
      active,
      minCents,
      expiresAt,
      usageLimit,
      // Preserve redemptions on edit; start at 0 for a brand-new coupon.
      usedCount: existing.exists ? Number(existing.data()?.usedCount) || 0 : 0,
      createdAt: existing.exists ? Number(existing.data()?.createdAt) || Date.now() : Date.now(),
      updatedAt: Date.now(),
    },
    { merge: true }
  );

  await auditLog({
    action: "coupon.save",
    actor: actorFrom(decoded),
    summary: `${existing.exists ? "Editó" : "Creó"} el cupón ${code} (${describeDeal(type, value)})${
      active ? "" : ", desactivado"
    }`,
    meta: { code, type, value, active, minCents, usageLimit, expiresAt },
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
  if (!code) return NextResponse.json({ error: "Falta el código" }, { status: 400 });
  await adminDb().doc(`coupons/${code}`).delete();

  await auditLog({
    action: "coupon.delete",
    actor: actorFrom(decoded),
    summary: `Borró el cupón ${code}`,
    meta: { code },
    flagged: true,
  });
  return NextResponse.json({ ok: true });
}
