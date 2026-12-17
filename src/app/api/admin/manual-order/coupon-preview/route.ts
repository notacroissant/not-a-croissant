import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { lineTotalCents, snapQtyAdmin, MAX_QTY, wholesaleById } from "@/lib/catalog";
import { normalizeCode, validCouponCode, couponFromData } from "@/lib/coupon";
import { quoteManualCoupon } from "@/lib/manualOrderCoupon";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";
import type { OrderItem } from "@/lib/types";

export const runtime = "nodejs";

/** Authenticated preview; does not create, reserve or charge any order. */
export async function POST(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  const code = normalizeCode(body.couponCode);
  if (!validCouponCode(code)) return NextResponse.json({ valid: false, reason: "Escribe un código válido." }, { status: 400 });
  const lines = body.items;
  if (!Array.isArray(lines) || !lines.length || lines.length > 40 ||
      lines.some(l => !l || typeof l.productId !== "string" || typeof l.qty !== "number" || !Number.isFinite(l.qty) || l.qty <= 0 || l.qty > MAX_QTY) ||
      new Set(lines.map(l => l.productId)).size !== lines.length)
    return NextResponse.json({ valid: false, reason: "Revisa los productos y sus cantidades." }, { status: 400 });

  const couponSnap = await adminDb().doc(`coupons/${code}`).get();
  if (!couponSnap.exists) return NextResponse.json({ valid: false, reason: "Ese cupón no existe." }, { status: 400 });
  const data = couponSnap.data() as Record<string, unknown>;
  const wholesale = body.wholesale === true;
  const products = await getCatalogById({ requireLive: wholesale }).catch(() => null);
  if (!products) return NextResponse.json({ valid: false, reason: "No se pudo confirmar la tarifa mayorista." }, { status: 503 });
  const catalog = wholesale ? wholesaleById(products) : products;
  const items: OrderItem[] = [];
  let itemsCents = 0;
  for (const line of lines) {
    const p = catalog[line.productId];
    if (!p) return NextResponse.json({ valid: false, reason: "Revisa los productos del carrito." }, { status: 400 });
    const qty = Math.min(snapQtyAdmin(p, line.qty), MAX_QTY);
    if (!Number.isFinite(qty) || qty <= 0) return NextResponse.json({ valid: false, reason: "Revisa las cantidades." }, { status: 400 });
    const cents = lineTotalCents(p, qty);
    itemsCents += cents;
    items.push({ productId: p.id, name: p.nameEs, emoji: p.emoji, unit: p.unit, qty, unitPriceCents: p.priceCents, lineTotalCents: cents });
  }
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
  const rawFee = Number(cfg.deliveryFeeCents);
  const fee = Number.isFinite(rawFee) && rawFee >= 0 ? Math.floor(rawFee) : DEFAULT_DELIVERY_FEE_CENTS;
  const fulfillment = body.fulfillment === "delivery" ? "delivery" : "pickup";
  const deliveryFeeCents = fulfillment === "delivery" ? fee : 0;
  const date = typeof body.date === "string" ? body.date : "";
  const result = quoteManualCoupon({
    coupon: couponFromData(code, data), referrerUid: data.referrerUid,
    items, itemsCents, deliveryFeeCents, fulfillment, date, wholesale, prepaid: body.prepaid === true,
  });
  if (!result.valid) return NextResponse.json(result, { status: 400 });
  return NextResponse.json({
    valid: true, code, discountCents: result.discountCents, itemsCents, deliveryFeeCents,
    totalCents: itemsCents + deliveryFeeCents - result.discountCents,
  }, { headers: { "Cache-Control": "no-store" } });
}
