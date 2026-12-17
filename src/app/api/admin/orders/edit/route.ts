import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { adminDeliveryAreaIssue, deliveryAreaIssue, deliveryAreaResponse, deliveryAreaStatus } from "@/lib/deliveryArea";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { cancelPendingOrderIntent } from "@/lib/cancelPendingOrderIntent";
import { sameRefundPayment } from "@/lib/orderRefundPayment";
import { auditLog, actorFrom } from "@/lib/audit";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { sendEmail, orderEditedEmail } from "@/lib/email";
import { fmtCents, fmtQty } from "@/lib/format";
import {
  catalogFor,
  chargedCentsOf,
  lineChanges,
  missingDiscountReason,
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
 * Esta ruta no emite devoluciones. Si bajar el total requiere devolver dinero,
 * primero se usa Reembolsar y después se guarda la edición. Pedido y stock se
 * escriben juntos, revalidando que ninguna devolución o cancelación ganó antes.
 */

interface Body {
  orderId?: string;
  items?: EditLine[];
  expectedItemsCents?: number;
  discount?: Partial<EditDiscount>;
  /** Pasar de retiro a domicilio o al revés. Ausente = se deja como está. */
  fulfillment?: "pickup" | "delivery";
  address?: Partial<DeliveryAddress> | null;
  /** El envío escrito a mano, sólo en un mayorista a domicilio. */
  deliveryFeeCents?: unknown;
  deliveryAreaException?: boolean;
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

  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  if (body.deliveryAreaException !== undefined && typeof body.deliveryAreaException !== "boolean") {
    return NextResponse.json({ error: "La autorización de zona debe ser explícita." }, { status: 400 });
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

  if (order.refundOperation && order.refundOperation.status !== "completed") {
    return NextResponse.json({ error: "Hay una devolución pendiente de terminar. Completa esa operación antes de editar el pedido." }, { status: 409 });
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
  // Unchanged legacy addresses remain editable without fresh geographic approval.
  let deliveryAreaException: boolean | undefined = cambiaEntrega && entregaFinal === "pickup" ? false : undefined;
  if (entregaFinal === "delivery") {
    // An explicit address replaces the editable fields, including cleared
    // optional text. When omitted, preserve the current address unchanged.
    const source = { ...direccion, ...body.address };
    const line1 = limpio(source?.line1), city = limpio(source?.city), zip = limpio(source?.zip);
    if (!line1 || !city || !zip) {
      return NextResponse.json(
        { error: "Para llevarlo a domicilio hacen falta calle, ciudad y código postal." },
        { status: 400 }
      );
    }
    const moved = line1 !== limpio(direccion?.line1) || city !== limpio(direccion?.city) || zip !== limpio(direccion?.zip);
    if (moved || cambiaEntrega) {
      const resolved = await comprobarDireccion(textoDeDireccion({ line1, city, zip }));
      const areaIssue = adminDeliveryAreaIssue(resolved, body.deliveryAreaException === true, cfg);
      if (areaIssue) return NextResponse.json(deliveryAreaResponse(areaIssue, "es", cfg), { status: deliveryAreaStatus(areaIssue) });
      deliveryAreaException = body.deliveryAreaException === true && deliveryAreaIssue(resolved, cfg) !== null;
    }
    direccion = {
      line1, city, zip,
      line2: limpio(source?.line2) || null,
      instructions: limpio(source?.instructions) || null,
      // Coordinates for the old street must never route a driver to it.
      lat: moved ? null : direccion?.lat ?? null,
      lng: moved ? null : direccion?.lng ?? null,
    };
  }
  const cambiaDireccion = entregaFinal === "delivery" && body.address != null &&
    (["line1", "line2", "city", "zip", "instructions"] as const)
      .some(key => limpio(direccion?.[key]) !== limpio(order.address?.[key]));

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

  const catalog = await getCatalogById({ requireLive: !!order.wholesale }).catch(() => null);
  if (!catalog) return NextResponse.json({ error: "No se pudo confirmar la tarifa mayorista. Vuelve a intentar." }, { status: 503 });
  const catalogById = catalogFor(order, catalog);
  const next = recalcOrder(order, catalogById, rawItems, discount, Number(cfg.cardFeePct) || 0, entrega);
  if (order.wholesale && body.expectedItemsCents !== undefined && next.itemsCents !== body.expectedItemsCents) {
    return NextResponse.json({ error: "Cambió la tarifa mayorista. Revisa los productos y el total antes de guardar." }, { status: 409 });
  }

  // Un pedido sin nada dentro no es una edición, es una cancelación — y ésa
  // avisa al cliente de otra manera y devuelve el dinero entero.
  if (!next.items.some(i => !i.promotionGift)) {
    return NextResponse.json(
      { error: "Un pedido no puede quedarse sin productos. Si ya no va, cancélalo desde Gestionar." },
      { status: 400 }
    );
  }
  if (missingDiscountReason(order, next)) {
    return NextResponse.json({ error: "Escribe el motivo del descuento." }, { status: 400 });
  }

  const cambios = lineChanges(order.items ?? [], next.items);
  const totalAntes = order.totalCents;
  const sinCambios =
    cambios.length === 0 &&
    !cambiaEntrega &&
    !cambiaDireccion &&
    next.totalCents === totalAntes &&
    next.discountCents === (order.discountCents ?? 0) &&
    next.discountReason === (order.discountReason ?? "").trim();
  if (sinCambios) return NextResponse.json({ ok: true, unchanged: true });

  const outcome = paymentOutcome(order, next.totalCents);
  if (outcome.kind === "refund") {
    return NextResponse.json({ error: `Primero devuelve ${fmtCents(outcome.cents)} desde Reembolsar en el pedido. Después podrás guardar este cambio.` }, { status: 409 });
  }
  let intentAnulado = false;

  // Stop the old exposed secret before editing a pending order. Updating its
  // amount first would leave a chargeable wrong amount if the stock/order
  // transaction then failed. A retry can safely recognize the canceled intent.
  if ((order.paymentStatus === "pending" || order.paymentStatus === "failed") && order.stripePaymentIntentId) {
    if (!await cancelPendingOrderIntent(order.id, order.stripePaymentIntentId)) {
      return NextResponse.json({ error: "Hay un pago de Stripe pendiente de comprobar. Actualiza su estado antes de editar; el pedido y el stock no se cambiaron." }, { status: 409 });
    }
    intentAnulado = true;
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
    ...(deliveryAreaException === undefined ? {} : { deliveryAreaException }),
    editedAt: Date.now(),
  };
  if (cambiaEntrega) {
    patch.fulfillment = next.fulfillment;
    patch.deliveryFeeCents = next.deliveryFeeCents;
    // Al pasar a retiro la dirección se BORRA, no se guarda por si acaso: un
    // pedido de retiro con dirección puesta acaba en la hoja de reparto.
    patch.address = next.fulfillment === "delivery" ? direccion : null;
  } else if (cambiaDireccion) patch.address = direccion;
  if (order.paymentStatus === "paid") patch.chargedCents = charged;

  try {
    await adminDb().runTransaction(async tx => {
      const currentSnap = await tx.get(ref);
      if (!currentSnap.exists) throw new Error("ORDER_CHANGED");
      const current = { ...currentSnap.data(), id: currentSnap.id } as Order;
      const fields = ["items", "totalCents", "fulfillment", "address", "deliveryAreaException", "discountCents", "discountReason", "cardFeeCents", "deliveryFeeCents", "dozens", "editedAt"] as const;
      if (current.cancelledAt || (current.refundOperation && current.refundOperation.status !== "completed") ||
        !sameRefundPayment(order, current) || (current.refundedCents ?? 0) !== (order.refundedCents ?? 0) ||
        fields.some(key => JSON.stringify(current[key]) !== JSON.stringify(order[key]))) throw new Error("ORDER_CHANGED");
      const adjustments: { ref: FirebaseFirestore.DocumentReference; delta: number }[] = [];
      for (const [productId, delta] of Object.entries(next.stockDelta)) {
        const productRef = adminDb().doc(`products/${productId}`);
        const product = await tx.get(productRef);
        if (!product.exists) continue;
        const available = product.data()?.stock;
        if (typeof available !== "number") continue;
        if (delta > 0 && available < delta) throw new Error(`STOCK:${catalogById[productId]?.nameEs ?? productId}:${available}`);
        adjustments.push({ ref: productRef, delta });
      }
      for (const adjustment of adjustments) tx.update(adjustment.ref, { stock: FieldValue.increment(-adjustment.delta) });
      tx.update(ref, patch);
    });
    sincronizarEntregaEnSegundoPlano({ ...order, ...patch } as never);
  } catch (error) {
    const message = (error as Error).message;
    if (message === "ORDER_CHANGED") return NextResponse.json({ error: "El pedido o su pago cambió. Actualízalo antes de guardar la edición." }, { status: 409 });
    const stock = message?.match(/^STOCK:(.*):([\d.]+)$/);
    if (stock) {
      const available = Number(stock[2]);
      return NextResponse.json({ error: available > 0
        ? `Solo quedan ${fmtQty(available)} de "${stock[1]}" para agregar. Ajusta la cantidad.`
        : `"${stock[1]}" está agotado — no puedes agregar más.` }, { status: 409 });
    }
    console.error("[order.edit] no se pudo guardar el pedido", error);
    return NextResponse.json({ error: "No se pudo guardar el pedido. El stock y la edición no se cambiaron. Prueba de nuevo." }, { status: 500 });
  }

  // ── 4. Contarlo ─────────────────────────────────────────────────────
  if (order.customerEmail) {
    const mail = orderEditedEmail(
      order.orderNum,
      next.items,
      next.totalCents,
      {
        refundCents: 0,
        refundOnline: false,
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
    : cambiaDireccion ? ", actualizando la dirección de entrega" : "";

  const resumenDinero = outcome.kind === "due" ? `, quedando ${fmtCents(outcome.cents)} por cobrar` : "";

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
      deliveryAreaException: deliveryAreaException ?? order.deliveryAreaException ?? false,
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


