import { whatsappDraftAttempt, prepareWhatsappCommit, DraftCommitError } from "@/lib/whatsappDraftCommit";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import { deliverySchedule, isDeliveryDate, isTimeSlot, type TimeSlot } from '@/lib/serviceSchedule';
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { lineTotalCents, MAX_QTY, snapQtyAdmin, wholesaleById } from "@/lib/catalog";
import { normalizeCode, validCouponCode, couponFromData } from "@/lib/coupon";
import { quoteManualCoupon } from "@/lib/manualOrderCoupon";
import { fmtCents } from "@/lib/format";
import { nextOrderNum } from "@/lib/orderNum";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";
import { envioCents, envioBlocker, envioSeEscribe } from "@/lib/envio";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { adminDeliveryAreaIssue, deliveryAreaIssue, deliveryAreaResponse, deliveryAreaStatus } from "@/lib/deliveryArea";
import { prepareFirstPayment } from "@/lib/referralServer";
import { prepaidAttempt, prepaidReplay, createPrepaidPlan, PrepaidPlanError } from "@/lib/prepaidPlanServer";
import { agreement, nyDay } from "@/lib/paymentTerms";
import type { Coupon, DeliveryAddress, OrderItem, PaymentMethod } from "@/lib/types";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MANUAL_METHODS: PaymentMethod[] = ["cash", "zelle", "card", "other"];
const MAX_ITEMS = 40;

function cleanStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

interface Body {
  aiDraftId?: string; aiReviewed?: boolean;
  prepaid?: { deliveries: number; requestId: string; amountCents: number; paidAt: number };
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  items?: { productId: string; qty: number }[];
  fulfillment?: "pickup" | "delivery";
  date?: string;
  timeSlot?: TimeSlot | null;
  address?: Partial<DeliveryAddress> | null;
  paid?: boolean;
  paymentMethod?: string;
  wholesale?: boolean;
  paymentAgreement?: unknown;
  expectedItemsCents?: number;
  /** Sólo se mira en un pedido mayorista a domicilio. Ver más abajo. */
  deliveryFeeCents?: unknown;
  /** Explicit staff authorization to deliver outside the public boroughs, within NY State. */
  deliveryAreaException?: boolean;
  notes?: string;
  couponCode?: string | null;
}

/** Admin creates a manual order (came via IG / word of mouth). Flows through the normal pipeline. */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  // Only this authenticated staff creation flow may waive the public 24-hour
  // lead time. Never accept a customer-supplied override in /api/orders.

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  let attempt;
  let aiAttempt;
  try {
    if (!body || typeof body !== "object") return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
    aiAttempt = await whatsappDraftAttempt(body as Record<string, unknown>, decoded.uid);
    if (aiAttempt) {
      const existing = (await aiAttempt.sourceRef.get()).data();
      if (existing) return NextResponse.json({ ok: true, orderId: existing.orderId, orderNum: existing.orderNum });
    }
    attempt = prepaidAttempt(body as Record<string, unknown>, decoded.uid);
    if (attempt) {
      const replay = await prepaidReplay(attempt);
      if (replay) return NextResponse.json(replay);
    }
  } catch (error) {
    if (error instanceof PrepaidPlanError || error instanceof DraftCommitError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }

  if (body.timeSlot != null && !isTimeSlot(body.timeSlot)) return NextResponse.json({ error: 'Franja inválida' }, { status: 400 });
  if (body.deliveryAreaException !== undefined && typeof body.deliveryAreaException !== "boolean") {
    return NextResponse.json({ error: "La autorización de zona debe ser explícita." }, { status: 400 });
  }
  const timeSlot = body.timeSlot ?? (body.fulfillment === "delivery" ? "morning" : null);
  const customerName = cleanStr(body.customerName);
  if (!customerName) return NextResponse.json({ error: "Falta el nombre del cliente" }, { status: 400 });

  const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
  const fulfillment = body.fulfillment === "delivery" ? "delivery" : "pickup";
  const date = DATE_RE.test(cleanStr(body.date)) ? cleanStr(body.date) : new Date().toISOString().slice(0, 10);
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;

  // Delivery needs a full address.
  let address: DeliveryAddress | null = null;
  let deliveryAreaException = false;
  if (fulfillment === "delivery") {
    const line1 = cleanStr(body.address?.line1);
    const city = cleanStr(body.address?.city);
    const zip = cleanStr(body.address?.zip);
    if (!line1 || !city || !zip) {
      return NextResponse.json({ error: "Para delivery necesitamos calle, ciudad y código postal" }, { status: 400 });
    }
    address = {
      line1,
      line2: cleanStr(body.address?.line2) || null,
      city,
      zip,
      instructions: cleanStr(body.address?.instructions) || null,
      lat: null,
      lng: null,
    };

    /**
     * Staff may accept an imprecise street address, but the state must still be
     * verified as New York before creating any new delivery order.
     *
     * Un pedido manual lo carga ella, muchas veces con el cliente al teléfono y
     * con datos que Google no tiene: un edificio sin número, un local conocido
     * por su nombre, una entrada por el patio. Rechazárselo sería decirle que se
     * equivoca cuando lo normal es que sepa más que el mapa. En la tienda sí se
     * rechaza, porque ahí escribe un desconocido y nadie va a revisarlo después.
     *
     * Lo que sí se hace siempre: si Google la reconoce, se guarda su versión y
     * SUS COORDENADAS. Hasta ahora un pedido manual se guardaba con lat y lng en
     * null —los de Instagram, que son muchos— y el repartidor se quedaba sin
     * punto en el mapa para todos ellos.
     */
    const google = await comprobarDireccion(textoDeDireccion({ line1, city, zip }));
    const areaIssue = adminDeliveryAreaIssue(google, body.deliveryAreaException === true, cfg);
    if (areaIssue) return NextResponse.json(deliveryAreaResponse(areaIssue, "es", cfg), { status: deliveryAreaStatus(areaIssue) });
    deliveryAreaException = body.deliveryAreaException === true && deliveryAreaIssue(google, cfg) !== null;
    if (google?.precision === "exacta") {
      address = {
        ...address,
        line1: google.line1 || address.line1,
        city: google.city || address.city,
        zip: google.zip || address.zip,
        lat: google.lat,
        lng: google.lng,
      };
    }
  }

  // Recompute the cart from the trusted catalog (never trust the client).
  // A precio mayorista es el MISMO catálogo con la otra lista de precios
  // aplicada, no un cálculo aparte: así el total de un pedido mayorista pasa
  // exactamente por el mismo código que el de cualquier otro.
  const wholesale = body.wholesale === true;
  const catalog = await getCatalogById({ requireLive: wholesale }).catch(() => null);
  if (!catalog) return NextResponse.json({ error: "No se pudo confirmar la tarifa mayorista. Vuelve a intentar." }, { status: 503 });
  const catalogById = wholesale ? wholesaleById(catalog) : catalog;
  const orderItems: OrderItem[] = [];
  let totalCents = 0;
  let dozens = 0;
  for (const it of items) {
    const product = catalogById[it.productId];
    // Skip unknown products BEFORE snapQtyAdmin, which reads p.unit and would throw.
    if (!product) continue;
    // The obrador CAN load a lone half dozen (halfDozenRuleOk is customer-only),
    // and also any amount under the product's minimum: snapQty applied that
    // minimum here too, so a manual order of 1 was SAVED as 5 without saying so.
    const qty = Math.min(snapQtyAdmin(product, Number(it.qty)), MAX_QTY);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const lineTotal = lineTotalCents(product, qty);
    totalCents += lineTotal;
    dozens += qty * product.dozenFactor;
    orderItems.push({
      productId: product.id,
      name: product.nameEs,
      emoji: product.emoji,
      unit: product.unit,
      qty,
      unitPriceCents: product.priceCents,
      lineTotalCents: lineTotal,
    });
  }
  if (wholesale && body.expectedItemsCents !== undefined && totalCents !== body.expectedItemsCents) {
    return NextResponse.json({ error: "Cambió la tarifa mayorista. Revisa los productos y el total antes de crear el pedido." }, { status: 409 });
  }
  if (orderItems.length === 0 || totalCents <= 0) {
    return NextResponse.json({ error: "Agrega al menos un producto" }, { status: 400 });
  }

  // El envío. Por defecto el de la casa; a un mayorista, el que se escriba.
  //
  // El de la casa es una tarifa plana pensada para el cliente de mostrador, que
  // está en el barrio. Un mayorista puede estar a diez cuadras o en otro
  // condado, y cobrarle a los dos lo mismo es cobrarle mal a uno de los dos.
  // Así que en un pedido mayorista a domicilio manda lo que ponga el obrador,
  // que es quien sabe adónde va.
  //
  // La condición es `wholesale && delivery` y no sólo `delivery` a propósito:
  // un pedido normal sigue pagando la tarifa de la casa, y no se abre la puerta
  // a que un pedido cualquiera lleve el envío que sea.
  const rawFee = Number(cfg.deliveryFeeCents);
  const configuredFee = Number.isFinite(rawFee) && rawFee >= 0 ? Math.floor(rawFee) : DEFAULT_DELIVERY_FEE_CENTS;

  const paraEnvio = { fulfillment: fulfillment as "pickup" | "delivery", wholesale };
  if (envioSeEscribe(paraEnvio) && body.deliveryFeeCents !== undefined) {
    const malo = envioBlocker(body.deliveryFeeCents);
    if (malo) return NextResponse.json({ error: malo }, { status: 400 });
  }
  const deliveryFeeCents = envioCents(paraEnvio, configuredFee, body.deliveryFeeCents);
  totalCents += deliveryFeeCents;

  // An admin may use a public, unlimited coupon on a single manual order.
  // The total is computed from trusted catalog prices, never from an input discount.
  const couponCode = normalizeCode(body.couponCode);
  let discountCents = 0;
  let promotionSnapshot: Coupon | null = null;
  const couponRef = couponCode ? adminDb().doc(`coupons/${couponCode}`) : null;
  if (couponCode) {
    if (!validCouponCode(couponCode)) return NextResponse.json({ error: "Código de cupón inválido." }, { status: 400 });
    const couponSnap = await couponRef!.get();
    if (!couponSnap.exists) return NextResponse.json({ error: "Ese cupón no existe." }, { status: 400 });
    const couponData = couponSnap.data() as Record<string, unknown>;
    const coupon = couponFromData(couponCode, couponData);
    const result = quoteManualCoupon({
      coupon, referrerUid: couponData.referrerUid, items: orderItems, itemsCents: totalCents - deliveryFeeCents,
      deliveryFeeCents, fulfillment, date, wholesale, prepaid: !!attempt,
    });
    if (!result.valid) return NextResponse.json({ error: result.reason }, { status: 400 });
    discountCents = result.discountCents;
    promotionSnapshot = coupon;
    totalCents -= discountCents;
  }

  const paymentMethod: PaymentMethod = MANUAL_METHODS.includes(body.paymentMethod as PaymentMethod)
    ? (body.paymentMethod as PaymentMethod)
    : "cash";
  const paid = body.paid === true;

  const now = Date.now();
  const terms = agreement(body.paymentAgreement, date, nyDay(now));
  if (body.paymentAgreement != null && (!terms || !wholesale || paid || attempt)) {
    return NextResponse.json({ error: "Revisa el vencimiento del pedido mayorista pendiente." }, { status: 400 });
  }
  const orderNum = await nextOrderNum();
  const orderRef = adminDb().collection("orders").doc();

  // El documento, en una variable: el calendario necesita el pedido entero
  // justo después de escribirlo, y volver a leerlo de Firestore sería una
  // consulta de más para tener exactamente esto.
  const doc = {
    orderNum,
    userId: "manual",
    source: "manual",
    wholesale,
    ...(terms ?? {}),
    customerName,
    customerEmail: cleanStr(body.customerEmail).toLowerCase().slice(0, 200),
    customerPhone: cleanStr(body.customerPhone) || null,
    customerPhoneE164: normalizeWhatsappPhone(body.customerPhone),
    items: orderItems,
    couponCode: couponCode || null,
    discountCents,
    ...(promotionSnapshot ? { promotionSnapshot } : {}),
    status: 0,
    fulfillment,
    // The date is already agreed by hand → store it as confirmed.
    pickupDate: date,
    confirmedDate: date,
    timeSlot,
    confirmedTimeSlot: timeSlot,
    ...(fulfillment === "delivery" && timeSlot === "morning" ? {
      deliveryWindowStart: deliverySchedule(cfg).deliveryWindowStart,
      deliveryWindowEnd: deliverySchedule(cfg).deliveryWindowEnd,
    } : {}),
    deliveryException: fulfillment === 'delivery' && !isDeliveryDate(date, deliverySchedule(cfg)),
    deliveryAreaException,
    dateConfirmedAt: now,
    address,
    deliveryFeeCents,
    totalCents,
    dozens: Math.round(dozens * 100) / 100,
    paymentMethod,
    paymentStatus: paid ? "paid" : "pending",
    paidAt: paid ? now : null,
    paidAtSource: paid ? "manual" : null,
    stripePaymentIntentId: null,
    zelleProofUrl: null,
    zelleMarkedSentAt: null,
    adminNote: null,
    cancelledAt: null,
    notes: cleanStr(body.notes).slice(0, 1000) || null,
    createdAt: now,
  };
  if (attempt) {
    try { return NextResponse.json(await createPrepaidPlan(attempt, doc, orderRef.id, cfg, actorFrom(decoded))); }
    catch (error) {
      if (error instanceof PrepaidPlanError || error instanceof DraftCommitError) return NextResponse.json({ error: error.message }, { status: error.status });
      throw error;
    }
  }
  let replay;
  try { replay = await adminDb().runTransaction(async tx => {
    const aiCommit = aiAttempt ? await prepareWhatsappCommit(tx, aiAttempt, orderRef.id, orderNum) : null;
    if (aiCommit?.existing) return aiCommit.existing;
    // Reserve the public coupon use atomically with this order. Re-read inside
    // the transaction so a paused/edited coupon cannot silently change the total.
    let latestUsedCount = 0;
    if (couponRef) {
      const latestSnap = await tx.get(couponRef);
      if (!latestSnap.exists) throw new Error("MANUAL_COUPON:Este cupón ya no existe.");
      const latestData = latestSnap.data() as Record<string, unknown>;
      const latestCoupon = couponFromData(couponCode, latestData);
      const latest = quoteManualCoupon({
        coupon: latestCoupon, referrerUid: latestData.referrerUid,
        items: orderItems, itemsCents: totalCents + discountCents - deliveryFeeCents,
        deliveryFeeCents, fulfillment, date, wholesale, prepaid: false,
      });
      if (!latest.valid) throw new Error(`MANUAL_COUPON:${latest.reason || "La promoción ya no está disponible."}`);
      if (latest.discountCents !== discountCents) throw new Error("MANUAL_COUPON:El descuento cambió. Vuelve a revisar el total antes de crear el pedido.");
      latestUsedCount = latestCoupon.usedCount;
    }
    const applyFirstPayment = await prepareFirstPayment(tx, { ...doc, id: orderRef.id }, {
      amountCents: paid ? totalCents : 0, paidAt: doc.paidAt, source: "manual",
    });
    tx.create(orderRef, doc);
    if (couponRef) tx.update(couponRef, { usedCount: latestUsedCount + 1 });
    applyFirstPayment();
    aiCommit?.apply();
    return null;
  }); } catch (error) {
    if (error instanceof DraftCommitError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof Error && error.message.startsWith("MANUAL_COUPON:")) return NextResponse.json({ error: error.message.slice("MANUAL_COUPON:".length) }, { status: 409 });
    throw error;
  }
  if (replay) return NextResponse.json({ ok: true, ...replay });

  // Best-effort stock decrement (clamped at 0). Manual orders never fail on
  // stock — the obrador decides what's actually available.
  for (const it of orderItems) {
    const ref = adminDb().doc(`products/${it.productId}`);
    void adminDb()
      .runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return;
        const s = snap.data()?.stock;
        if (typeof s !== "number") return;
        tx.update(ref, { stock: Math.max(0, s - it.qty) });
      })
      .catch(() => {});
  }

  await auditLog({
    action: "order.manual-create",
    actor: actorFrom(decoded),
    summary: `Creó el pedido manual ${orderNum} de ${customerName} (${fmtCents(totalCents)}${
      wholesale ? ", a precio mayorista" : ""
    }), ${paid ? "marcado como cobrado" : "pendiente de cobro"}`,
    meta: { orderId: orderRef.id, orderNum, customerName, totalCents, paid, paymentMethod, fulfillment, wholesale, deliveryFeeCents, deliveryAreaException, couponCode: couponCode || null, discountCents },
    // Marking it already collected declares money taken outside the system.
    flagged: paid || !!couponCode || deliveryAreaException,
  });

  // El calendario, sin esperarlo: crear un pedido no puede tardar más porque
  // Google esté lento, ni fallar porque Google falle.
  sincronizarEntregaEnSegundoPlano({ id: orderRef.id, ...doc } as never);

  return NextResponse.json({ ok: true, orderId: orderRef.id, orderNum });
}

