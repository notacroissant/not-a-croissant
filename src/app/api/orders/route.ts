import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { adminDb, adminEmails, verifyBearer } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { describeItems, isPickupDateValid } from "@/lib/format";
import { sendEmail, orderConfirmationEmail, newOrderAdminEmail } from "@/lib/email";
import { sendAdminPush } from "@/lib/push";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import type { DeliveryAddress, OrderItem, PaymentMethod } from "@/lib/types";

export const runtime = "nodejs";

interface PostBody {
  items: { productId: string; qty: number }[];
  fulfillment: "pickup" | "delivery";
  pickupDate: string | null;
  address?: Partial<DeliveryAddress> | null;
  customerPhone?: string | null;
  paymentMethod: PaymentMethod;
  notes?: string | null;
}

function cleanStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

const ONLINE_METHODS: PaymentMethod[] = ["card", "apple", "google"];

// Abuse guards.
const MAX_ITEMS = 40; // distinct cart lines
const MAX_QTY = 500; // per line
const MAX_NOTES = 1000; // chars

// Unambiguous alphabet (no 0/O/1/I/L) for human-readable, non-guessable codes.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomCode(len: number): string {
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

/**
 * Generate a RANDOM, unique order number (e.g. "NAC-7F3K9Q"). Not sequential, so
 * numbers can't be guessed/enumerated or reveal order volume. Uniqueness is
 * guaranteed by atomically reserving the code in `orderNums/{code}`.
 */
async function nextOrderNum(): Promise<string> {
  const db = adminDb();
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = "NAC-" + randomCode(6);
    const ref = db.doc(`orderNums/${code}`);
    const reserved = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, { createdAt: Date.now() });
      return true;
    });
    if (reserved) return code;
  }
  // Astronomically unlikely to get here — fall back to a longer code.
  return "NAC-" + randomCode(10);
}

export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  // Anti-abuse: cap order creation per user (max 20 per hour).
  const rl = await rateLimit(`orders:${decoded.uid}`, 20, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let body: PostBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const { items, fulfillment, pickupDate, paymentMethod, notes } = body;

  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "El carrito está vacío" }, { status: 400 });
  }
  if (items.length > MAX_ITEMS) {
    return NextResponse.json({ error: "Demasiados productos en el pedido" }, { status: 400 });
  }

  // Validate delivery details: a full address + phone are required to deliver.
  let address: DeliveryAddress | null = null;
  let customerPhone: string | null = cleanStr(body.customerPhone) || null;
  if (fulfillment === "delivery") {
    const line1 = cleanStr(body.address?.line1);
    const city = cleanStr(body.address?.city);
    const zip = cleanStr(body.address?.zip);
    if (!line1 || !city || !zip) {
      return NextResponse.json(
        { error: "Para delivery necesitamos calle, ciudad y código postal" },
        { status: 400 }
      );
    }
    if (!customerPhone) {
      return NextResponse.json(
        { error: "Para delivery necesitamos un teléfono de contacto" },
        { status: 400 }
      );
    }
    // Guard against Number(null) === 0, which would place the pin at "Null Island"
    // off the coast of Africa. Only accept a real, in-range coordinate pair.
    const rawLat = body.address?.lat;
    const rawLng = body.address?.lng;
    const lat = typeof rawLat === "number" && Number.isFinite(rawLat) ? rawLat : null;
    const lng = typeof rawLng === "number" && Number.isFinite(rawLng) ? rawLng : null;
    const validCoords = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
    address = {
      line1,
      line2: cleanStr(body.address?.line2) || null,
      city,
      zip,
      instructions: cleanStr(body.address?.instructions) || null,
      lat: validCoords ? lat : null,
      lng: validCoords ? lng : null,
    };
  }

  // Recompute the cart server-side from the trusted catalog — never trust client prices.
  // Catalog = code defaults + admin overrides (price/active) from Firestore.
  const catalogById = await getCatalogById();
  const orderItems: OrderItem[] = [];
  let totalCents = 0;
  let dozens = 0;
  for (const it of items) {
    const product = catalogById[it.productId];
    const qty = Math.min(Math.floor(Number(it.qty)), MAX_QTY);
    if (!product || !product.active || !Number.isFinite(qty) || qty <= 0) continue;
    const lineTotal = product.priceCents * qty;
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
    return NextResponse.json({ error: "No hay productos válidos en el carrito" }, { status: 400 });
  }

  // Enforce the minimum lead time whenever a preferred date is given (both flows).
  if (pickupDate && !isPickupDateValid(pickupDate)) {
    return NextResponse.json(
      { error: "La fecha debe ser con al menos 24 horas de anticipación" },
      { status: 400 }
    );
  }

  // Store config (delivery fee + daily capacity) — read once.
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;

  // Flat delivery fee (config override, else default). Pickup pays no fee.
  const rawFee = Number(cfg.deliveryFeeCents);
  const configuredFee = Number.isFinite(rawFee) && rawFee >= 0 ? Math.floor(rawFee) : DEFAULT_DELIVERY_FEE_CENTS;
  const deliveryFeeCents = fulfillment === "delivery" ? configuredFee : 0;
  totalCents += deliveryFeeCents;

  // Daily baking capacity (config/store.maxDozensPerDay; 0 = unlimited).
  if (pickupDate) {
    const maxDozens = Number(cfg.maxDozensPerDay) || 0;
    if (maxDozens > 0) {
      const daySnap = await adminDb().collection("orders").where("pickupDate", "==", pickupDate).get();
      let used = 0;
      daySnap.forEach((d) => {
        const o = d.data();
        if (!o.cancelledAt) used += Number(o.dozens) || 0;
      });
      if (used + dozens > maxDozens) {
        return NextResponse.json(
          { error: "Esa fecha ya está completa. Probá con otro día." },
          { status: 409 }
        );
      }
    }
  }

  // Delivery orders RESERVE without charging: the customer pays only after the
  // obrador confirms the date (via /api/orders/pay). Pickup pays upfront as before.
  const chargeUpfront = fulfillment === "pickup" && ONLINE_METHODS.includes(paymentMethod);
  const isOnline = chargeUpfront;
  const orderNum = await nextOrderNum();
  const orderRef = adminDb().collection("orders").doc();

  const orderData = {
    orderNum,
    userId: decoded.uid,
    customerName: decoded.name ?? decoded.email ?? "Cliente",
    customerEmail: decoded.email ?? "",
    items: orderItems,
    status: 0,
    fulfillment,
    pickupDate: pickupDate ?? null, // preferred date (final date coordinated by hand)
    confirmedDate: null as string | null,
    dateConfirmedAt: null as number | null,
    address,
    customerPhone,
    deliveryFeeCents,
    totalCents,
    dozens: Math.round(dozens * 100) / 100,
    paymentMethod,
    paymentStatus: "pending" as const,
    stripePaymentIntentId: null as string | null,
    zelleProofUrl: null as string | null,
    zelleMarkedSentAt: null as number | null,
    adminNote: null as string | null,
    cancelledAt: null as number | null,
    notes: typeof notes === "string" ? notes.slice(0, MAX_NOTES) : null,
    createdAt: Date.now(),
  };

  let clientSecret: string | null = null;

  if (isOnline) {
    try {
      const intent = await stripe.paymentIntents.create({
        amount: totalCents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        metadata: { orderId: orderRef.id, orderNum, userId: decoded.uid },
        receipt_email: decoded.email ?? undefined,
        description: `Not a Croissant ${orderNum}`,
      });
      orderData.stripePaymentIntentId = intent.id;
      clientSecret = intent.client_secret;
    } catch (e) {
      console.error("[orders] Stripe PaymentIntent failed", e);
      const err = e as { code?: string; type?: string; message?: string };
      const detail = err.message || err.code || err.type || null;
      return NextResponse.json({ error: "No se pudo iniciar el pago", detail }, { status: 502 });
    }
  }

  await orderRef.set(orderData);

  // Best-effort confirmation email (no-op if Resend isn't configured).
  const mail = orderConfirmationEmail(orderNum, totalCents, paymentMethod === "zelle");
  void sendEmail({ to: orderData.customerEmail, ...mail });

  // Notify the obrador of the new order (best-effort, no-op without Resend).
  const isReservation = fulfillment === "delivery";
  const adminMail = newOrderAdminEmail({
    orderNum,
    customerName: orderData.customerName,
    customerEmail: orderData.customerEmail,
    itemsText: describeItems(orderItems),
    totalCents,
    paymentMethod,
    fulfillment,
    pickupDate: orderData.pickupDate,
    isZellePending: !isReservation && paymentMethod === "zelle",
    reservation: isReservation,
  });
  for (const to of adminEmails()) void sendEmail({ to, ...adminMail });

  // Push to the obrador's phone(s).
  void sendAdminPush(
    `🥐 Nuevo pedido ${orderNum}`,
    `${orderData.customerName} · $${(totalCents / 100).toFixed(2)}${isReservation ? " · confirmar fecha" : paymentMethod === "zelle" ? " · verificar Zelle" : ""}`,
    { url: "/app/admin", type: "order" }
  );

  return NextResponse.json({
    orderId: orderRef.id,
    orderNum,
    totalCents,
    clientSecret,
    requiresPayment: isOnline,
  });
}
