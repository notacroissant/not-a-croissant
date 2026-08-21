import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { lineTotalCents, MAX_QTY, snapQtyAdmin, wholesaleById } from "@/lib/catalog";
import { fmtCents } from "@/lib/format";
import { nextOrderNum } from "@/lib/orderNum";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";
import type { DeliveryAddress, OrderItem, PaymentMethod } from "@/lib/types";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MANUAL_METHODS: PaymentMethod[] = ["cash", "zelle", "card", "other"];
const MAX_ITEMS = 40;
/**
 * Tope del envío que se puede escribir a mano: $500.
 *
 * No es una regla del negocio, es una red contra el dedo gordo. Un envío a un
 * mayorista de Nueva York no llega a eso ni cruzando la ciudad, y sin tope un
 * "5000" tecleado de más se convierte en una factura de cincuenta mil dólares
 * mandada de verdad a un cliente de verdad.
 */
const MAX_ENVIO_A_MANO_CENTS = 50_000;

function cleanStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

interface Body {
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  items?: { productId: string; qty: number }[];
  fulfillment?: "pickup" | "delivery";
  date?: string;
  address?: Partial<DeliveryAddress> | null;
  paid?: boolean;
  paymentMethod?: string;
  wholesale?: boolean;
  /** Sólo se mira en un pedido mayorista a domicilio. Ver más abajo. */
  deliveryFeeCents?: unknown;
  notes?: string;
}

/** Admin creates a manual order (came via IG / word of mouth). Flows through the normal pipeline. */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const customerName = cleanStr(body.customerName);
  if (!customerName) return NextResponse.json({ error: "Falta el nombre del cliente" }, { status: 400 });

  const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
  const fulfillment = body.fulfillment === "delivery" ? "delivery" : "pickup";
  const date = DATE_RE.test(cleanStr(body.date)) ? cleanStr(body.date) : new Date().toISOString().slice(0, 10);

  // Delivery needs a full address.
  let address: DeliveryAddress | null = null;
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
  }

  // Recompute the cart from the trusted catalog (never trust the client).
  // A precio mayorista es el MISMO catálogo con la otra lista de precios
  // aplicada, no un cálculo aparte: así el total de un pedido mayorista pasa
  // exactamente por el mismo código que el de cualquier otro.
  const wholesale = body.wholesale === true;
  const catalogById = wholesale ? wholesaleById(await getCatalogById()) : await getCatalogById();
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
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
  const rawFee = Number(cfg.deliveryFeeCents);
  const configuredFee = Number.isFinite(rawFee) && rawFee >= 0 ? Math.floor(rawFee) : DEFAULT_DELIVERY_FEE_CENTS;

  let deliveryFeeCents = fulfillment === "delivery" ? configuredFee : 0;
  if (wholesale && fulfillment === "delivery" && body.deliveryFeeCents !== undefined) {
    const aMano = Math.floor(Number(body.deliveryFeeCents));
    if (!Number.isFinite(aMano) || aMano < 0 || aMano > MAX_ENVIO_A_MANO_CENTS) {
      return NextResponse.json(
        { error: `El envío tiene que ser un importe entre $0 y ${fmtCents(MAX_ENVIO_A_MANO_CENTS)}.` },
        { status: 400 }
      );
    }
    deliveryFeeCents = aMano; // 0 es válido: hay mayoristas a los que no se les cobra el viaje.
  }
  totalCents += deliveryFeeCents;

  const paymentMethod: PaymentMethod = MANUAL_METHODS.includes(body.paymentMethod as PaymentMethod)
    ? (body.paymentMethod as PaymentMethod)
    : "cash";
  const paid = body.paid === true;

  const orderNum = await nextOrderNum();
  const now = Date.now();
  const orderRef = adminDb().collection("orders").doc();

  await orderRef.set({
    orderNum,
    userId: "manual",
    source: "manual",
    wholesale,
    customerName,
    customerEmail: cleanStr(body.customerEmail).toLowerCase().slice(0, 200),
    customerPhone: cleanStr(body.customerPhone) || null,
    items: orderItems,
    status: 0,
    fulfillment,
    // The date is already agreed by hand → store it as confirmed.
    pickupDate: date,
    confirmedDate: date,
    dateConfirmedAt: now,
    address,
    deliveryFeeCents,
    totalCents,
    dozens: Math.round(dozens * 100) / 100,
    paymentMethod,
    paymentStatus: paid ? "paid" : "pending",
    stripePaymentIntentId: null,
    zelleProofUrl: null,
    zelleMarkedSentAt: null,
    adminNote: null,
    cancelledAt: null,
    notes: cleanStr(body.notes).slice(0, 1000) || null,
    createdAt: now,
  });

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
    meta: { orderId: orderRef.id, orderNum, customerName, totalCents, paid, paymentMethod, fulfillment, wholesale, deliveryFeeCents },
    // Marking it already collected declares money taken outside the system.
    flagged: paid,
  });

  return NextResponse.json({ ok: true, orderId: orderRef.id, orderNum });
}
