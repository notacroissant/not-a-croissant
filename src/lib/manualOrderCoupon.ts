import type { Coupon, OrderItem } from "./types";
import { checkBundle, checkCoupon, promotionDiscount, promotionNeedsAccount } from "./coupon";

export interface ManualCouponQuote {
  valid: boolean;
  discountCents: number;
  reason?: string;
}

/**
 * Strict shared rules for admin-created orders and their read-only preview.
 * Customer-specific, gift, referral and capped promotions must use the normal
 * customer checkout; a manual order has no verified customer identity or
 * reservation/release lifecycle for those entitlements.
 */
export function quoteManualCoupon(args: {
  coupon: Coupon;
  referrerUid?: unknown;
  items: OrderItem[];
  itemsCents: number;
  deliveryFeeCents: number;
  fulfillment: "pickup" | "delivery";
  date: string;
  wholesale: boolean;
  prepaid: boolean;
  now?: number;
}): ManualCouponQuote {
  const { coupon, referrerUid, items, itemsCents, deliveryFeeCents, fulfillment, date, wholesale, prepaid } = args;
  const reject = (reason: string): ManualCouponQuote => ({ valid: false, discountCents: 0, reason });
  if (wholesale) return reject("Los cupones no se combinan con los precios mayoristas.");
  if (prepaid) return reject("Los cupones se aplican a pedidos individuales, no a suscripciones prepagadas.");
  if (promotionNeedsAccount(coupon, referrerUid) || typeof referrerUid === "string" && !!referrerUid)
    return reject("Este cupón necesita verificar al cliente. Envíale el enlace de la promoción para que lo use en la tienda.");
  if (coupon.gifts?.length) return reject("Este cupón incluye regalos. Debe aplicarlo el cliente en la tienda.");
  if (coupon.usageLimit > 0) return reject("Este cupón tiene usos limitados. Para respetar su disponibilidad, debe aplicarlo el cliente en la tienda.");
  // The bakery may prepare the Thanksgiving combo for pickup on the same
  // event date. This manual-order exception does not change the public coupon
  // settings or allow pickup with unrelated delivery-only promotions.
  const thanksgivingPickup = coupon.code === "THANKSNOT35" && !!coupon.bundle && fulfillment === "pickup";
  const check = checkCoupon(coupon, itemsCents, args.now ?? Date.now(),
    thanksgivingPickup ? "delivery" : fulfillment);
  if (!check.ok) return reject(check.reason || "La promoción no está disponible.");
  const bundle = checkBundle(coupon, items, date);
  if (!bundle.ok) return reject(bundle.reason || "El carrito no cumple los requisitos del combo.");
  const discountCents = promotionDiscount(coupon, items, deliveryFeeCents);
  if (!Number.isSafeInteger(discountCents) || discountCents < 0 || discountCents > itemsCents + deliveryFeeCents)
    return reject("No pudimos calcular el descuento de esta promoción.");
  if (discountCents === 0 && !coupon.bundle) return reject("Este cupón no aplica a este pedido.");
  return { valid: true, discountCents };
}
