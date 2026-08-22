import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * El obrador adjunta el comprobante de un Zelle, o lo quita.
 *
 * Faltaba, y se notaba justo donde más: un pedido cargado a mano es casi
 * siempre uno que llegó por Instagram o por WhatsApp, con la captura del Zelle
 * en la misma conversación. Esa captura no tenía dónde ir. La única forma de
 * guardar un comprobante era que el cliente lo subiera desde su cuenta — y
 * quien pide por Instagram no tiene cuenta.
 *
 * Sin comprobante guardado, la prueba de que te pagaron vive en el teléfono de
 * quien atendió el mensaje. Un teléfono que se cambia, o un chat que se borra.
 *
 * La ruta del cliente (/api/orders/zelle-proof) no vale para esto: exige que el
 * pedido sea SUYO, y un pedido manual no es de nadie. Ésta pide admin, que es
 * el mismo permiso que verificar un pago.
 */

/** Los sitios de los que se acepta un comprobante: sólo nuestro Storage. */
const HOSTS = /(^|\.)firebasestorage\.googleapis\.com$|(^|\.)storage\.googleapis\.com$|(^|\.)firebasestorage\.app$/;

export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: { orderId?: string; url?: string | null };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  // `url: null` quita el comprobante. Hace falta: adjuntar la captura
  // equivocada y no poder deshacerlo deja el pedido diciendo que te pagaron
  // otra persona.
  const quitar = body.url === null || body.url === "";
  const url = String(body.url ?? "").trim();

  if (!quitar) {
    let host = "";
    try {
      host = new URL(url).host;
    } catch {
      return NextResponse.json({ error: "Comprobante inválido" }, { status: 400 });
    }
    // Sólo nuestro Storage, y no un enlace cualquiera: si no, el "comprobante"
    // de un pedido podría ser una imagen alojada en cualquier sitio, que el día
    // que haga falta enseñarla puede haber desaparecido o haber cambiado.
    if (!HOSTS.test(host)) {
      return NextResponse.json({ error: "Comprobante inválido" }, { status: 400 });
    }
  }

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.paymentMethod !== "zelle") {
    return NextResponse.json({ error: "Este pedido no es de Zelle." }, { status: 400 });
  }

  await ref.update({
    zelleProofUrl: quitar ? null : url,
    // La marca de cuándo se dijo que estaba mandado. Al quitar el comprobante
    // se borra también: si no, el pedido quedaría diciendo "mandado" sin nada
    // que lo respalde.
    zelleMarkedSentAt: quitar ? null : Date.now(),
  });

  await auditLog({
    action: "order.zelle-proof",
    actor: actorFrom(decoded),
    summary: quitar
      ? `Quitó el comprobante de Zelle del pedido ${order.orderNum}`
      : `Adjuntó el comprobante de Zelle del pedido ${order.orderNum}`,
    meta: { orderId, orderNum: order.orderNum, quitar },
    // Es la prueba de un cobro: que se pueda mirar quién la puso y cuándo.
    flagged: true,
  });

  return NextResponse.json({ ok: true });
}
