import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/** Admin toggles store config (currently: whether pre-orders are open). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: {
    preordersOpen?: boolean;
    closedMessage?: string;
    zelleRecipient?: string;
    zelleName?: string;
    pickupPoints?: unknown;
    maxDozensPerDay?: unknown;
    deliveryFeeCents?: unknown;
    cardFeePct?: unknown;
    heroUrl?: unknown;
    storyUrl?: unknown;
    processUrl?: unknown;
    gallery?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const update: Record<string, unknown> = { updatedAt: Date.now() };
  if (typeof body.preordersOpen === "boolean") update.preordersOpen = body.preordersOpen;
  if (typeof body.closedMessage === "string") update.closedMessage = body.closedMessage.trim().slice(0, 300);
  if (typeof body.zelleRecipient === "string") update.zelleRecipient = body.zelleRecipient.trim();
  if (typeof body.zelleName === "string") update.zelleName = body.zelleName.trim();
  if (Array.isArray(body.pickupPoints)) {
    update.pickupPoints = body.pickupPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 20);
  }
  if (body.maxDozensPerDay !== undefined) {
    const n = Math.floor(Number(body.maxDozensPerDay));
    update.maxDozensPerDay = Number.isFinite(n) && n > 0 ? n : 0; // 0 = sin límite
  }
  if (body.deliveryFeeCents !== undefined) {
    const n = Math.floor(Number(body.deliveryFeeCents));
    update.deliveryFeeCents = Number.isFinite(n) && n >= 0 ? n : 0; // 0 = envío gratis
  }
  if (body.cardFeePct !== undefined) {
    const n = Number(body.cardFeePct);
    update.cardFeePct = Number.isFinite(n) && n > 0 ? Math.min(10, n) : 0; // 0 = sin recargo
  }
  // Landing-page media (uploaded from the admin).
  for (const k of ["heroUrl", "storyUrl", "processUrl"] as const) {
    if (typeof body[k] === "string") update[k] = String(body[k]).trim().slice(0, 500);
  }
  if (Array.isArray(body.gallery)) {
    update.gallery = body.gallery.map((u) => String(u).trim()).filter(Boolean).slice(0, 8);
  }

  await adminDb().doc("config/store").set(update, { merge: true });
  return NextResponse.json({ ok: true });
}
