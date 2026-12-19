import { PhotoError } from "@/lib/deliveryPhotoServer";
import { sendOrderNotification } from "@/lib/orderNotifications";
import { effectiveTimeSlot, isTimeSlot } from "@/lib/serviceSchedule";
import { after, NextResponse } from "next/server";
import { adminDb, verifyStaff } from "@/lib/firebase/admin";
import { actorFrom, auditLog } from "@/lib/audit";
import { isPreparation, kitchenDate, MAX_READY_BATCH, validKitchenDate } from "@/lib/kitchen";
import { changeKitchenOrder, KitchenError, loadKitchen, markKitchenOrdersReady, type KitchenChange, type KitchenReadyBatch } from "@/lib/kitchenServer";
import { dateConfirmedEmail, sendEmail, statusChangeEmail } from "@/lib/email";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
async function staff(req: Request) { return verifyStaff(req.headers.get("authorization"), ["admin", "kitchen"]); }
function validOrderRef(o: { orderId?: unknown; version?: unknown } | null): boolean {
  return !!o && typeof o.orderId === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(o.orderId) && typeof o.version === "string" && o.version.length <= 300;
}
async function notifyChange(result: Awaited<ReturnType<typeof changeKitchenOrder>>, withPhoto = false) {
  if (!result.changed) return;
  const o = result.order;
  try {
    if ("dateChanged" in result && result.dateChanged) {
      sincronizarEntregaEnSegundoPlano(o as never);
      if (o.customerEmail) await sendEmail({ orderId: o.id, to: o.customerEmail, ...dateConfirmedEmail(o.orderNum, o.confirmedDate!, o.fulfillment, o.fulfillment === "delivery" && o.paymentStatus !== "paid", o.id, o.locale, effectiveTimeSlot(o), o.checkoutMode === "zelle-link", o.totalCents, o) });
      await sendOrderNotification(o.id, "date-confirmed");
    } else if ((result.action === "advance" || result.action === "ready") && result.to >= 2) {
      await sendOrderNotification(o.id, `status-${result.to as 2 | 3 | 4}`);
      if (o.customerEmail) await sendEmail({ orderId: o.id, to: o.customerEmail, ...statusChangeEmail(o.orderNum, result.to as 2 | 3 | 4, o.fulfillment, o.locale, withPhoto, o.userId === "manual") });
    }
  } catch (e) { console.error("[kitchen] customer notification failed", e); }
}
function failure(e: unknown) {
  if (e instanceof PhotoError) return NextResponse.json({ error: e.message }, { status: 400, headers });
  if (e instanceof KitchenError) return NextResponse.json({ error: e.message }, { status: e.status, headers });
  console.error("[kitchen] request failed", e);
  return NextResponse.json({ error: "No se pudo actualizar el obrador. Comprueba la conexión." }, { status: 503, headers });
}
export async function GET(req: Request) {
  try {
    const user = await staff(req);
    if (!user?.decoded) return NextResponse.json({ error: "Necesitas acceso de obrador." }, { status: 403, headers });
    const params = new URL(req.url).searchParams;
    const date = params.get("date") || kitchenDate();
    const focus = params.get("focus") || undefined;
    if (!validKitchenDate(date)) return NextResponse.json({ error: "Fecha inválida." }, { status: 400, headers });
    if (focus && !/^[a-zA-Z0-9_-]{1,160}$/.test(focus)) return NextResponse.json({ error: "Pedido inválido." }, { status: 400, headers });
    return NextResponse.json(await loadKitchen(date, user.decoded.uid, user.role as "admin" | "kitchen", focus), { headers });
  } catch (e) { return failure(e); }
}
export async function POST(req: Request) {
  try {
    const user = await staff(req);
    if (!user?.decoded) return NextResponse.json({ error: "Necesitas acceso de obrador." }, { status: 403, headers });
    let body: KitchenChange | KitchenReadyBatch;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400, headers }); }
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Cambio inválido." }, { status: 400, headers });
    if (body.action === "ready-many") {
      if (!validKitchenDate(body.date) || !(body.slot === "all" || body.slot === "unassigned" || isTimeSlot(body.slot)) || !Array.isArray(body.orders) || !body.orders.length || body.orders.length > MAX_READY_BATCH || !body.orders.every(validOrderRef)) return NextResponse.json({ error: "Selección inválida." }, { status: 400, headers });
      const results = await markKitchenOrdersReady(body, user.decoded.uid, user.role as "admin" | "kitchen");
      await auditLog({ action: "kitchen.change", actor: actorFrom(user.decoded), summary: `Marcó ${results.length} pedidos como listos`, meta: { orderIds: results.map(r => r.order.id), date: body.date, slot: body.slot, to: 2 }, flagged: false });
      after(async () => { await Promise.all(results.map(r => notifyChange(r))); });
      return NextResponse.json({ ok: true, status: 2, count: results.length }, { headers });
    }
    if (!validOrderRef(body) || !["advance", "ready", "undo", "schedule", "approve", "confirm"].includes(body.action) || (body.allowUnpaid !== undefined && typeof body.allowUnpaid !== "boolean")) return NextResponse.json({ error: "Cambio inválido." }, { status: 400, headers });
    const result = await changeKitchenOrder(body, user.decoded.uid, user.role as "admin" | "kitchen");
    await auditLog({ action: "kitchen.change", actor: actorFrom(user.decoded), summary: `Obrador: ${body.action} en ${result.order.orderNum}`, meta: { orderId: body.orderId, from: result.from, to: result.to, date: result.order.confirmedDate, timeSlot: effectiveTimeSlot(result.order), deliveryException: result.order.deliveryException === true, allowUnpaid: body.allowUnpaid === true }, flagged: body.action === "approve" || body.action === "undo" || body.allowUnpaid === true });
    // Existing customer notifications happen only after a successful transaction.
    // Retrying a stale action cannot advance twice or send another notification.
    if (result.changed) after(() => notifyChange(result, !!body.deliveryPhoto));
    return NextResponse.json({ ok: true, status: result.to }, { headers });
  } catch (e) { return failure(e); }
}
export async function PUT(req: Request) {
  try {
    const user = await staff(req);
    if (!user?.decoded || user.role !== "admin") return NextResponse.json({ error: "Solo un administrador configura la producción." }, { status: 403, headers });
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400, headers }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new KitchenError("Configuración inválida.", 400);
    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (body.trayCapacity !== undefined) {
      if (typeof body.trayCapacity !== "number" || !Number.isInteger(body.trayCapacity) || body.trayCapacity < 0 || body.trayCapacity > 100) throw new KitchenError("Indica de 1 a 100 unidades por bandeja, o 0 para ocultar la estimación.", 400);
      patch.trayCapacity = body.trayCapacity;
    }
    if (body.productId !== undefined) {
      if (typeof body.productId !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(body.productId) || !isPreparation(body.kind)) throw new KitchenError("Producto o preparación inválidos.", 400);
      patch.kinds = { [body.productId]: body.kind };
    }
    if (Object.keys(patch).length === 1) throw new KitchenError("No hay cambios.", 400);
    await adminDb().doc("kitchenConfig/settings").set(patch, { merge: true });
    await auditLog({ action: "kitchen.config", actor: actorFrom(user.decoded), summary: "Actualizó la organización de producción", meta: patch });
    return NextResponse.json({ ok: true }, { headers });
  } catch (e) { return failure(e); }
}

