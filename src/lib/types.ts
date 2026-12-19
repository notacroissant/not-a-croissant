// ── Domain types (mirror the Firestore data model in HANDOFF.md) ──

export type ProductUnit = "dozen" | "unit";

export interface Product {
  id: string; // 'cf' | 'cz' | 'dl' | 'jq' | 'cp'
  slug: string;
  emoji: string;
  nameEs: string;
  nameEn: string;
  sub: string; // price description shown under the name
  priceCents: number; // price per `unit`
  unit: ProductUnit;
  /** How many dozens one qty-unit represents (dozen=1, single unit=1/12). Used for the obrador batch count. */
  dozenFactor: number;
  active: boolean;
  sortOrder: number;
  /** Optional product photo URL (falls back to the emoji placeholder when null). */
  imageUrl?: string | null;
  /** Units left for sale; null/undefined = unlimited. 0 = sold out ("Agotado"). */
  stock?: number | null;
  /** For unit-priced products: price of a FULL dozen (12u), when cheaper than
   *  12× the unit price (e.g. rellenas $4/u but $42/dozen). null = no dozen deal. */
  dozenPriceCents?: number | null;
  /** For dozen-priced products: price of HALF a dozen (6u). Setting it is what
   *  enables the "½ docena" option in the shop; null = only whole dozens. */
  halfDozenPriceCents?: number | null;
  /** Smallest amount a CUSTOMER may order. Some things aren't worth making one
   *  of — the pastry cream is made from scratch, so it goes in threes. Absent
   *  or ≤1 means no minimum. The obrador is exempt (manual orders skip it). */
  minQty?: number | null;
  /**
   * Precio MAYORISTA para la unidad de venta del producto (la docena en las
   * clásicas, una medialuna en las rellenas). null/ausente = este producto no
   * tiene precio mayorista y al por mayor se cobra el de siempre.
   *
   * Vive aquí y no en una tabla aparte porque es lo mismo que `priceCents`
   * contado para otro cliente: la caja de al lado en la misma ficha, que es
   * donde el dueño va a buscarlo.
   */
  wholesalePriceCents?: number | null;
  /** El equivalente mayorista de `dozenPriceCents` (productos por unidad). */
  wholesaleDozenPriceCents?: number | null;
}

import type { TimeSlot } from './serviceSchedule';

export type Fulfillment = "pickup" | "delivery";

export type PaymentMethod = "card" | "apple" | "google" | "zelle" | "cash" | "other";

export type PaymentStatus = "pending" | "paid" | "refunded" | "failed";

/**
 * 0 received → 1 baking → 2 ready → 3 out-for-delivery → 4 delivered.
 * Pickup orders skip 3 (ready → delivered/picked-up).
 */
export type OrderStatus = 0 | 1 | 2 | 3 | 4;

/** Structured delivery address, captured at checkout when fulfillment = delivery. */
export interface DeliveryAddress {
  line1: string; // street + number
  line2: string | null; // apt / floor / buzzer
  city: string;
  zip: string;
  instructions: string | null; // "timbre roto, llamar al llegar"
  lat: number | null; // from Places autocomplete — used as the live-map destination
  lng: number | null;
}

/** A driver's live position for an in-transit order (Firestore `driverLocations/{orderId}`). */
export interface DriverLocation {
  orderId: string;
  lat: number;
  lng: number;
  updatedAt: number; // epoch ms
  active: boolean;
}

export interface OrderItem {
  productId: string;
  name: string;
  emoji: string;
  unit: ProductUnit;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
  /** Server-awarded gift. qty keeps the catalog's stock unit; giftUnits is the physical quantity. */
  promotionGift?: boolean;
  giftUnits?: number;
}

/** One durable operation owns an order's refund balance until it is settled.
 * An uncertain Stripe response must keep this identity for a safe retry. */
export interface OrderRefundOperation {
  id: string;
  kind: "refund" | "cancel";
  /** Customer-facing reason reserved with a cancellation, stable across retries. */
  cancellationReason?: string;
  source: "stripe" | "external";
  paymentIntentId: string | null;
  stripeKey: string;
  amountCents: number;
  requestAmountCents: number | null;
  refundedBeforeCents: number;
  chargedCents: number;
  createdAt: number;
  status: "pending" | "review" | "completed";
  stripeRefundId?: string | null;
  error?: string | null;
  completedAt?: number;
}

export interface Order {
  /** Share of one confirmed payment for a chosen number of weekly deliveries. */
  prepaidPlan?: import("./prepaidPlan").PrepaidPlanAllocation;
  id: string;
  orderNum: string; // e.g. "#0042"
  userId: string;
  /** Exact staff assignment for delivery access; never user-writable. */
  assignedDriverUid?: string | null;
  driverAssignedAt?: number | null;
  driverAssignedBy?: string | null;
  customerName: string;
  customerEmail: string;
  /** Private-link customer details for orders originally entered by staff. */
  manualCustomerDetailsAt?: number | null;
  manualCustomerNote?: string | null;
  /** Submitted address is held for staff review; it never silently changes the delivery route. */
  manualCustomerAddressPending?: {
    line1: string; line2: string | null; city: string; zip: string; instructions: string | null;
  } | null;
  manualCustomerAddressSubmittedAt?: number | null;
  manualCustomerAddressReviewedAt?: number | null;
  items: OrderItem[];
  promotionVersion?: number;
  promotionSnapshot?: Coupon;
  promotionClaimKeys?: string[];
  status: OrderStatus;
  fulfillment: Fulfillment;
  pickupDate: string | null; // customer's PREFERRED date (yyyy-mm-dd)
  /** Final date confirmed by the obrador (yyyy-mm-dd), or null while "a coordinar". */
  confirmedDate: string | null;
  /** Requested time of day, updated when the team agrees a different slot. */
  timeSlot?: TimeSlot | null;
  confirmedTimeSlot?: TimeSlot | null;
  /** Staff agreed this delivery outside the public delivery calendar. */
  deliveryException?: boolean;
  /** Staff explicitly authorized an address outside the public borough coverage. */
  deliveryAreaException?: boolean;
  /** The window agreed when this order was created; later settings do not change it. */
  deliveryWindowStart?: string;
  deliveryWindowEnd?: string;
  /** When the obrador confirmed the date (epoch ms). */
  dateConfirmedAt: number | null;
  address: DeliveryAddress | null; // set when fulfillment = delivery
  customerPhone: string | null; // for the driver to call
  smsConsent?: import("./smsConsent").OrderSmsConsent | null;
  whatsappConsent?: import("./whatsappConsent").OrderWhatsappConsent | null;
  notificationChannel?: "none" | "sms" | "whatsapp";
  whatsappAutomationEpoch?: number | null;
  whatsappQueuedEvents?: Record<string, boolean>;
  whatsappBankVerifiedAt?: number | null;
  /** "manual" = created by the obrador (IG / word of mouth); "app" = customer order. */
  source?: "app" | "manual";
  /** Public order form restricted to Zelle, including payment after delivery approval. */
  checkoutMode?: "zelle-link";
  /** Receipt-based order confirmation; paymentStatus remains pending until bank verification. */
  zelleOrderConfirmedAt?: number | null;
  zelleOrderConfirmedSignature?: string | null;
  zelleOrderNotifiedSignature?: string | null;
  /** True when this order was auto-created from the customer's weekly subscription. */
  subscription?: boolean;
  /**
   * Este pedido va a precio MAYORISTA. La marca vive en el pedido y no en el
   * cliente a propósito: así un pedido viejo conserva lo que de verdad fue
   * aunque el cliente deje de ser mayorista, y al editarlo se vuelve a
   * calcular con la lista correcta.
   */
  wholesale?: boolean;
  paymentTerms?: import("./paymentTerms").PaymentTerms | null;
  paymentDueDate?: string | null;
  stripeInvoiceDueDate?: string | null;
  invoicePaidCents?: number | null;
  /** Customer's language at order time — used to send emails in their language. */
  locale?: "es" | "en";
  /** Flat delivery fee applied to this order in cents (0 for pickup). Included in totalCents. */
  deliveryFeeCents: number;
  /** Card-processing surcharge in cents (0/absent = none). Included in totalCents. */
  cardFeeCents?: number;
  totalCents: number;
  dozens: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  stripePaymentIntentId: string | null;
  /** What Stripe actually kept on this charge (from the balance transaction).
   *  Absent for offline payments or when the webhook couldn't read it — the
   *  panel falls back to the 2.9% + 30¢ estimate. */
  stripeFeeCents?: number | null;
  /** URL of the Zelle receipt photo the customer uploaded (offline payment proof). */
  /**
   * Lo que dice el comprobante, leído de la imagen. Ver comprobante.ts.
   *
   * Es un AVISO, no un estado del pago: que el monto coincida no marca nada
   * como pagado, y que no coincida no impide cobrarlo. Una captura se edita en
   * treinta segundos; lo único que confirma un Zelle es la cuenta de Zelle.
   */
  /**
   * La propina: lo que el cliente pagó de MÁS y el obrador decidió quedarse.
   *
   * Va aparte de `totalCents` a propósito. El pedido sigue costando lo que
   * cuesta —editarlo, reembolsarlo o facturarlo no debe tocar la propina— y lo
   * único que la suma es la cuenta de ingresos. Metiéndola en el total, la
   * primera edición del pedido la borraría sin que nadie se enterara.
   */
  tipCents?: number | null;
  /** Manual corrections, including zero, take precedence over receipt automation. */
  tipSource?: "manual" | "zelle-receipt" | null;
  zelleProofRevision?: string | null;
  zelleProofSha256?: string | null;
  zelleProofTipReview?: boolean;
  zelleProofReviewVersion?: number;
  zelleProofWarnings?: ("duplicate" | "pending" | "failed" | "unclear" | "recipient" | "reference" | "order-code" | "date" | "availability")[];
  zelleProofAmountCents?: number | null;
  zelleProofCheck?: "coincide" | "de-mas" | "no-coincide" | "ilegible" | "sin-revisar" | null;
  zelleProofUrl: string | null;
  /** When the customer marked the Zelle payment as sent (epoch ms). */
  zelleMarkedSentAt: number | null;
  /** When the automatic "complete your payment" reminder was sent (once). */
  paymentReminderAt?: number | null;
  /** Discount code applied to this order (uppercase), or null. */
  couponCode?: string | null;
  /** Server-owned welcome reservation; it is consumed by confirmed payment. */
  referralClaimKeys?: string[];
  referrerUid?: string | null;
  /** Discount applied in cents (already subtracted from totalCents), or 0. */
  discountCents?: number;
  /** Internal note written by the obrador (not shown to the customer). */
  adminNote: string | null;
  /** Total refunded so far in cents (partial or full). paymentStatus flips to
   *  "refunded" only when this reaches `chargedCents ?? totalCents`. */
  refundedCents?: number;
  /** Monotonic refund attempt identity; never rolled back when a request fails. */
  refundAttemptSequence?: number;
  refundOperation?: OrderRefundOperation | null;
  /**
   * Lo que de verdad se le cobró al cliente, cuando ya NO coincide con
   * `totalCents` — es decir, cuando el pedido se editó después de pagarse.
   *
   * Existe porque editar reescribe `totalCents`, y sin esto "lo que el cliente
   * tiene puesto" se calculaba como `totalCents − refundedCents`, que después
   * de una edición con devolución descontaba la diferencia dos veces. Se anota
   * una sola vez, en la primera edición de un pedido pagado, y ya no se mueve:
   * es el techo de lo reembolsable.
   */
  chargedCents?: number;
  /**
   * Diferencia por cobrar en centavos: el pedido creció después de pagarse y
   * esto es lo que falta. Es un valor ABSOLUTO, no un acumulado — cada edición
   * lo recalcula entero. La aplicación nunca lo cobra sola.
   */
  balanceDueCents?: number;
  /** Por qué se hizo el descuento de este pedido ("se retrasó la horneada"). */
  discountReason?: string | null;
  /** Cuándo se editó el pedido por última vez desde el panel (epoch ms). */
  editedAt?: number | null;
  /** Cuándo se corrigió a mano el estado o el método de pago (epoch ms). */
  paymentEditedAt?: number | null;
  /** Actual payment time (epoch ms). Never inferred from order creation. */
  paidAt?: number | null;
  paidAtSource?: "stripe" | "manual" | null;
  paymentDateCheckedAt?: number | null;
  /** Cuándo se fijó el estado del pedido a mano desde el panel (epoch ms). */
  statusEditedAt?: number | null;
  deliveryPhotoAt?: number | null;
  /**
   * La factura de Stripe de este pedido, cuando se le mandó una.
   *
   * La factura es de Stripe, no nuestra: el correo, la página de pago, el PDF
   * y los recordatorios los pone Stripe con los ajustes de la cuenta. Lo que
   * guardamos aquí es sólo el hilo para volver a encontrarla y saber en qué
   * quedó, sin tener que entrar al panel de Stripe a mirar.
   */
  stripeInvoiceId?: string | null;
  /** El enlace a la factura alojada en Stripe (lo que ve el cliente). */
  stripeInvoiceUrl?: string | null;
  /** Su estado en Stripe: draft, open (enviada, sin pagar), paid, void, uncollectible. */
  stripeInvoiceStatus?: string | null;
  /** Cuándo se le mandó (epoch ms). */
  stripeInvoiceSentAt?: number | null;
  /** Last successful direct Stripe lookup and its request start, for ordering concurrent reads. */
  stripeInvoiceCheckedAt?: number | null;
  stripeInvoiceSyncStartedAt?: number | null;
  /** A paid invoice that cannot safely settle this order automatically. */
  stripeInvoiceSyncReview?: string | null;
  /** Actual settlement source, verified from Stripe invoice payments; never inferred from the chosen method. */
  stripeInvoicePaymentSource?: "stripe" | "external" | "unknown" | null;
  /** The single successful intent allocated to this invoice, when it can be refunded automatically. */
  stripeInvoicePaymentIntentId?: string | null;
  /**
   * El cliente de Stripe al que se le facturó. Se guarda para volver a usar EL
   * MISMO la próxima vez: sin esto, cada pedido crearía un cliente nuevo y el
   * historial del negocio en Stripe quedaría partido en pedazos.
   */
  stripeCustomerId?: string | null;
  /** When the order was cancelled by the obrador (epoch ms), or null. */
  cancelledAt: number | null;
  /** Explanation shown to the customer, separate from private admin notes. */
  cancellationReason?: string | null;
  notes: string | null;
  createdAt: number; // epoch ms
}

/** Discount coupon (admin → Tienda › Promos). Doc id = code (uppercase). */
export type CouponType = "percent" | "fixed" | "shipping" | "none";

export interface CouponGift {
  productId: string;
  /** Physical pieces, including products sold by the dozen. */
  units: number;
}

export interface Coupon {
  /** Internal campaign label for reporting. */
  partner?: string;
  startsAt?: number | null;
  code: string; // uppercase, unique (doc id)
  type: CouponType; // percent = % off items; fixed = $ off; shipping = free delivery
  value: number; // percent: 1-100; fixed: cents; shipping: ignored
  active: boolean;
  /** Minimum order (items subtotal) in cents required to use it, or 0. */
  minCents: number;
  /** Expiry as epoch ms, or null for no expiry. */
  expiresAt: number | null;
  /** Max total redemptions, or 0 for unlimited. */
  usageLimit: number;
  /** How many times it's been redeemed. */
  usedCount: number;
  createdAt: number;
  /** Additional benefits and conditions. Absent fields retain legacy coupon behavior. */
  freeShipping?: boolean;
  gifts?: CouponGift[];
  requireAccount?: boolean;
  firstPurchaseOnly?: boolean;
  /** Only gifts require first-purchase eligibility; monetary benefits remain repeatable. */
  giftsFirstPurchaseOnly?: boolean;
  perCustomerLimit?: number;
  maxDiscountCents?: number;
  discountProductIds?: string[];
  fulfillment?: "any" | "pickup" | "delivery";
  /** Fixed-price combo: only exact matching paid items and service date qualify. */
  bundle?: { priceCents: number; deliveryDate: string; classicProductId: string; filledProductIds: string[] };
}

/** A business expense logged by the obrador (Administración → Gastos). */
export interface Expense {
  id: string;
  amountCents: number;
  category: string;
  note: string | null;
  date: string; // yyyy-mm-dd
  /** URL of the uploaded invoice/receipt (image or PDF), or null. */
  receiptUrl?: string | null;
  createdAt: number;
}

/**
 * Who someone is on the team. Only ever written server-side (Admin SDK) — the
 * Firestore rules make the field immutable from the client.
 *  - customer: everybody by default.
 *  - driver:   the delivery panel only.
 *  - editor:   catalog content and announcements. No orders, customers, money
 *              — and no prices, which stay with the admin.
 *  - admin:    everything, and can drive.
 */
export type UserRole = "customer" | "driver" | "editor" | "admin" | "kitchen";

/** Roles that get into the admin panel at all (each sees a different slice). */
export const PANEL_ROLES: UserRole[] = ["admin", "editor"];

export interface UserProfile {
  guest?: boolean;
  guestContactEmail?: string;
  uid: string;
  name: string;
  email: string;
  phone: string | null;
  defaultPickup: string | null;
  /** Saved delivery address, used to pre-fill the delivery checkout. */
  address: DeliveryAddress | null;
  notifyBatches: boolean;
  /** Preferred UI language. Absent = fall back to browser/default. */
  locale?: "es" | "en";
  role: UserRole;
  createdAt: number;
}

