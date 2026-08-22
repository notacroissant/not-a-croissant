import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { lecturaActiva, textoDeImagen } from "@/lib/vision";
import { montoGuardable, revisarComprobante } from "@/lib/comprobante";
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

  let body: { orderId?: string; url?: string | null; revisar?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  // `revisar: true` no toca el comprobante: vuelve a leer el que ya está.
  //
  // Hace falta porque la lectura corre UNA vez, al adjuntar. Un comprobante
  // guardado mientras Cloud Vision estaba sin activar —o antes de que la
  // lectura existiera— se queda sin leer para siempre, y no hay forma de
  // pedirlo salvo volver a subir la misma imagen.
  if (body.revisar === true) return await revisarElQueHay(orderId, decoded);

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
    // El veredicto viejo se limpia YA, antes de leer nada. Si no, un
    // comprobante nuevo enseñaría durante unos segundos el "coincide" del
    // anterior — y ése es justo el momento en que alguien mira y marca pagado.
    zelleProofAmountCents: null,
    zelleProofCheck: quitar ? null : "sin-revisar",
  });

  // ── Leer el monto de la captura ─────────────────────────────────────
  //
  // Después de guardar y no antes, y sin que su fallo cuente: esto es una ayuda
  // para mirar, y una ayuda que se cae no puede impedir que se guarde un
  // comprobante. Si Vision está apagada, sin activar o lenta, el pedido queda
  // igual con su captura y el veredicto en "sin revisar".
  //
  // Y no marca nada: sólo deja escrito lo que leyó, para que se vea al lado del
  // total. Una captura se edita en treinta segundos.
  if (!quitar) {
    // El try/catch es a propósito y no de más: `textoDeImagen` se traga sus
    // errores, pero que esta ruta dependa de que OTRO archivo siga haciéndolo
    // es depender de una promesa que nadie firmó. Lo encontró una prueba que
    // hace explotar la lectura: el comprobante se perdía entero.
    try {
      const texto = await textoDeImagen(url);
      if (texto) {
        const v = revisarComprobante(texto, order.totalCents);
        await ref.update({
          zelleProofCheck: v.estado,
          zelleProofAmountCents: montoGuardable(v),
        });
      }
    } catch (e) {
      console.warn("[order.zelle-proof] no se pudo leer el comprobante:", (e as Error).message);
    }
  }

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

/**
 * Volver a leer el comprobante que ya tiene el pedido.
 *
 * No escribe nada del pedido salvo el veredicto: no cambia el comprobante, ni
 * el estado del pago, ni marca nada. Es la misma ayuda de siempre, pedida a
 * mano.
 */
async function revisarElQueHay(orderId: string, decoded: { uid: string; email?: string }) {
  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (!order.zelleProofUrl) {
    return NextResponse.json({ error: "Este pedido no tiene comprobante que revisar." }, { status: 400 });
  }
  if (!lecturaActiva()) {
    return NextResponse.json({ error: "La lectura de comprobantes está apagada (VISION_OCR=off)." }, { status: 409 });
  }

  let texto: string | null = null;
  try {
    texto = await textoDeImagen(order.zelleProofUrl);
  } catch (e) {
    console.warn("[order.zelle-proof] no se pudo releer el comprobante:", (e as Error).message);
  }

  // Sin texto no se pisa lo que hubiera: si antes se había leído un monto y hoy
  // Google no contesta, borrarlo cambiaría un dato bueno por nada.
  if (!texto) {
    return NextResponse.json({
      ok: true,
      estado: "sin-revisar",
      error: "No se pudo leer la imagen. Si es la primera vez, comprueba que la API de Cloud Vision esté activada.",
    });
  }

  const v = revisarComprobante(texto, order.totalCents);
  await ref.update({ zelleProofCheck: v.estado, zelleProofAmountCents: montoGuardable(v) });

  await auditLog({
    action: "order.zelle-proof.revisar",
    actor: actorFrom(decoded),
    summary: `Volvió a leer el comprobante del pedido ${order.orderNum}: ${v.estado}`,
    meta: { orderId, orderNum: order.orderNum, estado: v.estado },
    // No es una declaración de dinero: sólo se volvió a mirar una imagen.
    flagged: false,
  });

  return NextResponse.json({ ok: true, estado: v.estado });
}
