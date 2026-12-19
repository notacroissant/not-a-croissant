import { NextResponse } from "next/server";
import { invoiceDeadline, showDate, stripeDueDate } from "@/lib/paymentTerms";
import type Stripe from "stripe";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import {
  invoiceBlocker,
  invoiceDaysFrom,
  invoiceLines,
  invoiceMemo,
  invoiceFooter,
  invoiceTotalCents,
} from "@/lib/invoice";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Facturar un pedido por Stripe, desde el panel.
 *
 * Aquí NO se construye una facturación: se le pide una a Stripe. El correo, la
 * página de pago, el PDF, los recordatorios y los métodos de pago que ve el
 * cliente son los de la cuenta de Stripe del obrador, con sus ajustes y su
 * marca. Esta ruta sólo dice a quién, por qué conceptos y que la mande.
 *
 * Lo que sí es responsabilidad nuestra, y por eso está cuidado:
 *
 *  - **Reutilizar el cliente que ya existe en Stripe.** Un cliente nuevo por
 *    pedido partiría en pedazos el historial del negocio en Stripe, que es
 *    justo donde el obrador lo consulta.
 *  - **No facturar dos veces lo mismo.** Un segundo toque del botón devuelve la
 *    factura que ya se mandó, no una nueva.
 *  - **No facturar un importe distinto del acordado.** Las líneas tienen que
 *    sumar el total del pedido, y si no suman, no se manda nada.
 */

export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  let expectedDueDate: unknown;
  try {
    ({ orderId, expectedDueDate } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  orderId = String(orderId ?? "").trim();
  if (!orderId || orderId.includes("/")) return NextResponse.json({ error: "orderId inválido" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };
  if ((order.paymentDueDate ?? null) !== (expectedDueDate ?? null)) {
    return NextResponse.json({ error: "Cambió el vencimiento. Revisa el pedido antes de facturar." }, { status: 409 });
  }

  // Un segundo toque no manda una segunda factura: devuelve la que ya está.
  if (order.stripeInvoiceStatus === "open" && order.stripeInvoiceUrl) {
    return NextResponse.json({ ok: true, already: true, url: order.stripeInvoiceUrl });
  }
  const blocker = invoiceBlocker(order);
  if (blocker) return NextResponse.json({ error: blocker }, { status: 409 });
  if (order.stripePaymentIntentId) return NextResponse.json({ error: "Hay un intento de pago con tarjeta. Compruébalo antes de crear una factura." }, { status: 409 });

  const lines = invoiceLines(order);
  // El cliente recibe un importe que él no acordó sólo si nos equivocamos aquí.
  // Antes de mandar nada, que las líneas sumen el total del pedido.
  if (invoiceTotalCents(lines) !== order.totalCents) {
    console.error("[invoice] las líneas no suman el total", orderId, invoiceTotalCents(lines), order.totalCents);
    return NextResponse.json(
      { error: "Las líneas de la factura no suman el total del pedido. No se mandó nada." },
      { status: 500 }
    );
  }

  const email = (order.customerEmail ?? "").trim().toLowerCase();
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
  const daysUntilDue = invoiceDaysFrom(cfg.invoiceDaysUntilDue);
  const deadline = order.paymentDueDate ? invoiceDeadline(order.paymentDueDate) : null;
  if (order.paymentDueDate && (!deadline || deadline * 1000 <= Date.now())) {
    return NextResponse.json({ error: "El vencimiento ya pasó o no es válido. Revisa la fecha acordada antes de emitir la factura." }, { status: 409 });
  }
  const deadlineLabel = order.paymentDueDate ? "vence el " + showDate(order.paymentDueDate)
    : "vence en " + daysUntilDue + (daysUntilDue === 1 ? " día" : " días");

  let preparedDraftId: string | null = null;
  let claimed = false;
  try {
    const customerId = await findOrCreateCustomer(order, email);

    // `pending_invoice_items_behavior: "exclude"` no es un detalle: sin él,
    // Stripe barre a esta factura cualquier ítem suelto que ese cliente tenga
    // pendiente, y el café acabaría pagando algo que no pidió en este pedido.
    const invoice = await stripe.invoices.create({
      customer: customerId,
      collection_method: "send_invoice",
      ...(deadline ? { due_date: deadline } : { days_until_due: daysUntilDue }),
      // An unclaimed draft must never finalize or email itself while the order
      // can still be cancelled. Automation starts only after the atomic claim.
      auto_advance: false,
      pending_invoice_items_behavior: "exclude",
      description: invoiceMemo(order),
      // El pie lo lee el cliente al final de la factura y en el PDF: es
      // donde va CUÁNDO se le entrega. Ver invoiceFooter.
      footer: invoiceFooter(order),
      metadata: { orderId: order.id, orderNum: order.orderNum },
      // Los métodos de pago NO se fijan aquí a propósito: los pone la cuenta de
      // Stripe del obrador. Lo que tenga configurado en su panel es lo que verá
      // el cliente, y cambiarlo no debería exigir tocar este código.
    });
    preparedDraftId = invoice.id as string;

    for (const l of lines) {
      await stripe.invoiceItems.create({
        customer: customerId,
        invoice: invoice.id,
        amount: l.amountCents,
        currency: "usd",
        description: l.description,
      });
    }

    // Claim the draft before making it payable. Once attached, cancellation and
    // other payment attempts reject the order until the invoice is reconciled.
    claimed = await adminDb().runTransaction(async tx => {
      const currentSnap = await tx.get(ref);
      if (!currentSnap.exists) return false;
      const current = { ...currentSnap.data(), id: orderId } as Order;
      if (invoiceBlocker(current) || current.stripePaymentIntentId ||
        current.stripeInvoiceId !== order.stripeInvoiceId || current.totalCents !== order.totalCents ||
        current.customerEmail !== order.customerEmail || current.paymentDueDate !== order.paymentDueDate ||
        JSON.stringify(invoiceLines(current)) !== JSON.stringify(lines) ||
        invoiceFooter(current) !== invoiceFooter(order)) return false;
      tx.update(ref, { stripeCustomerId: customerId, stripeInvoiceId: invoice.id, stripeInvoiceStatus: "draft", stripeInvoicePaymentSource: null, stripeInvoicePaymentIntentId: null, stripeInvoiceSyncReview: null, stripeInvoiceDueDate: null, invoicePaidCents: null });
      return true;
    });
    if (!claimed) {
      await stripe.invoices.del(invoice.id as string);
      preparedDraftId = null;
      return NextResponse.json({ error: "El pedido cambió o ya tiene otra factura. No se envió esta factura; actualiza el pedido." }, { status: 409 });
    }
    const finalized = await stripe.invoices.finalizeInvoice(invoice.id as string, { auto_advance: true });
    const sent = await stripe.invoices.sendInvoice(finalized.id as string);

    const patch = {
      stripeCustomerId: customerId,
      stripeInvoiceId: sent.id ?? null,
      stripeInvoiceUrl: sent.hosted_invoice_url ?? null,
      stripeInvoiceStatus: sent.status ?? "open",
      stripeInvoiceSentAt: Date.now(),
      stripeInvoiceDueDate: stripeDueDate(sent.due_date) ?? order.paymentDueDate ?? null,
    };
    await adminDb().runTransaction(async tx => {
      const current = await tx.get(ref);
      if (!current.exists || current.data()?.stripeInvoiceId !== sent.id) return;
      const status = current.data()?.stripeInvoiceStatus;
      tx.update(ref, { ...patch, stripeInvoiceStatus: status === "paid" || status === "void" ? status : patch.stripeInvoiceStatus });
    });

    await auditLog({
      action: "order.invoice",
      actor: actorFrom(decoded),
      summary: `Mandó por Stripe la factura del pedido ${order.orderNum} a ${email} por ${fmtCents(order.totalCents)} (${deadlineLabel})`,
      meta: {
        orderId,
        orderNum: order.orderNum,
        email,
        totalCents: order.totalCents,
        daysUntilDue: deadline ? null : daysUntilDue, dueDate: patch.stripeInvoiceDueDate,
        stripeCustomerId: customerId,
        stripeInvoiceId: sent.id,
        invoiceNumber: sent.number,
        wholesale: order.wholesale === true,
      },
      // Es una petición de dinero a un cliente, con su nombre y su importe.
      flagged: true,
    });

    return NextResponse.json({
      ok: true,
      url: sent.hosted_invoice_url ?? null,
      number: sent.number ?? null,
      daysUntilDue: deadline ? null : daysUntilDue, dueDate: patch.stripeInvoiceDueDate,
    });
  } catch (e) {
    if (preparedDraftId && !claimed) {
      try { await stripe.invoices.del(preparedDraftId); }
      catch (cleanupError) { console.error("[invoice] No se pudo eliminar el borrador sin enviar", cleanupError); }
    }
    const err = e as Stripe.errors.StripeError;
    console.error("[invoice] Stripe falló", err);
    return NextResponse.json(
      { error: `Stripe no pudo mandar la factura: ${err.message ?? "error desconocido"}` },
      { status: 502 }
    );
  }
}

/**
 * EL MISMO cliente de Stripe, no uno nuevo.
 *
 * Primero el que ya quedó anotado en el pedido; si no, se busca por email en la
 * cuenta —que es como el obrador los tiene guardados de facturarlos a mano—; y
 * sólo si de verdad no existe ninguno, se crea.
 *
 * Cuando hay varios con el mismo email se toma el más reciente, que es el que
 * Stripe devuelve primero: elegir un duplicado viejo mandaría la factura a
 * una ficha que el obrador ya no mira.
 */
async function findOrCreateCustomer(order: Order, email: string): Promise<string> {
  if (order.stripeCustomerId) {
    try {
      const c = await stripe.customers.retrieve(order.stripeCustomerId);
      if (!c.deleted) return c.id;
    } catch {
      // Borrado en Stripe o de otra cuenta: se busca de nuevo, no se falla.
    }
  }

  const found = await stripe.customers.list({ email, limit: 1 });
  if (found.data.length > 0) return found.data[0].id;

  const created = await stripe.customers.create({
    email,
    name: order.customerName || undefined,
    phone: order.customerPhone || undefined,
    metadata: { creadoDesde: "Not a Croissant", primerPedido: order.orderNum },
  });
  return created.id;
}
