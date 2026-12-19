import { validContactPhone } from "@/lib/contactPhone";
import { adminDb } from "@/lib/firebase/admin";
import { manualOrderFromLink, manualOrderPublicSummary, ManualLinkError, safeManualOrderLinkOrigin } from "@/lib/manualOrderLink";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import type { Order } from "@/lib/types";
import { sendAdminPush } from "@/lib/push";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import { activeManualGrant } from "@/lib/manualLinkPolicy";
import { privatePickupDetails } from "@/lib/pickupDetailsServer";
import { orderLinkTracking } from "@/lib/customerOrderSummary";
import { handleOrderLinkVerification, hasOrderLinkVerification, orderLinkJson as json, orderLinkScope } from "@/lib/orderLinkVerification";

export const runtime = "nodejs";
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max + 1) : "";


export async function POST(req: Request) {
  if (!safeManualOrderLinkOrigin(req)) return json({ error: "Origen no autorizado" }, 403);
  if (Number(req.headers.get("content-length") || 0) > 4096) return json({ error: "Datos demasiado largos" }, 413);
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > 4096) return json({ error: "Datos demasiado largos" }, 413);
  let body: Record<string, unknown> | null;
  try { body = JSON.parse(raw); } catch { return json({ error: "Solicitud inválida" }, 400); }
  const readOnly = body?.action === "read" || body?.action === "delivery-photo";
  const verify = body?.action === "send-code" || body?.action === "verify-code";
  if (!body || !readOnly && !verify && body.action !== "save") return json({ error: "Acción inválida." }, 400);
  // Separate read and write budgets. Minute-based tracking must not consume the
  // customer's allowance for completing their details.
  const rl = await rateLimit(`manual-complete-${readOnly ? "read" : "write"}:${clientIp(req)}`, readOnly ? 480 : 50, 60 * 60_000);
  if (!rl.ok) return json({ error: "Demasiados intentos. Inténtalo más tarde." }, 429);
  try {
    const verified = await manualOrderFromLink(body.orderId, body.token, readOnly || verify);
    const scope = orderLinkScope("manual", verified.order, verified.link.hash);
    if (verify) return await handleOrderLinkVerification(req, scope, body);
    const unlocked = hasOrderLinkVerification(req, scope);
    if (body.action === "delivery-photo") {
      if (!unlocked) return json({ code: "VERIFICATION_REQUIRED" }, 403);
      return await (await import("@/lib/deliveryPhotoServer")).readDeliveryPhoto(verified.order);
    }
    if (readOnly) {
      if (!unlocked) return json({ verified: false, canVerify: !!scope.email, tracking: orderLinkTracking(verified.order) });
      return json({ ...manualOrderPublicSummary(verified.order), pickupDetails: privatePickupDetails(verified.order) });
    }
    if (!unlocked) return json({ code: "VERIFICATION_REQUIRED" }, 403);
    if (!manualOrderPublicSummary(verified.order).canEditDetails) return json({ error: "Este pedido ya no admite cambios de datos. Contacta con el obrador." }, 409);
    const saveLimit = await rateLimit(`manual-complete-order:${verified.order.id}`, 10, 60 * 60_000);
    if (!saveLimit.ok) return json({ error: "Demasiados cambios. Inténtalo más tarde." }, 429);
    const customerName = text(body.customerName, 100), customerPhone = text(body.customerPhone, 40);
    if (customerName.length < 2 || customerName.length > 100 || !validContactPhone(customerPhone)) return json({ error: "Revisa el nombre y el teléfono." }, 400);
    const a = body?.address;
    let proposal: { line1: string; line2: string | null; city: string; zip: string; instructions: string | null } | null = null;
    if (verified.order.fulfillment === "delivery" && a && typeof a === "object" && !Array.isArray(a)) {
      const address = a as Record<string, unknown>;
      const line1 = text(address.line1, 140), city = text(address.city, 80), zip = text(address.zip, 12), line2 = text(address.line2, 80), instructions = text(address.instructions, 240);
      if (!line1 || line1.length > 140 || !city || city.length > 80 || line2.length > 80 || instructions.length > 240 || !/^\d{5}(?:-\d{4})?$/.test(zip)) return json({ error: "Revisa la calle, ciudad y código postal." }, 400);
      const unchanged = verified.order.address && !verified.order.manualCustomerAddressPending && line1 === verified.order.address.line1 && city === verified.order.address.city && zip === verified.order.address.zip && (line2 || null) === (verified.order.address.line2 || null) && (instructions || null) === (verified.order.address.instructions || null);
      if (!unchanged) proposal = { line1, line2: line2 || null, city, zip, instructions: instructions || null };
    }
    const note = text(body?.note, 600);
    if (note.length > 600) return json({ error: "La nota es demasiado larga." }, 400);
    const now = Date.now(), id = verified.order.id, db = adminDb();
    await db.runTransaction(async tx => {
      const linkRef = db.doc(`manualOrderLinks/${id}`), orderRef = db.doc(`orders/${id}`);
      const [linkSnap, orderSnap] = await Promise.all([tx.get(linkRef), tx.get(orderRef)]);
      const latest = orderSnap.data() as Order | undefined, link = linkSnap.data();
      if (!latest || latest.source !== "manual" || latest.userId !== "manual" || latest.cancelledAt || latest.paymentStatus === "refunded" || latest.status >= 3 ||
        latest.fulfillment !== verified.order.fulfillment || !activeManualGrant(link, verified.link.hash, latest, now) ||
        !hasOrderLinkVerification(req, orderLinkScope("manual", { ...latest, id }, verified.link.hash))) throw new ManualLinkError("El enlace ha caducado o el pedido ya no admite cambios.", 409);
      tx.update(orderRef, { customerName, customerPhone: customerPhone || null, customerPhoneE164: normalizeWhatsappPhone(customerPhone), manualCustomerDetailsAt: now,
        ...(proposal ? { manualCustomerAddressPending: proposal, manualCustomerAddressSubmittedAt: now } : {}), manualCustomerNote: note || null });
    });
    await sendAdminPush(`Datos completados · ${verified.order.orderNum}`, customerName + (proposal ? " · dirección por revisar" : " · contacto actualizado"), { url: "/app/admin", type: "order" }).catch(() => {});
    return json({ ok: true, addressReview: Boolean(proposal) });
  } catch (err) {
    return json({ error: err instanceof ManualLinkError ? err.message : "No se pudo actualizar el pedido." }, err instanceof ManualLinkError ? err.status : 500);
  }
}

