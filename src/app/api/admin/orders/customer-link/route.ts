import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { guestLinkForEmail } from "@/lib/guest";
import { issueManualOrderLink, manualOrderId, ManualLinkError, safeManualOrderLinkOrigin } from "@/lib/manualOrderLink";
import { siteBaseUrl } from "@/lib/site";
import { rateLimit } from "@/lib/rateLimit";
import { auditLog, actorFrom } from "@/lib/audit";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

/** Generates a customer destination, never a new order, charge or message. */
export async function POST(req: Request) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return json({ error: "Sin permiso" }, 403);
  if (!safeManualOrderLinkOrigin(req)) return json({ error: "Origen no autorizado" }, 403);
  const body = await req.json().catch(() => null);
  if (!manualOrderId(body?.orderId)) return json({ error: "Pedido inválido" }, 400);
  const limit = await rateLimit(`admin-customer-link:${admin.uid}`, 60, 600_000);
  if (!limit.ok) return json({ error: "Demasiados intentos. Vuelve a intentarlo más tarde." }, 429);
  const id = body.orderId as string;
  try {
    const db = adminDb(), order = (await db.doc(`orders/${id}`).get()).data();
    if (!order) return json({ error: "Pedido no encontrado" }, 404);
    let url: string, kind: "manual" | "guest" | "account", expiresAt: number | null = null;
    // Preserve the order's language when present; absent preferences are not
    // inferred from the customer's name, email or address.
    const locale = order.locale === "es" ? "es" : "en";
    if (order.userId === "manual" && order.source === "manual") {
      const issued = await issueManualOrderLink(id, body.replaceExisting === true);
      url = issued.url; expiresAt = issued.expiresAt; kind = "manual";
    } else {
      if (typeof order.userId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(order.userId)) return json({ error: "Revisa la cuenta asociada al pedido." }, 409);
      const profile = (await db.doc(`users/${order.userId}`).get()).data();
      if (!profile || profile.role !== "customer") return json({ error: "Revisa la cuenta asociada al pedido." }, 409);
      if (profile.guest === true) {
        const guest = typeof order.customerEmail === "string" ? await guestLinkForEmail(id, order.customerEmail) : null;
        if (!guest) return json({ error: "No se pudo preparar el acceso de invitado. Revisa el correo del pedido." }, 409);
        url = guest; kind = "guest";
      } else {
        const destination = `/app/orders?order=${encodeURIComponent(id)}&lang=${locale}`;
        url = `${siteBaseUrl()}/login?next=${encodeURIComponent(destination)}`;
        kind = "account";
      }
    }
    const localized = new URL(url); localized.searchParams.set("lang", locale);
    await auditLog({ action: "order.note", actor: actorFrom(admin),
      summary: "Preparó el enlace del pedido para compartir con el cliente",
      meta: { orderId: id, kind }, flagged: false }).catch(() => {});
    return json({ url: localized.toString(), orderId: id, kind, expiresAt, locale });
  } catch (error) {
    return json({ error: error instanceof ManualLinkError ? error.message : "No se pudo preparar el enlace.",
      code: error instanceof ManualLinkError ? error.code : "LINK_UNAVAILABLE" }, error instanceof ManualLinkError ? error.status : 500);
  }
}
