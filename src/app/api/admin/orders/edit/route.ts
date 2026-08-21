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
import type { Order } from "@/lib/types";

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
  const catalogById = catalogFor(order, await getCatalogById());
  const next = recalcOrder(order, catalogById, rawItems, discount, Number(cfg.cardFeePct) || 0);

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
    editedAt: Date.now(),
  };
  if (order.paymentStatus === "paid") patch.chargedCents = charged;
  if (outcome.kind === "refund") {
    const acumulado = Math.max(0, Math.floor(Number(order.refundedCents) || 0)) + outcome.cents;
    patch.refundedCents = acumulado;
    if (acumulado >= charged) patch.paymentStatus = "refunded";
  }

  try {
    await ref.update(patch);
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
        dueCents: outcome.kind === "due" ? outcome.cents : 0,
      },
      order.locale
    );
    void sendEmail({ to: order.customerEmail, ...mail });
  }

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
      `Editó el pedido ${order.orderNum}: ${fmtCents(totalAntes)} → ${fmtCents(next.totalCents)}${resumenDinero}` +
      (next.discountReason ? ` (descuento: ${next.discountReason})` : ""),
    meta: {
      orderId,
      orderNum: order.orderNum,
      totalAntes,
      totalDespues: next.totalCents,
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
