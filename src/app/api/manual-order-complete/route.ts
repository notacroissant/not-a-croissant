import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { manualOrderFromLink, manualOrderPublicSummary, ManualLinkError, safeManualOrderLinkOrigin } from "@/lib/manualOrderLink";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import type { Order } from "@/lib/types";
import { sendAdminPush } from "@/lib/push";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";

export const runtime = "nodejs";
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max + 1) : "";
const emailOk = (s: string) => !s || s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const phoneOk = (s: string) => !s || s.length <= 40 && s.replace(/\D/g, "").length >= 7;

export async function POST(req: Request) {
  if (!safeManualOrderLinkOrigin(req)) return NextResponse.json({ error: "Origen no autorizado" }, { status: 403 });
  const rl = await rateLimit(`manual-complete:${clientIp(req)}`, 50, 60 * 60_000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
  if (Number(req.headers.get("content-length") || 0) > 4096) return NextResponse.json({ error: "Datos demasiado largos" }, { status: 413 });
  const body = await req.json().catch(() => null);
  try {
    const verified = await manualOrderFromLink(body?.orderId, body?.token);
    if (body?.action === "read") return NextResponse.json(manualOrderPublicSummary(verified.order), { headers: { "Cache-Control": "no-store" } });
    if (body?.action !== "save") return NextResponse.json({ error: "Acción inválida." }, { status: 400 });

    const saveLimit = await rateLimit(`manual-complete-order:${body.orderId}`, 10, 60 * 60_000);
    if (!saveLimit.ok) return tooManyRequests(saveLimit.retryAfterSec);
    const customerName = text(body.customerName, 100);
    const customerEmail = text(body.customerEmail, 254).toLowerCase();
    const customerPhone = text(body.customerPhone, 40);
    if (customerName.length < 2 || customerName.length > 100 || !emailOk(customerEmail) || !phoneOk(customerPhone)) {
      return NextResponse.json({ error: "Revisa el nombre, correo y teléfono." }, { status: 400 });
    }
    // Keep manual delivery coordinates authoritative until staff checks the change.
    const address = body.address;
    const delivery = verified.order.fulfillment === "delivery";
    let proposal: Record<string, string | null> | null = null;
    if (delivery && address && typeof address === "object" && !Array.isArray(address)) {
      const line1 = text(address.line1, 140), city = text(address.city, 80), zip = text(address.zip, 12);
      const line2 = text(address.line2, 80), instructions = text(address.instructions, 240);
      if (!line1 || line1.length > 140 || !city || city.length > 80 || line2.length > 80 || instructions.length > 240 || !/^\d{5}(?:-\d{4})?$/.test(zip)) {
        return NextResponse.json({ error: "Revisa la calle, ciudad y código postal." }, { status: 400 });
      }
      const unchanged = verified.order.address && !verified.order.manualCustomerAddressPending &&
        line1 === verified.order.address.line1 && city === verified.order.address.city && zip === verified.order.address.zip &&
        (line2 || null) === (verified.order.address.line2 || null) &&
        (instructions || null) === (verified.order.address.instructions || null);
      if (!unchanged) proposal = { line1, line2: line2 || null, city, zip, instructions: instructions || null };
    }
    const note = text(body.note, 600);
    if (note.length > 600) return NextResponse.json({ error: "La nota es demasiado larga." }, { status: 400 });
    const now = Date.now();
    await adminDb().runTransaction(async tx => {
      const linkRef = adminDb().doc(`manualOrderLinks/${body.orderId}`);
      const orderRef = adminDb().doc(`orders/${body.orderId}`);
      const [linkSnap, orderSnap] = await Promise.all([tx.get(linkRef), tx.get(orderRef)]);
      const latest = orderSnap.data() as Order | undefined;
      if (!latest || latest.source !== "manual" || latest.userId !== "manual" || latest.cancelledAt || latest.paymentStatus === "refunded" ||
        linkSnap.data()?.hash !== verified.link.hash || linkSnap.data()!.expiresAt < now) throw new ManualLinkError("El enlace ha caducado o el pedido está cerrado.");
      tx.update(orderRef, {
        customerName, customerEmail, customerPhone: customerPhone || null,
        customerPhoneE164: normalizeWhatsappPhone(customerPhone),
        manualCustomerDetailsAt: now,
        ...(proposal ? { manualCustomerAddressPending: proposal, manualCustomerAddressSubmittedAt: now } : {}),
        manualCustomerNote: note || null,
      });
    });
    await sendAdminPush(`Datos completados · ${verified.order.orderNum}`,
      verified.order.customerName + (proposal ? " · dirección por revisar" : " · contacto actualizado"),
      { url: "/app/admin", type: "order" }).catch(() => {});
    return NextResponse.json({ ok: true, addressReview: Boolean(proposal) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof ManualLinkError ? err.message : "No se pudieron guardar los datos." },
      { status: err instanceof ManualLinkError ? err.status : 500 });
  }
}
