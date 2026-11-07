import { checkShopper } from "@/lib/botProtection";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { isPickupDateValid } from "@/lib/format";
import { destinatariosDeAvisos } from "@/lib/correosServer";
import { sendEmail } from "@/lib/email";
import { sendAdminPush } from "@/lib/push";
import { siteBaseUrl } from "@/lib/site";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cap = (v: unknown, n: number) => typeof v === "string" ? v.trim().slice(0, n) : "";
const escapeHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A request for personal confirmation, not a paid order or a capacity reservation. */
export async function POST(req: Request) {
  const blocked = await checkShopper();
  if (blocked) return blocked;
  const rl = await rateLimit(`preorder:${clientIp(req)}`, 8, 10 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const email = cap(body.email, 200).toLowerCase();
  const name = cap(body.name, 120);
  const product = cap(body.product, 2000);
  const date = cap(body.date, 10);
  if (!EMAIL_RE.test(email) || !name || !product) {
    return NextResponse.json({ error: "Nombre, email y producto son requeridos" }, { status: 400 });
  }
  const parsedDate = new Date(date + "T12:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime())
    || parsedDate.toISOString().slice(0, 10) !== date || !isPickupDateValid(date, new Date(Date.now()))) {
    return NextResponse.json({ error: "Elige una fecha de hoy o posterior según el calendario de Nueva York." }, { status: 400 });
  }
  if (body.fulfillment !== "pickup" && body.fulfillment !== "delivery") {
    return NextResponse.json({ error: "Elige retiro o entrega" }, { status: 400 });
  }

  const data = {
    name, email, product, date,
    phone: cap(body.phone, 40) || null,
    fulfillment: body.fulfillment,
    notes: cap(body.notes, 1000) || null,
    status: "new",
    createdAt: FieldValue.serverTimestamp(),
  };
  const db = adminDb();
  const ref = db.collection("preorders").doc();
  // Check closure and that the selected date is not in the past in the same transaction,
  // including forms left open and delayed or retried transactions.
  const unavailable = await db.runTransaction(async (tx) => {
    const cfg = (await tx.get(db.doc("config/store"))).data() ?? {};
    if (cfg.preordersOpen === false) return "No estamos recibiendo solicitudes en este momento.";
    if (!isPickupDateValid(date, new Date(Date.now()))) return "Elige una fecha de hoy o posterior según el calendario de Nueva York.";
    tx.create(ref, data);
    return null;
  });
  if (unavailable) return NextResponse.json({ error: unavailable }, { status: 409 });

  // Persist first. A delivery failure must never make the visitor submit again.
  // Await the notifications so the runtime cannot end while they are in flight.
  try {
    const recipients = await destinatariosDeAvisos();
    const results = await Promise.allSettled([
      ...recipients.map((to) => sendEmail({
        to,
        subject: "Nueva solicitud desde la web · Not a Croissant",
        preview: "Hay una solicitud pendiente de confirmar en el panel.",
        footerNote: "Aviso interno de una solicitud recibida en la web.",
        body: `<p><b>Nueva solicitud pendiente de confirmar</b></p>
          <p>${escapeHtml(name)} · ${escapeHtml(email)}</p>
          <p>${escapeHtml(product)}</p>
          <p>Fecha solicitada: ${escapeHtml(date)} · ${data.fulfillment === "delivery" ? "Entrega" : "Retiro"}</p>
          <p>Esta solicitud todavía no es un pedido confirmado ni un pago.</p>
          <p><a href="${siteBaseUrl()}/app/admin?s=pedidos">Abrir solicitudes en el panel</a></p>`,
      })),
      sendAdminPush("Nueva solicitud web", "Revisa los datos y contacta al cliente para confirmar.",
        { url: "/app/admin?s=pedidos", type: "preorder" }),
    ]);
    if (!recipients.length || results.some((r) => r.status === "rejected" || (r.status === "fulfilled" && r.value === false))) {
      console.warn("[preorder] Solicitud guardada; algún aviso no se pudo enviar", ref.id);
    }
  } catch (e) {
    console.error("[preorder] Solicitud guardada; falló el aviso", ref.id, e);
  }
  return NextResponse.json({ ok: true });
}
