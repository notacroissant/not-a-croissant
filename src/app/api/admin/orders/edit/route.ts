import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { auditLog, actorFrom } from "@/lib/audit";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { sendEmail, orderEditedEmail } from "@/lib/email";
import { fmtCents, fmtQty } from "@/lib/format";
import {
  catalogFor,
  chargedCentsOf,
  lineChanges,
  paymentOutcome,
  recalcOrder,
  MAX_EDIT_ITEMS,
  MAX_REASON_LEN,
  type EditDiscount,
  type EditLine,
} from "@/lib/orderEdit";
import { envioCents, envioBlocker, envioSeEscribe } from "@/lib/envio";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import type { DeliveryAddress, Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * El obrador edita un pedido que ya existe: productos, cantidades y descuento.
 *
 * Hasta ahora un pedido era de piedra. Si el cliente llamaba para agregar media
 * docena, la única salida era cancelarlo entero y rehacerlo a mano — lo que
 * además le mandaba un correo de cancelación por algo que nadie canceló.
 *
 * `verifyAdmin` y no `verifyStaff`: esto mueve dinero de verdad.
 *
 * El orden importa. El stock se ajusta primero, en una transacción, porque es
 * lo único que puede fallar por un motivo legítimo (no queda mercadería). Luego
 * el dinero. Y sólo al final se escribe el pedido, para que un fallo de Stripe
 * nunca deje un pedido diciendo una cosa y la tarjeta otra.
 */

interface Body {
  orderId?: string;
  items?: EditLine[];
  discount?: Partial<EditDiscount>;
  /** Pasar de retiro a domicilio o al revés. Ausente = se deja como está. */
  fulfillment?: "pickup" | "delivery";
  address?: Partial<DeliveryAddress> | null;
  /** El envío escrito a mano, sólo en un mayorista a domicilio. */
  deliveryFeeCents?: unknown;
}

function limpio(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.cancelledAt) {
    return NextResponse.json({ error: "Ese pedido está cancelado. No se puede editar." }, { status: 409 });
  }

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, MAX_EDIT_ITEMS) : [];
  const rawDiscount = body.discount ?? {};
  const discount: EditDiscount = {
    mode: rawDiscount.mode === "percent" ? "percent" : "fixed",
    value: Math.max(0, Number(rawDiscount.value) || 0),
    reason: String(rawDiscount.reason ?? "").slice(0, MAX_REASON_LEN),
  };

  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;

  // ── Cambiar de retiro a domicilio, o al revés ───────────────────────
  //
  // Entra por la edición y no por una ruta propia porque cambia el TOTAL: al
  // pasar a domicilio aparece un envío que antes no existía, y al pasar a
  // retiro desaparece. Y en cuanto cambia el total, manda la regla del dinero
  // que ya está escrita aquí — si sube, queda a deber; si baja, se devuelve.
  const entregaPedida = body.fulfillment === "delivery" || body.fulfillment === "pickup" ? body.fulfillment : null;
  const entregaFinal = entregaPedida ?? (order.fulfillment === "delivery" ? "delivery" : "pickup");
  const cambiaEntrega = entregaPedida !== null && entregaPedida !== order.fulfillment;

  // A domicilio hace falta una dirección: la del pedido si ya la tenía, o la
  // que venga escrita. Sin ella el repartidor no tiene a dónde ir.
  let direccion: DeliveryAddress | null = order.address ?? null;
  if (entregaFinal === "delivery") {
    const line1 = limpio(body.address?.line1) || limpio(direccion?.line1);
    const city = limpio(body.address?.city) || limpio(direccion?.city);
    const zip = limpio(body.address?.zip) || limpio(direccion?.zip);
    if (!line1 || !city || !zip) {
      return NextResponse.json(
        { error: "Para llevarlo a domicilio hacen falta calle, ciudad y código postal." },
        { status: 400 }
      );
    }
    direccion = {
      line1,
      city,
      zip,
      line2: (limpio(body.address?.line2) || limpio(direccion?.line2)) || null,
      instructions: (limpio(body.address?.instructions) || limpio(direccion?.instructions)) || null,
      lat: direccion?.lat ?? null,
      lng: direccion?.lng ?? null,
    };
  }

  // Un pedido de retiro no pasa por "En camino": ese paso no existe en su
  // recorrido, y dejarlo ahí pinta al cliente una barra de progreso imposible
  // y al repartidor un reparto que nadie va a hacer.
  if (cambiaEntrega && entregaFinal === "pickup" && order.status === 3) {
    return NextResponse.json(
      { error: "Este pedido ya salió a reparto. Cámbialo de estado antes de pasarlo a retiro." },
      { status: 409 }
    );
  }

  const paraEnvio = { fulfillment: entregaFinal, wholesale: order.wholesale };
  if (envioSeEscribe(paraEnvio) && body.deliveryFeeCents !== undefined) {
    const malo = envioBlocker(body.deliveryFeeCents);
    if (malo) return NextResponse.json({ error: malo }, { status: 400 });
  }
  // Sin cambio de entrega el envío no se toca: editar productos no recalcula lo
  // que cuesta llevarlo, y recalcularlo movería dinero que nadie pidió mover.
  const entrega = cambiaEntrega
    ? {
        fulfillment: entregaFinal,
        deliveryFeeCents: envioCents(paraEnvio, Number(cfg.deliveryFeeCents) || 0, body.deliveryFeeCents),
      }
    : undefined;

  const catalogById = catalogFor(order, await getCatalogById());
  const next = recalcOrder(order, catalogById, rawItems, discount, Number(cfg.cardFeePct) || 0, entrega);

  // Un pedido sin nada dentro no es una edición, es una cancelación — y ésa
  // avisa al cliente de otra manera y devuelve el dinero entero.
  if (next.items.length === 0) {
    return NextResponse.json(
      { error: "Un pedido no puede quedarse sin productos. Si ya no va, cancélalo desde Gestionar." },
      { status: 400 }
    );
  }
  if (discount.value > 0 && !next.discountReason) {
    return NextResponse.json({ error: "Escribe el motivo del descuento." }, { status: 400 });
  }

  const cambios = lineChanges(order.items ?? [], next.items);
  const totalAntes = order.totalCents;
  const sinCambios =
    cambios.length === 0 &&
    !cambiaEntrega &&
    next.totalCents === totalAntes &&
    next.discountCents === (order.discountCents ?? 0);
  if (sinCambios) return NextResponse.json({ ok: true, unchanged: true });

  // ── 1. El stock, en una transacción y en los dos sentidos ───────────
  // Agregar saca, quitar devuelve. Una edición no es una cancelación: el
  // pedido sigue vivo, y el stock tiene que decir lo que de verdad hay que
  // hornear. Mismo contrato que /api/orders: un `products/{id}` con `stock`
  // numérico lleva la cuenta; sin doc o sin el campo, es ilimitado.
  const aplicados: { ref: FirebaseFirestore.DocumentReference; delta: number }[] = [];
  try {
    await adminDb().runTransaction(async (tx) => {
      const pendientes: { ref: FirebaseFirestore.DocumentReference; delta: number }[] = [];
      for (const [productId, delta] of Object.entries(next.stockDelta)) {
        const pRef = adminDb().doc(`products/${productId}`);
        const pSnap = await tx.get(pRef);
        if (!pSnap.exists) continue;
        const s = pSnap.data()?.stock;
        if (typeof s !== "number") continue;
        if (delta > 0 && s < delta) {
          const nombre = catalogById[productId]?.nameEs ?? productId;
          throw new Error(`STOCK:${nombre}:${s}`);
        }
        pendientes.push({ ref: pRef, delta });
      }
      for (const c of pendientes) {
        tx.update(c.ref, { stock: FieldValue.increment(-c.delta) });
        aplicados.push(c);
      }
    });
  } catch (e) {
    const m = (e as Error).message?.match(/^STOCK:(.*):(\d+)$/);
    if (m) {
      const quedan = Number(m[2]);
      return NextResponse.json(
        {
          error:
            quedan > 0
              ? `Solo quedan ${fmtQty(quedan)} de "${m[1]}" para agregar. Ajusta la cantidad.`
              : `"${m[1]}" está agotado — no puedes agregar más.`,
        },
        { status: 409 }
      );
    }
    throw e;
  }
  /** Deshacer el ajuste de stock si el dinero o la escritura se caen después. */
  const revertirStock = () => {
    for (const c of aplicados) void c.ref.update({ stock: FieldValue.increment(c.delta) }).catch(() => {});
  };

  // ── 2. El dinero ────────────────────────────────────────────────────
  const outcome = paymentOutcome(order, next.totalCents);
  let intentAnulado = false;
  const esOnline =
    order.paymentMethod === "card" || order.paymentMethod === "apple" || order.paymentMethod === "google";

  if (outcome.kind === "refund" && esOnline && order.stripePaymentIntentId) {
    try {
      await stripe.refunds.create({ payment_intent: order.stripePaymentIntentId, amount: outcome.cents });
    } catch (err) {
      console.error("[order.edit] Stripe refund failed", err);
      revertirStock();
      return NextResponse.json(
        { error: "No se pudo devolver la diferencia en Stripe. El pedido NO se cambió; prueba de nuevo." },
        { status: 502 }
      );
    }
  }

  /**
   * El cobro pendiente de un pedido que todavía no se ha pagado.
   *
   * Si el pedido tiene un PaymentIntent SIN pagar y el total cambia, ese cobro
   * viejo se queda vivo por el importe antiguo. Ése era el agujero: dejar sin
   * pagar un pedido de $30, pedir veinte docenas más por teléfono, y confirmar
   * después el secreto guardado — el pedido de $630 quedaba cobrado con $30.
   *
   * Se intenta ACTUALIZAR el importe (el cliente sigue con su enlace de pago) y,
   * si Stripe no deja —porque ya está en proceso—, se CANCELA y el pedido se
   * queda sin cobro pendiente, que es lo honesto: mejor pedirle que pague de
   * nuevo que cobrarle de menos.
   */
  if (
    order.paymentStatus !== "paid" &&
    order.stripePaymentIntentId &&
    next.totalCents !== order.totalCents
  ) {
    try {
      await stripe.paymentIntents.update(order.stripePaymentIntentId, { amount: next.totalCents });
    } catch (err) {
      console.warn("[order.edit] no se pudo actualizar el cobro pendiente:", (err as Error).message);
      try {
        await stripe.paymentIntents.cancel(order.stripePaymentIntentId);
        intentAnulado = true;
      } catch (err2) {
        console.error("[order.edit] tampoco se pudo anular el cobro pendiente", err2);
        revertirStock();
        return NextResponse.json(
          {
            error:
              "El pedido tiene un cobro con tarjeta pendiente por el importe anterior y Stripe no dejó cambiarlo. El pedido NO se cambió: anúlalo en Stripe y vuelve a intentarlo.",
          },
          { status: 502 }
        );
      }
    }
  }

  // ── 3. El pedido ────────────────────────────────────────────────────
  // `chargedCents` se anota una sola vez, aquí: a partir de esta edición la
  // factura y lo cobrado dejan de ser la misma cifra, y todo lo que cuente
  // dinero (reembolsos, cancelación) necesita saber cuál era cuál.
  const charged = chargedCentsOf(order);
  const patch: Record<string, unknown> = {
    items: next.items,
    totalCents: next.totalCents,
    dozens: next.dozens,
    cardFeeCents: next.cardFeeCents,
    discountCents: next.discountCents,
    discountReason: next.discountReason || null,
    balanceDueCents: outcome.kind === "due" ? outcome.cents : 0,
    // Si hubo que anular el cobro pendiente, el pedido se queda sin él: el
    // campo tiene que decirlo o la pantalla de pago intentaría uno muerto.
    ...(intentAnulado ? { stripePaymentIntentId: null } : {}),
    editedAt: Date.now(),
  };
  if (cambiaEntrega) {
    patch.fulfillment = next.fulfillment;
    patch.deliveryFeeCents = next.deliveryFeeCents;
    // Al pasar a retiro la dirección se BORRA, no se guarda por si acaso: un
    // pedido de retiro con dirección puesta acaba en la hoja de reparto.
    patch.address = next.fulfillment === "delivery" ? direccion : null;
  }
  if (order.paymentStatus === "paid") patch.chargedCents = charged;
  if (outcome.kind === "refund") {
    const acumulado = Math.max(0, Math.floor(Number(order.refundedCents) || 0)) + outcome.cents;
    patch.refundedCents = acumulado;
    if (acumulado >= charged) patch.paymentStatus = "refunded";
  }

  try {
    await ref.update(patch);
    // El calendario, con el pedido ya como quedó. Editar puede mover la fecha,
    // cambiar la dirección o pasarlo a retiro — y en ese último caso el evento
    // hay que BORRARLO, que es lo que hace sincronizar con el pedido nuevo.
    sincronizarEntregaEnSegundoPlano({ ...order, ...patch } as never);
  } catch (err) {
    console.error("[order.edit] no se pudo guardar el pedido", err);
    revertirStock();
    return NextResponse.json({ error: "No se pudo guardar el pedido. Prueba de nuevo." }, { status: 500 });
  }

  // ── 4. Contarlo ─────────────────────────────────────────────────────
  if (order.customerEmail) {
    const mail = orderEditedEmail(
      order.orderNum,
      next.items,
      next.totalCents,
      {
        refundCents: outcome.kind === "refund" ? outcome.cents : 0,
        refundOnline: esOnline && Boolean(order.stripePaymentIntentId),
        dueCents: outcome.kind === "due" ? outcome.cents : 0,
      },
      order.locale
    );
    await sendEmail({ orderId: order.id, to: order.customerEmail, ...mail });
  }

  const resumenEntrega = cambiaEntrega
    ? entregaFinal === "delivery"
      ? `, pasando a domicilio (envío ${fmtCents(next.deliveryFeeCents)})`
      : ", pasando a retiro (sin envío)"
    : "";

  const resumenDinero =
    outcome.kind === "refund"
      ? `, devolviendo ${fmtCents(outcome.cents)}`
      : outcome.kind === "due"
        ? `, quedando ${fmtCents(outcome.cents)} por cobrar`
        : "";

  // Siempre marcada: cambiar un pedido cambia su total, y eso es dinero.
  await auditLog({
    action: "order.edit",
    actor: actorFrom(decoded),
    summary:
      `Editó el pedido ${order.orderNum}: ${fmtCents(totalAntes)} → ${fmtCents(next.totalCents)}${resumenDinero}${resumenEntrega}` +
      (next.discountReason ? ` (descuento: ${next.discountReason})` : ""),
    meta: {
      orderId,
      orderNum: order.orderNum,
      totalAntes,
      totalDespues: next.totalCents,
      fulfillment: next.fulfillment,
      deliveryFeeCents: next.deliveryFeeCents,
      discountCents: next.discountCents,
      discountReason: next.discountReason || null,
      outcome: outcome.kind,
      outcomeCents: outcome.kind === "none" ? 0 : outcome.cents,
      cambios: cambios.map((c) => `${c.name}: ${fmtQty(c.before)} → ${fmtQty(c.after)}`),
    },
    flagged: true,
  });

  return NextResponse.json({
    ok: true,
    totalCents: next.totalCents,
    outcome: outcome.kind,
    outcomeCents: outcome.kind === "none" ? 0 : outcome.cents,
  });
}

