import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { adminDeliveryAreaIssue, deliveryAreaIssue, deliveryAreaResponse, deliveryAreaStatus } from "@/lib/deliveryArea";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import type { Order, DeliveryAddress } from "@/lib/types";

export const runtime = "nodejs";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** Staff explicitly accepts or rejects a proposed manual-order delivery address.
 * This never changes the date, delivery charge or payment state. */
export async function POST(req: Request) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const id = body?.orderId, action = body?.action;
  if (typeof id !== "string" || !ID.test(id) || !["apply", "reject"].includes(action))
    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  if (body.deliveryAreaException !== undefined && typeof body.deliveryAreaException !== "boolean") {
    return NextResponse.json({ error: "La autorización de zona debe ser explícita." }, { status: 400 });
  }
  const db = adminDb(), ref = db.doc(`orders/${id}`), before = (await ref.get()).data() as Order | undefined;
  const proposal = before?.manualCustomerAddressPending;
  if (!before || before.userId !== "manual" || before.source !== "manual" || before.fulfillment !== "delivery" ||
    before.cancelledAt || before.paymentStatus === "refunded" || before.status >= 3 || !proposal) {
    return NextResponse.json({ error: "No hay una dirección pendiente aplicable." }, { status: 409 });
  }
  let approved: DeliveryAddress | null = null;
  let deliveryAreaException = false;
  if (action === "apply") {
    const cfg = (await db.doc("config/store").get()).data() ?? {};
    const google = await comprobarDireccion(textoDeDireccion({ line1: proposal.line1, city: proposal.city, zip: proposal.zip }));
    const areaIssue = adminDeliveryAreaIssue(google, body.deliveryAreaException === true, cfg);
    if (areaIssue) return NextResponse.json(deliveryAreaResponse(areaIssue, "es", cfg), { status: deliveryAreaStatus(areaIssue) });
    deliveryAreaException = body.deliveryAreaException === true && deliveryAreaIssue(google, cfg) !== null;
    approved = {
      line1: google?.precision === "exacta" ? google.line1 || proposal.line1 : proposal.line1,
      line2: proposal.line2, city: google?.precision === "exacta" ? google.city || proposal.city : proposal.city,
      zip: google?.precision === "exacta" ? google.zip || proposal.zip : proposal.zip,
      instructions: proposal.instructions,
      lat: google?.precision === "exacta" ? google.lat : null,
      lng: google?.precision === "exacta" ? google.lng : null,
    };
  }
  let saved: Order | null;
  try {
    saved = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const current = snap.data() as Order | undefined;
      if (!current || current.userId !== "manual" || current.source !== "manual" ||
        current.cancelledAt || current.paymentStatus === "refunded" ||
        current.fulfillment !== "delivery" || current.status >= 3 ||
        JSON.stringify(current.manualCustomerAddressPending) !== JSON.stringify(proposal))
        return null;
      const patch = { ...(approved ? { address: approved, deliveryAreaException } : {}),
        manualCustomerAddressPending: null, manualCustomerAddressReviewedAt: Date.now(),
      };
      tx.update(ref, patch);
      return { ...current, ...patch, id } as Order;
    });
  } catch {
    return NextResponse.json({ error: "No pudimos actualizar la dirección." }, { status: 500 });
  }
  if (!saved) return NextResponse.json({ error: "El pedido cambió; actualízalo antes de decidir." }, { status: 409 });
  if (approved) sincronizarEntregaEnSegundoPlano(saved as never);
  await auditLog({ action: "order.edit", actor: actorFrom(admin),
    summary: `${action === "apply" ? "Aplicó" : "Rechazó"} la dirección enviada por el cliente para el pedido manual ${saved.orderNum}`,
    meta: { orderId: id, manualCustomerAddress: true, action, ...(approved ? { deliveryAreaException } : {}) }, flagged: action === "apply" });
  return NextResponse.json({ ok: true, geocoded: approved !== null && approved.lat !== null });
}
