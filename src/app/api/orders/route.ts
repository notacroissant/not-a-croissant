import { validContactPhone } from "@/lib/contactPhone";
import { orderWhatsappConsent, orderNotificationChannel } from "@/lib/whatsappConsent";
import { whatsappAutomationEpoch } from "@/lib/orderWhatsapp";
import { validFunnelId } from "@/lib/funnel";
import { recordOrderFunnel } from "@/lib/funnelServer";
import { checkReferral, prepareReferralRelease } from "@/lib/referralServer";
import { deliveryMinimumMissing, deliveryMinimumMessage } from "@/lib/deliveryMinimum";
import { verifiedCustomerAccount } from "@/lib/verifiedCustomerAccount";
import { checkShopper } from "@/lib/botProtection";
import { deliverySchedule, isTimeSlot, publicTimeSlotWarning, serviceDateWarning, serviceLeadTimeLabel, serviceOrderCutoff, validServiceDate, type TimeSlot } from '@/lib/serviceSchedule';
import { NextResponse } from "next/server";
import { OrderReservationError, saveReservedOrder } from "@/lib/orderReservation";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { destinatariosDeAvisos } from "@/lib/correosServer";
import { stripe } from "@/lib/stripe";
import { guestHash } from "@/lib/guest";
import { orderSmsConsent } from "@/lib/smsConsent";
import { claimOrderRequest, finishOrderRequest, OrderRequestConflict, readOrderRequest, requestOrderNumber, type OrderRequest } from "@/lib/orderRequest";
import { normalizeCode, validCouponCode, couponFromData, checkCoupon, promotionDiscount, promotionGiftItems, promotionNeedsAccount, checkBundle } from "@/lib/coupon";
import { checkPromotionUsage, preparePromotionRelease } from "@/lib/promotionUsage";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { describeItems, fmtQtyUnit } from "@/lib/format";
import { belowMinimum, halfDozenRuleOk, lineTotalCents, MAX_QTY, minQtyOf, snapQty, soloHalfOk } from "@/lib/catalog";
import { normalizeLocale } from "@/lib/i18n";
import { notifyError } from "@/lib/notifyError";
import { sendEmail, newOrderAdminEmail } from "@/lib/email";
import { ensureOrderRecoveryEmail } from "@/lib/orderRecoveryEmail";
import { sendAdminPush } from "@/lib/push";
import { DEFAULT_DELIVERY_FEE_CENTS, cardFeeFor } from "@/lib/fees";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { nextOrderNum } from "@/lib/orderNum";
import type { Coupon, DeliveryAddress, OrderItem, PaymentMethod } from "@/lib/types";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { deliveryAreaIssue, deliveryAreaResponse, deliveryAreaStatus } from "@/lib/deliveryArea";
import {
  bloqueoDeFecha,
  docenasSinPagar,
  MAX_DOCENAS_SIN_PAGAR,
  normalizarBloqueadas,
  type ConfigAgenda,
  type PedidoDelDia,
} from "@/lib/agenda";

export const runtime = "nodejs";

/**
 * Los pedidos que pesan en un día, mirando las DOS fechas.
 *
 * Firestore no sabe hacer un "o" entre dos campos en una sola consulta, así que
 * son dos y se juntan por id — sin el id, un pedido que tiene las dos fechas
 * apuntando al mismo día se contaría dos veces y el día parecería el doble de
 * lleno de lo que está.
 */
async function pedidosDelDia(fecha: string) {
  const col = adminDb().collection("orders");
  const [porPedida, porConfirmada] = await Promise.all([
    col.where("pickupDate", "==", fecha).get(),
    col.where("confirmedDate", "==", fecha).get(),
  ]);
  const porId = new Map<string, PedidoDelDia>();
  for (const snap of [porPedida, porConfirmada]) {
    snap.forEach((d) => porId.set(d.id, d.data() as PedidoDelDia));
  }
  return [...porId.values()];
}

async function bloqueoDeFechaConDb(fecha: string, docenas: number, cfg: ConfigAgenda) {
  return bloqueoDeFecha(fecha, docenas, cfg, await pedidosDelDia(fecha));
}

interface PostBody {
  requestId?: string;
  items: { productId: string; qty: number }[];
  fulfillment: "pickup" | "delivery";
  pickupDate: string | null;
  timeSlot?: TimeSlot | null;
  address?: Partial<DeliveryAddress> | null;
  customerPhone?: string | null;
  /** Optional, versioned affirmative consent. A logistics phone alone never opts in. */
  smsConsent?: boolean;
  smsConsentLocale?: "es" | "en";
  smsConsentVersion?: string;
  whatsappConsent?: boolean;
  whatsappConsentLocale?: "es" | "en";
  whatsappConsentVersion?: string;
  notificationChannel?: "none" | "sms" | "whatsapp";
  locale?: "en" | "es";
  paymentMethod: PaymentMethod;
  checkoutMode?: "zelle-link";
  notes?: string | null;
  couponCode?: string | null;
}

function cleanStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

const ONLINE_METHODS: PaymentMethod[] = ["card", "apple", "google"];
// Los cuatro métodos que existen. El body llegaba sin validar, así que cualquier
// texto quedaba guardado en el pedido y salía tal cual en el panel y en el correo
// del obrador. Ahora lo que no está en esta lista no entra.
const PAYMENT_METHODS: PaymentMethod[] = [...ONLINE_METHODS, "zelle"];

// Abuse guards.
const MAX_ITEMS = 40; // distinct cart lines
const MAX_NOTES = 1000; // chars

export async function POST(req: Request) {
  const blocked = await checkShopper();
  if (blocked) return blocked;
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  // Anti-abuse: cap order creation per user (max 20 per hour).
  /**
   * Dos límites, y no uno: por cuenta y por IP.
   *
   * El límite por uid no limitaba nada. Crear cuentas en Firebase es libre,
   * gratis y sin verificar el correo (la clave pública va en el bundle), así
   * que bastaba con sacar cuentas nuevas: cada una traía sus 20 pedidos por
   * hora, y cada pedido dispara un correo al cliente, otro a cada admin y un
   * push. Con el correo de una víctima en el alta, eso es mil correos por hora
   * saliendo de nuestro dominio — que es como se quema la reputación de un
   * remitente.
   */
  const rlIp = await rateLimit(`orders-ip:${clientIp(req)}`, 30, 60 * 60 * 1000);
  if (!rlIp.ok) return tooManyRequests(rlIp.retryAfterSec);

  const rl = await rateLimit(`orders:${decoded.uid}`, 20, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let body: PostBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  }
  let request: OrderRequest | null = null;
  try {
    const claim = await claimOrderRequest(decoded.uid, body as unknown as Record<string, unknown>);
    if (claim.response) {
      if (claim.status === 200) {
        const id = (claim.response as { orderId: string }).orderId;
        await Promise.all([ensureOrderRecoveryEmail(id, decoded.uid), recordOrderFunnel(id, "order")]);
      }
      return NextResponse.json(claim.response, { status: claim.status });
    }
    if (claim.busy) return NextResponse.json({ error: "Tu pedido se está procesando. Vuelve a intentarlo en unos segundos.", retryable: true }, { status: 409, headers: { "Retry-After": "3" } });
    request = claim.request;
    const response = await createOrder(body, decoded, request, req.headers.get("X-NAC-Visit"));
    if (request) await finishOrderRequest(request, response);
    return response;
  } catch (error) {
    if (error instanceof OrderRequestConflict) return NextResponse.json({ error: error.message, retryable: true }, { status: 409 });
    // If execution was interrupted after commit, the saved response can be
    // replayed without another reservation, charge or notification.
    if (request) {
      const saved = await request.ref.get().catch(() => null);
      if (saved?.data()?.response) {
        if (saved.data()!.status === 200) await ensureOrderRecoveryEmail(request.orderId, decoded.uid);
        return NextResponse.json(saved.data()!.response, { status: saved.data()!.status });
      }
    }
    await notifyError("Crear pedido", error);
    return NextResponse.json({ error: "No pudimos confirmar el resultado. Reintenta este mismo pedido.", retryable: true }, { status: 503 });
  }
}

async function createOrder(body: PostBody, decoded: NonNullable<Awaited<ReturnType<typeof verifyBearer>>>, request: OrderRequest | null, visitId: string | null) {
  const { items, fulfillment, pickupDate, notes } = body;
  if (body.checkoutMode !== undefined && body.checkoutMode !== "zelle-link") return NextResponse.json({ error: "Formulario inválido" }, { status: 400 });
  const paymentMethod = body.checkoutMode === "zelle-link" ? "zelle" : body.paymentMethod;
  if (body.timeSlot != null && !isTimeSlot(body.timeSlot)) return NextResponse.json({ error: 'Franja inválida' }, { status: 400 });
  const timeSlot = body.timeSlot ?? (fulfillment === "delivery" ? "morning" : null);

  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "El carrito está vacío" }, { status: 400 });
  }
  const ids = new Set<string>();
  for (const item of items) {
    if (!item || typeof item.productId !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(item.productId)
      || ids.has(item.productId) || typeof item.qty !== "number" || !Number.isFinite(item.qty) || item.qty <= 0) {
      return NextResponse.json({ error: "Revisa los productos y cantidades del carrito" }, { status: 400 });
    }
    ids.add(item.productId);
  }
  if (!validServiceDate(pickupDate)) {
    return NextResponse.json({ error: "Selecciona una fecha válida." }, { status: 400 });
  }
  if (items.length > MAX_ITEMS) {
    return NextResponse.json({ error: "Demasiados productos en el pedido" }, { status: 400 });
  }
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    return NextResponse.json({ error: "Método de pago inválido" }, { status: 400 });
  }
  if (fulfillment !== "pickup" && fulfillment !== "delivery") {
    return NextResponse.json({ error: "Tipo de entrega inválido" }, { status: 400 });
  }

  // One trusted configuration for the service window, coverage and prices.
  // Recheck the time window in the final reservation transaction as well.
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
  const cutoff = serviceOrderCutoff(pickupDate, fulfillment, cfg);
  if (cutoff === null || Date.now() > cutoff) return NextResponse.json({ error: serviceLeadTimeLabel(fulfillment, cfg) }, { status: 400 });

  // Validate delivery details: a full address + phone are required to deliver.
  let address: DeliveryAddress | null = null;
  const customerPhone: string | null = cleanStr(body.customerPhone) || null;
  if (!validContactPhone(customerPhone)) return NextResponse.json({ error: "Necesitamos un teléfono de contacto válido.", field: "phone" }, { status: 400 });
  let smsConsent, whatsappConsent, notificationChannel;
  try {
    smsConsent = orderSmsConsent(body.smsConsent, customerPhone, body.smsConsentLocale, body.checkoutMode === "zelle-link" ? "/app/order" : "/app/checkout", Date.now(), body.smsConsentVersion);
    whatsappConsent = orderWhatsappConsent(body.whatsappConsent, customerPhone, body.whatsappConsentLocale, body.checkoutMode === "zelle-link" ? "/app/order" : "/app/checkout", Date.now(), body.whatsappConsentVersion);
    notificationChannel = orderNotificationChannel(body.notificationChannel, !!smsConsent, !!whatsappConsent);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Consentimiento SMS inválido." }, { status: 400 });
  }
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

    /**
     * Y AHORA SE LE PREGUNTA A GOOGLE, DESDE AQUÍ.
     *
     * Todo lo de arriba comprueba la FORMA de lo que llegó: que haya calle, que
     * las coordenadas sean números de este planeta. Nada de eso comprueba que la
     * dirección exista. Las coordenadas venían del navegador del cliente, que es
     * justo de lo que hay que desconfiar, y una calle inventada con un par de
     * números plausibles pasaba entera.
     *
     * Lo que Google devuelve PISA lo que venía escrito: la calle, la ciudad, el
     * código postal y las coordenadas quedan como él los escribe. Así dos
     * clientes de la misma casa dejan de tener dos direcciones distintas por una
     * abreviatura, y lo que ve el repartidor es lo mismo que ve el mapa.
     *
     * Se conservan el piso y las instrucciones: eso lo escribió una persona para
     * otra persona y Google no sabe nada de ello.
     */
    const google = await comprobarDireccion(textoDeDireccion({ line1, city, zip }));
    // Validate the state returned by the server geocoder. A typed city, ZIP or
    // browser map pin cannot authorize delivery, including during Maps outages.
    // Preserve the existing specific error for an address Google cannot locate.
    if (!google || google.precision === "exacta" || google.state) {
      const areaIssue = deliveryAreaIssue(google, cfg);
      if (areaIssue) return NextResponse.json(deliveryAreaResponse(areaIssue, body.locale === "en" ? "en" : "es", cfg), { status: deliveryAreaStatus(areaIssue) });
    }
    if (google) {
      if (google.precision !== "exacta") {
        return NextResponse.json(
          {
            error:
              google.problema ||
              "No pudimos confirmar esa dirección. Revísala y elige una de las sugerencias.",
          },
          { status: 400 }
        );
      }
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

  // Recompute the cart server-side from the trusted catalog — never trust client prices.
  // Catalog = code defaults + admin overrides (price/active) from Firestore.
  const catalogById = await getCatalogById();
  const orderItems: OrderItem[] = [];
  let totalCents = 0;
  let dozens = 0;
  for (const it of items) {
    const product = catalogById[it.productId];
    // Skip unknown/hidden products BEFORE touching them: snapQty reads p.unit,
    // so an invented productId used to throw and turn the request into a 500.
    if (!product || !product.active) continue;
    // snapQty keeps halves only for products the owner priced by the ½ dozen;
    // everything else is floored to whole units, so a crafted 0.5 can't sneak in.
    const qty = Math.min(snapQty(product, Number(it.qty)), MAX_QTY);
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
    return NextResponse.json({ error: "No hay productos válidos en el carrito" }, { status: 400 });
  }

  // A half dozen never travels alone: the order has to add up to a full dozen.
  // (The obrador can still load a lone half from the panel — manual-order skips this.)
  const ruleLines = orderItems.map((it) => {
    const p = catalogById[it.productId];
    return { qty: it.qty, dozenFactor: p?.dozenFactor ?? 0, soloOk: p ? soloHalfOk(p) : false };
  });
  // All customer entry points share this check, including the private Zelle link.
  // Count only normalized lines from the server catalog, before any charge/reservation.
  const deliveryMissing = deliveryMinimumMissing(fulfillment, ruleLines);
  if (deliveryMissing > 0) {
    return NextResponse.json({ error: deliveryMinimumMessage(deliveryMissing), code: "DELIVERY_MINIMUM", missingUnits: deliveryMissing }, { status: 400 });
  }
  // Per-product minimum (the pastry cream is made from scratch, so it goes in
  // threes). Customer-only, like the half-dozen rule — manual-order skips it.
  const qtyById: Record<string, number> = {};
  for (const it of orderItems) qtyById[it.productId] = it.qty;
  const short = belowMinimum(Object.values(catalogById), qtyById);
  if (short.length > 0) {
    const p = short[0];
    return NextResponse.json(
      { error: `El pedido mínimo de ${p.nameEs} es ${fmtQtyUnit(p.unit, minQtyOf(p))}.` },
      { status: 400 }
    );
  }

  if (!halfDozenRuleOk(ruleLines)) {
    return NextResponse.json(
      {
        error:
          "Media docena no se vende sola: suma hasta completar una docena (por ejemplo ½ de clásicas + ½ de rellenas).",
      },
      { status: 400 }
    );
  }

  if (cfg.preordersOpen === false) {
    const msg = typeof cfg.closedMessage === "string" && cfg.closedMessage.trim()
      ? cfg.closedMessage.trim() : "Estamos cerrados por el momento. Volvemos pronto — gracias por tu paciencia. 🥐";
    return NextResponse.json({ error: msg, closed: true }, { status: 409 });
  }
  const schedule = deliverySchedule(cfg);
  const scheduleWarning = serviceDateWarning(pickupDate, fulfillment, schedule, Date.now())
    ?? publicTimeSlotWarning(timeSlot, fulfillment, schedule);
  if (scheduleWarning) return NextResponse.json({ error: scheduleWarning }, { status: 409 });

  // Flat delivery fee (config override, else default). Pickup pays no fee.
  const itemsCents = totalCents; // items subtotal, before fee/discount
  const rawFee = Number(cfg.deliveryFeeCents);
  const configuredFee = Number.isFinite(rawFee) && rawFee >= 0 ? Math.floor(rawFee) : DEFAULT_DELIVERY_FEE_CENTS;
  const deliveryFeeCents = fulfillment === "delivery" ? configuredFee : 0;

  // Discount coupon (optional). Validate against the trusted catalog totals; a
  // provided-but-invalid code is rejected so the customer isn't silently charged full.
  //
  // El uso se RESERVA aquí, dentro de una transacción, no se cuenta al final.
  // Antes se leía `usedCount`, se comparaba con el límite, y recién después de
  // crear el pedido se hacía un increment suelto con `.catch(() => {})`: veinte
  // pedidos a la vez con un cupón de un solo uso pasaban los veinte, y si esa
  // escritura fallaba el cupón quedaba ilimitado para siempre sin que se notara.
  let couponCode: string | null = null;
  let discountCents = 0;
  let referralClaimKeys: string[] = [];
  let referrerUid: string | null = null;
  let promotionSnapshot: Coupon | null = null;
  let promotionClaimKeys: string[] = [];
  let promotionGifts: OrderItem[] = [];
  const rawCoupon = normalizeCode(body.couponCode);
  if (rawCoupon) {
    if (!validCouponCode(rawCoupon)) return NextResponse.json({ error: "Código de cupón inválido." }, { status: 400 });
    const couponRef = adminDb().doc(`coupons/${rawCoupon}`);
    const initialCoupon = (await couponRef.get()).data();
    const priorAttempt = request ? (await request.ref.get()).data() : null;
    const account = (initialCoupon && promotionNeedsAccount(couponFromData(rawCoupon, initialCoupon), initialCoupon.referrerUid) || priorAttempt?.promotionSnapshot?.requireAccount || priorAttempt?.referralClaimKeys?.length || priorAttempt?.promotionClaimKeys?.length) ? await verifiedCustomerAccount(decoded.uid) : null;
    if (decoded.guest === true && initialCoupon && initialCoupon.requireAccount !== true && promotionNeedsAccount(couponFromData(rawCoupon, initialCoupon), initialCoupon.referrerUid) && !account) {
      return NextResponse.json({ error: "Verifica tu correo para aplicar esta promoción.", requiresEmailVerification: true }, { status: 400 });
    }
    let requiresAccount = false;
    let reserveError: string | null = null;
    let pendingOrderId: string | undefined;
    const reserved = await adminDb().runTransaction(async (tx) => {
      const attempt = request ? await readOrderRequest(tx, request) : null;
      reserveError = null;
      requiresAccount = false;
      pendingOrderId = undefined;
      referralClaimKeys = [];
      referrerUid = null;
      promotionClaimKeys = [];
      promotionSnapshot = null;
      promotionGifts = [];
      const snap = await tx.get(couponRef);
      const data = snap.exists ? (snap.data() as Record<string, unknown>) : null;
      if ((data?.requireAccount === true || attempt?.promotionSnapshot?.requireAccount === true) && (!account || decoded.guest === true || decoded.uid.startsWith("guest_"))) {
        requiresAccount = true;
        reserveError = "Esta promoción requiere una cuenta con correo verificado. Inicia sesión o regístrate.";
        return null;
      }
      if (attempt?.couponCode === rawCoupon) {
        promotionSnapshot = attempt.promotionSnapshot ?? null;
        promotionGifts = Array.isArray(attempt.promotionGifts) ? attempt.promotionGifts : [];
        if (Array.isArray(attempt.referralClaimKeys) && attempt.referralClaimKeys.length) {
          referrerUid = typeof attempt.referrerUid === "string" ? attempt.referrerUid : typeof data?.referrerUid === "string" ? data.referrerUid : null;
          if (!referrerUid && !promotionSnapshot?.firstPurchaseOnly && !promotionSnapshot?.giftsFirstPurchaseOnly) { reserveError = "No pudimos verificar el referido de este intento. Vuelve a aplicar un código disponible."; return null; }
          const referral = await checkReferral(referrerUid, account, tx, { orderId: request!.orderId, couponCode: rawCoupon });
          if (referral.reason) { reserveError = referral.reason; pendingOrderId = referral.pendingOrderId; referral.applyReleases(); return null; }
          referralClaimKeys = referral.keys;
        }
        if (attempt.promotionClaimKeys?.length) {
          const usage = await checkPromotionUsage(promotionSnapshot ?? couponFromData(rawCoupon, data ?? {}), account, tx, request!.orderId);
          if (usage.reason) { reserveError = usage.reason; pendingOrderId = usage.pendingOrderId; usage.applyReleases(); if (usage.releasedUses && data) tx.update(couponRef, { usedCount: Math.max(0, Number(data.usedCount) - usage.releasedUses || 0) }); return null; }
          promotionClaimKeys = usage.keys;
        }
        return attempt.discountCents as number;
      }
      const coupon = data ? couponFromData(rawCoupon, data) : null;
      if (!coupon) {
        reserveError = "Ese cupón no existe.";
        return null;
      }
      let releaseLegacy = () => {};
      let releasedGiftOrderIds: string[] = [];
      if (coupon.giftsFirstPurchaseOnly && coupon.gifts?.length && !coupon.firstPurchaseOnly && !data?.referrerUid) {
        if (!request || !account) { reserveError = "Para recibir el regalo de primera compra, inicia sesión y verifica tu correo."; return null; }
        const gift = await checkReferral(null, account, tx, { orderId: request.orderId, couponCode: rawCoupon });
        releaseLegacy = gift.applyReleases;
        releasedGiftOrderIds = gift.releasedOrderIds ?? [];
        coupon.usedCount = Math.max(0, coupon.usedCount - (gift.releasedCouponUses[rawCoupon] ?? 0));
        if (gift.reason) coupon.gifts = [];
        else referralClaimKeys = gift.keys;
      }
      if (typeof data?.referrerUid === "string" && data.referrerUid || coupon.firstPurchaseOnly) {
        if (!request) { reserveError = "Actualiza la página e intenta aplicar el referido otra vez."; return null; }
        const referral = await checkReferral(typeof data?.referrerUid === "string" ? data.referrerUid : null, account, tx, { orderId: request.orderId, couponCode: rawCoupon });
        releaseLegacy = referral.applyReleases;
        releasedGiftOrderIds = referral.releasedOrderIds ?? [];
        if (referral.reason) { reserveError = referral.reason; pendingOrderId = referral.pendingOrderId; releaseLegacy(); return null; }
        coupon.usedCount = Math.max(0, coupon.usedCount - (referral.releasedCouponUses[rawCoupon] ?? 0));
        referralClaimKeys = referral.keys;
        referrerUid = typeof data?.referrerUid === "string" ? data.referrerUid : null;
      }
      if (coupon.perCustomerLimit && !request) { reserveError = "Actualiza la página para usar esta promoción."; return null; }
      const usage = referralClaimKeys.length && !coupon.giftsFirstPurchaseOnly ? null : await checkPromotionUsage(coupon, account, tx, request?.orderId, releasedGiftOrderIds);
      if (usage?.reason) { reserveError = usage.reason; pendingOrderId = usage.pendingOrderId; releaseLegacy(); usage.applyReleases(); if (usage.releasedUses) tx.update(couponRef, { usedCount: Math.max(0, coupon.usedCount - usage.releasedUses) }); return null; }
      coupon.usedCount = Math.max(0, coupon.usedCount - (usage?.releasedUses ?? 0));
      const applyReleases = () => { releaseLegacy(); usage?.applyReleases(); if (usage?.releasedUses) tx.update(couponRef, { usedCount: coupon.usedCount }); };
      const check = checkCoupon(coupon, itemsCents, Date.now(), fulfillment);
      if (!check.ok) { reserveError = check.reason ?? "Cupón inválido"; applyReleases(); return null; }
      const bundleCheck = checkBundle(coupon, orderItems, pickupDate);
      if (!bundleCheck.ok) { reserveError = bundleCheck.reason ?? "Combo no válido"; applyReleases(); return null; }
      const discount = promotionDiscount(coupon, orderItems, deliveryFeeCents);
      try { promotionGifts = promotionGiftItems(coupon, catalogById); }
      catch (error) { reserveError = (error as Error).message; applyReleases(); return null; }
      if (!discount && !promotionGifts.length && !coupon.bundle) { reserveError = "Ese cupón no aplica a este pedido."; applyReleases(); return null; }
      releaseLegacy();
      usage?.reserve();
      promotionClaimKeys = usage?.keys ?? [];
      promotionSnapshot = coupon;
      for (const key of referralClaimKeys) tx.set(adminDb().doc(`referralRedemptions/${key}`), { couponCode: rawCoupon, referrerUid, orderId: request!.orderId, state: "reserved", createdAt: Date.now() });
      tx.update(couponRef, { usedCount: coupon.usedCount + 1 });
      if (request) tx.update(request.ref, { couponCode: rawCoupon, discountCents: discount, referralClaimKeys, referrerUid, promotionClaimKeys, promotionSnapshot, promotionGifts });
      return discount;
    });
    if (reserved === null) {
      return NextResponse.json({ error: reserveError ?? "Cupón inválido", ...(requiresAccount ? { requiresAccount: true } : {}), ...(pendingOrderId ? { pendingOrderId } : {}) }, { status: pendingOrderId ? 409 : 400 });
    }
    discountCents = reserved;
    couponCode = rawCoupon;
  }
  // Si el pedido se cae más adelante (sin stock, Stripe falla), se devuelve el uso.
  const releaseCoupon = async () => {
    if (!couponCode) return;
    try {
      if (request) {
        await adminDb().runTransaction(async tx => {
          const attempt = (await tx.get(request.ref)).data();
          if (attempt?.owner !== request.owner || attempt.response || attempt.couponCode !== couponCode) return;
          const applyPromotionRelease = await preparePromotionRelease(tx, { ...attempt, id: request.orderId });
          if (Array.isArray(attempt.referralClaimKeys) && attempt.referralClaimKeys.length) {
            const apply = await prepareReferralRelease(tx, { id: request.orderId, referralClaimKeys: attempt.referralClaimKeys, couponCode });
            apply();
          } else {
            const couponRef = adminDb().doc(`coupons/${couponCode}`);
            const coupon = await tx.get(couponRef);
            if (coupon.exists) tx.update(couponRef, { usedCount: FieldValue.increment(-1) });
          }
          applyPromotionRelease();
          tx.update(request.ref, { couponCode: null, referralClaimKeys: [], promotionClaimKeys: [] });
        });
      } else await adminDb().doc(`coupons/${couponCode}`).update({ usedCount: FieldValue.increment(-1) });
    } catch (e) {
      await notifyError("Devolver cupón de pedido fallido", e);
    }
  };

  // Gifts cannot satisfy customer purchase minima; they do count as physical
  // production and inventory once the paid cart has passed its own rules.
  orderItems.push(...promotionGifts);
  for (const gift of promotionGifts) dozens += gift.qty * catalogById[gift.productId].dozenFactor;

  totalCents = Math.max(0, itemsCents + deliveryFeeCents - discountCents);

  // ── El día: ni cerrado ni lleno ─────────────────────────────────────
  //
  // Hasta ahora sólo se miraba el cupo, y ni siquiera bien:
  //
  //  - **Un día cerrado no se comprobaba.** La tienda entera se podía cerrar,
  //    pero un día suelto no, así que si el obrador se iba el jueves la web
  //    seguía vendiendo para el jueves.
  //  - **La cuenta del cupo miraba sólo `pickupDate`.** Un pedido movido a ese
  //    día con `confirmedDate` no pesaba, y el día se sobrevendía justo cuando
  //    más lleno estaba.
  //
  // La regla vive en agenda.ts, compartida con la web del cliente, para que el
  // calendario no ofrezca un día que esta ruta va a rechazar.
  /**
   * Cuánto puede tener abierto esta persona sin pagar.
   *
   * El cupo del día ya caduca solo (ver `ocupaHorno`), pero sin este tope se
   * podía volver a llenarlo en bucle: pedir, esperar a que caduque, pedir otra
   * vez. Doce docenas es más de lo que encarga un cliente de verdad sin pagar.
   */
  {
    const abiertos = await adminDb()
      .collection("orders")
      .where("userId", "==", decoded.uid)
      .where("status", "==", 0)
      .get();
    const yaAbiertas = docenasSinPagar(abiertos.docs.map((d) => d.data() as PedidoDelDia));
    if (yaAbiertas + dozens > MAX_DOCENAS_SIN_PAGAR) {
      await releaseCoupon();
      return NextResponse.json(
        {
          error: `Tienes ${yaAbiertas} docenas pedidas y sin pagar. Paga o cancela alguna antes de encargar más.`,
        },
        { status: 409 }
      );
    }
  }

  if (pickupDate) {
    const cfgAgenda = {
      blockedDates: normalizarBloqueadas(cfg.blockedDates),
      maxDozensPerDay: Number(cfg.maxDozensPerDay) || 0,
    };
    const bloqueo = await bloqueoDeFechaConDb(pickupDate, dozens, cfgAgenda);
    if (bloqueo) {
      await releaseCoupon();
      return NextResponse.json({ error: bloqueo }, { status: 409 });
    }
  }

  // Delivery orders RESERVE without charging: the customer pays only after the
  // obrador confirms the date (via /api/orders/pay). Pickup pays upfront as before.
  // A fully-discounted (0-total) order skips the online charge entirely.
  const chargeUpfront = fulfillment === "pickup" && ONLINE_METHODS.includes(paymentMethod) && totalCents > 0;
  const isOnline = chargeUpfront;

  // Optional card surcharge (config/store.cardFeePct, 0 = off) on upfront
  // online charges. Included in totalCents; itemized as cardFeeCents.
  const cardFeeCents = chargeUpfront ? cardFeeFor(totalCents, Number(cfg.cardFeePct) || 0) : 0;
  totalCents += cardFeeCents;
  let orderNum: string;
  let customerLocale: "es" | "en";
  let funnelSessionId: string | null = null;
  let customerName = decoded.name ?? decoded.email ?? "Cliente";
  let customerEmail = decoded.email ?? "";
  try {
    orderNum = await requestOrderNumber(request, nextOrderNum);
    const profile = (await adminDb().doc(`users/${decoded.uid}`).get()).data();
    customerLocale = normalizeLocale(body.locale) ?? normalizeLocale(profile?.locale) ?? "es";
    if (process.env.VERCEL_ENV === "production" && profile?.role === "customer" && validFunnelId(visitId)) funnelSessionId = visitId;
    if (typeof profile?.name === "string" && profile.name.trim()) customerName = profile.name.trim();
    if (decoded.guest === true) {
      if (!profile?.guest || profile.role !== "customer" || !profile.guestContactEmail) throw new Error("Sesión de invitado inválida");
      customerName = profile.name; customerEmail = profile.guestContactEmail;
    }
  } catch (e) {
    if (e instanceof OrderRequestConflict) throw e;
    await releaseCoupon();
    await notifyError("Preparar pedido", e);
    return NextResponse.json({ error: "No se pudo preparar el pedido. Inténtalo de nuevo." }, { status: 503 });
  }
  // Guest contact is authoritative only after the server profile check above.
  // Cap by recipient across guest sessions so recovery mail cannot be flooded.
  if (decoded.guest === true) {
    const contactLimit = await rateLimit(`guest-order-mail:${guestHash(customerEmail.toLowerCase())}`, 6, 3_600_000);
    if (!contactLimit.ok) {
      await releaseCoupon();
      return tooManyRequests(contactLimit.retryAfterSec);
    }
  }
  const orderRef = request ? adminDb().doc(`orders/${request.orderId}`) : adminDb().collection("orders").doc();

  const orderData = {
    orderNum,
    userId: decoded.uid,
    ...(funnelSessionId ? { funnelSessionId } : {}),
    locale: customerLocale,
    customerName,
    customerEmail,
    customerConfirmationEmailAllowed: decoded.email_verified === true || decoded.guest === true,
    guest: decoded.guest === true,
    items: orderItems,
    status: 0,
    fulfillment,
    pickupDate: pickupDate ?? null, // preferred date (final date coordinated by hand)
    confirmedDate: null as string | null,
    timeSlot,
    ...(fulfillment === "delivery" ? { deliveryWindowStart: schedule.deliveryWindowStart, deliveryWindowEnd: schedule.deliveryWindowEnd } : {}),
    confirmedTimeSlot: null as TimeSlot | null,
    dateConfirmedAt: null as number | null,
    address,
    customerPhone,
    smsConsent,
    whatsappConsent,
    notificationChannel,
    whatsappAutomationEpoch: notificationChannel === "whatsapp" ? whatsappAutomationEpoch() : null,
    deliveryFeeCents,
    cardFeeCents,
    couponCode,
    referralClaimKeys,
    referrerUid,
    ...(promotionSnapshot ? { promotionVersion: 1, promotionSnapshot } : {}),
    promotionClaimKeys,
    discountCents,
    totalCents,
    dozens: Math.round(dozens * 100) / 100,
    paymentMethod,
    ...(body.checkoutMode === "zelle-link" ? { checkoutMode: "zelle-link" as const } : {}),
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
        description: `Not a Croissant ${orderNum}`,
      }, request ? { idempotencyKey: `checkout:${orderRef.id}` } : undefined);
      orderData.stripePaymentIntentId = intent.id;
      clientSecret = intent.client_secret;
    } catch (e) {
      await releaseCoupon();
      await notifyError("Crear pedido (Stripe PaymentIntent)", e);
      const err = e as { code?: string; type?: string; message?: string };
      const detail = err.message || err.code || err.type || null;
      return NextResponse.json({ error: "No se pudo iniciar el pago", detail }, { status: 502 });
    }
  }

  try {
    Object.assign(orderData, await saveReservedOrder(orderRef, orderData, request ? { request, response: { orderId: orderRef.id, orderNum, totalCents, clientSecret, requiresPayment: isOnline } } : undefined));
  } catch (e) {
    // A timeout is ambiguous: re-read before releasing stock/coupon or canceling
    // Stripe. The successful commit may already be durable.
    const persisted = await orderRef.get();
    if (persisted.exists && request) {
      const saved = (await request.ref.get()).data();
      if (saved?.response) {
        await ensureOrderRecoveryEmail(orderRef.id, decoded.uid);
        return NextResponse.json(saved.response);
      }
      throw e;
    }
    if (e instanceof OrderRequestConflict) throw e;
    const failure = NextResponse.json({ error: e instanceof OrderReservationError ? e.message : "No se pudo guardar el pedido. Inténtalo de nuevo." }, { status: e instanceof OrderReservationError ? 409 : 503 });
    // A rejected reservation must leave neither stock changes nor a payable
    // Stripe intent behind. The client secret has not been returned yet.
    await releaseCoupon();
    // Seal this failed attempt before canceling its shared Stripe intent. An
    // expired worker must never cancel the intent a successor is about to use.
    const ownsFailure = request ? await finishOrderRequest(request, failure) : true;
    if (orderData.stripePaymentIntentId && ownsFailure) {
      try {
        await stripe.paymentIntents.cancel(orderData.stripePaymentIntentId);
      } catch (cancelError) {
        await notifyError("Cancelar cobro de pedido no guardado", cancelError);
      }
    }
    if (!(e instanceof OrderReservationError)) await notifyError("Guardar pedido", e);
    return failure;
  }

  await recordOrderFunnel(orderRef.id, "order");

  // Si el cliente pidió a domicilio, la entrega entra en el calendario. Sin
  // esperarlo: un pedido no puede tardar más porque Google esté lento.
  sincronizarEntregaEnSegundoPlano({ id: orderRef.id, ...orderData } as never);

  // (El uso del cupón ya quedó reservado más arriba, en transacción.)

  // Verified accounts and validated, recipient-rate-limited guest purchases
  // receive recovery mail. Unverified regular accounts remain excluded.
  await ensureOrderRecoveryEmail(orderRef.id, decoded.uid);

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
    timeSlot,
    isZellePending: !isReservation && paymentMethod === "zelle",
    reservation: isReservation,
  });
  for (const to of await destinatariosDeAvisos()) await sendEmail({ orderId: orderRef.id, to, ...adminMail });

  // Push to the obrador's phone(s).
  await sendAdminPush(
    isReservation ? `Reserva para coordinar ${orderNum}` : paymentMethod === "zelle" ? `Zelle sin comprobante ${orderNum}` : `Nuevo pedido ${orderNum}`,
    `${orderData.customerName} · ${(totalCents / 100).toFixed(2)}${isReservation ? " · confirmar fecha" : paymentMethod === "zelle" ? " · pendiente de acción del cliente; no preparar" : ""}`,
    { url: `/app/admin?s=pedidos&q=${encodeURIComponent(orderNum)}`, type: "order", tag: orderRef.id }
  );

  return NextResponse.json({
    orderId: orderRef.id,
    orderNum,
    totalCents,
    clientSecret,
    requiresPayment: isOnline,
  });
}




