import type { Product, ProductUnit, OrderStatus, Fulfillment } from "./types";
import type { Locale } from "./i18n";
import { fmtCentsShort } from "./money";

/**
 * Canonical catalog (source of truth = the prototype `Portal Cliente.dc.html`).
 * Prices in cents. Used to seed Firestore `products` and as a client-side fallback.
 * Server-side order totals are ALWAYS recomputed from these prices — never trusted
 * from the client.
 */
export const CATALOG: Product[] = [
  {
    id: "cf",
    slug: "clasicas-fresh",
    emoji: "🥐",
    nameEs: "Clásicas fresh",
    nameEn: "Classic fresh",
    sub: "",
    priceCents: 3000,
    halfDozenPriceCents: 1500,
    unit: "dozen",
    dozenFactor: 1,
    active: true,
    sortOrder: 0,
  },
  {
    id: "cz",
    slug: "clasicas-frozen",
    emoji: "❄️",
    nameEs: "Clásicas frozen",
    nameEn: "Classic frozen",
    sub: "",
    priceCents: 3000,
    halfDozenPriceCents: 1500,
    unit: "dozen",
    dozenFactor: 1,
    active: true,
    sortOrder: 1,
  },
  {
    id: "dl",
    slug: "rellenas-dulce-de-leche",
    emoji: "🍫",
    nameEs: "Rellenas dulce de leche",
    nameEn: "Dulce de leche filled",
    sub: "",
    priceCents: 475,
    dozenPriceCents: 5000,
    unit: "unit",
    dozenFactor: 1 / 12,
    active: true,
    sortOrder: 2,
  },
  {
    id: "jq",
    slug: "rellenas-jamon-queso",
    imageUrl: "/products/ham-cheese-medialunas.jpg",
    emoji: "🧀",
    nameEs: "Rellenas jamón & queso",
    nameEn: "Ham & cheese filled",
    sub: "",
    priceCents: 475,
    dozenPriceCents: 5000,
    unit: "unit",
    dozenFactor: 1 / 12,
    active: true,
    sortOrder: 3,
  },
  {
    // The pastry cream is made from scratch, so making it for a single
    // medialuna isn't worth it — hence the minimum of three.
    id: "cp",
    slug: "rellenas-crema-pastelera",
    emoji: "🍮",
    nameEs: "Rellenas crema pastelera",
    nameEn: "Pastry cream filled",
    sub: "",
    priceCents: 475,
    dozenPriceCents: 5000,
    minQty: 3,
    unit: "unit",
    dozenFactor: 1 / 12,
    active: true,
    sortOrder: 4,
  },
];

/**
 * The price blurb shown under a product name ("$30 la docena", "$4.75 la unidad
 * · $50 la docena"). Built FROM the numbers on purpose: the hand-written `sub`
 * that used to live on each product had to be remembered every time a price
 * changed, and that is exactly how the landing ended up advertising last
 * season's prices. The admin can still override `sub` to say something else.
 */
export function priceLabel(p: Product, locale: Locale = "es"): string {
  if (p.sub) return p.sub; // admin override wins
  const en = locale === "en";
  const dozen = en ? "dozen" : "docena";
  if (p.unit === "dozen") {
    const parts = [`${fmtCentsShort(p.priceCents)} / ${dozen}`];
    if (typeof p.halfDozenPriceCents === "number" && p.halfDozenPriceCents > 0) {
      parts.push(`½ ${dozen} ${fmtCentsShort(p.halfDozenPriceCents)}`);
    }
    return parts.join(" · ");
  }
  const unit = en ? "each" : "unidad";
  const min = minQtyOf(p);
  const parts = [min > 1
    ? `${min} ${en ? "for" : "por"} ${fmtCentsShort(lineTotalCents(p, min))}`
    : `${fmtCentsShort(p.priceCents)} / ${unit}`];
  if (typeof p.dozenPriceCents === "number" && p.dozenPriceCents > 0) {
    parts.push(`${fmtCentsShort(p.dozenPriceCents)} / ${dozen}`);
  }
  return parts.join(" · ");
}

/** The product's name in the reader's language (falls back to Spanish). */
export function productName(p: Product, locale: Locale = "es"): string {
  const name = locale === "en" ? p.nameEn || p.nameEs : p.nameEs;
  if (p.id === "cz" && /^(clásicas|classic) frozen$/i.test(name)) {
    return locale === "es" ? "Clásicas congeladas" : "Frozen classics";
  }
  return name;
}

/** Translate standard order lines while retaining names of custom products. */
export function orderItemName(item: { productId?: string; name: string }, locale: Locale): string {
  if (locale === "es") return item.name;
  const product = CATALOG.find(p => p.id === item.productId)
    ?? CATALOG.find(p => p.nameEs === item.name || p.nameEn === item.name || (p.id === "cf" && item.name === "Clásicas"));
  return product?.nameEn || item.name;
}

/** One line for a menu: "🥐 Clásicas fresh — $30 / docena · ½ docena $15". */
export function menuLine(p: Product, locale: Locale = "es"): string {
  return `${p.emoji} ${productName(p, locale)} — ${priceLabel(p, locale)}`;
}

/**
 * The smallest amount this product can be sold in at all — half a dozen when the
 * owner priced the half, one unit otherwise. This is the FLOOR, independent of
 * any minimum the owner sets on top.
 */
export function smallestStep(p: Product): number {
  return allowsHalfDozen(p) ? 0.5 : 1;
}

/**
 * Smallest amount a customer may order of this product.
 *
 * Defaults to `smallestStep` — NOT to 1. A dozen product priced by the half can
 * be bought by the half, and defaulting to 1 here silently rounded every ½ up to
 * a full dozen, which quietly killed the half-dozen feature.
 *
 * An explicit `minQty` raises it: on clásicas, "½ doc" means half a dozen is a
 * complete sale on its own, "1 doc" takes the half off the shelf entirely, "2"
 * means two dozen minimum.
 */
export function minQtyOf(p: Product): number {
  const floor = smallestStep(p);
  const raw = typeof p.minQty === "number" ? p.minQty : 0;
  if (!Number.isFinite(raw) || raw <= 0) return floor;
  // Snap the owner's number to something the product can actually be sold in.
  const snapped = allowsHalfDozen(p) ? Math.round(raw * 2) / 2 : Math.floor(raw);
  return Math.max(snapped, floor);
}

/**
 * La regla de venta de un producto, dicha en una frase.
 *
 * Existe por un fallo de verdad: el campo "Mínimo" de la ficha llevaba un
 * marcador de posición gris con un "½" dentro. Vacío se lee EXACTAMENTE igual
 * que puesto, así que el obrador leía "mínimo media docena", y la tienda
 * mientras tanto le decía al cliente que media docena sola no se podía. Los dos
 * tenían razón: el campo estaba vacío, y vacío significa otra cosa.
 *
 * Un número no puede explicarse solo cuando decide una política. Esta frase sí.
 */
export function reglaDeVenta(p: Product): string {
  const min = typeof p.minQty === "number" && p.minQty > 0 ? p.minQty : null;
  if (p.unit !== "dozen") {
    return min ? `Mínimo ${fmtQtyCorta(min)} por pedido.` : "Sin mínimo: se puede pedir de a uno.";
  }
  if (!allowsHalfDozen(p)) {
    return min && min > 1
      ? `Sólo docenas enteras, mínimo ${fmtQtyCorta(min)}. Para vender media, ponle precio a la ½ docena.`
      : "Sólo docenas enteras. Para vender media, ponle precio a la ½ docena.";
  }
  if (min && min >= 1) return `Mínimo ${fmtQtyCorta(min)}: la tienda no ofrece la ½.`;
  if (classicHalf(p)) return "La media docena se vende sola para retiro. El reparto requiere 12 medialunas en total.";
  if (min && min <= 0.5) return "La media docena se vende sola.";
  return "Se puede elegir ½, pero el pedido tiene que sumar una docena entre productos. Escribe ½ en Mínimo para que la media se venda sola.";
}

/** "½", "1½", "3" — cantidades como las escribe una persona. */
function fmtQtyCorta(q: number): string {
  const entero = Math.floor(q);
  const mitad = q - entero >= 0.5;
  if (entero === 0) return "½";
  return `${entero}${mitad ? "½" : ""}`;
}

/**
 * Whether a lone half dozen of this product is a complete sale. True only when
 * the owner explicitly set the minimum to half a dozen — saying "the smallest I
 * sell is half" is the same as saying "half on its own is fine". Everything else
 * still has to add up to a full dozen across the order.
 */
export function soloHalfOk(p: Product): boolean {
  return allowsHalfDozen(p) && typeof p.minQty === "number" && p.minQty > 0 && p.minQty <= 0.5;
}

function classicHalf(p: Product): boolean {
  return (p.id === "cf" || p.id === "cz") && minQtyOf(p) === 0.5;
}

// One-time retail orders can start with six classics. Checkout and the API
// independently enforce the combined delivery minimum for every variety.
export function storefrontHalfOk(p: Product): boolean {
  return classicHalf(p) || soloHalfOk(p);
}

export function halfHintKey(p: Product) {
  if (classicHalf(p)) return "shop.pickupHalfHint";
  return halfNeedsMix(p) ? "shop.halfHint" : null;
}

/** Show a mix-and-match note only when six can actually be selected and
 * the half-dozen rule requires more items in the basket. */
export function halfNeedsMix(p: Product): boolean {
  return minQtyOf(p) === 0.5 && !storefrontHalfOk(p);
}

/**
 * Line total for `qty` of a product. Single source of truth for pricing — used
 * by the cart, checkout, order APIs and the subscription cron. Two special cases:
 *  - UNIT products with a per-dozen deal: full dozens at dozenPriceCents, the
 *    rest at unit price (e.g. 14 rellenas = 1×$42 + 2×$4).
 *  - DOZEN products bought in halves (qty like 0.5 / 1.5): the whole dozens go at
 *    priceCents and the ½ at its own halfDozenPriceCents (which the owner sets —
 *    it is NOT assumed to be half the dozen). Falls back to half the dozen price
 *    only if no half price was configured.
 */
export function lineTotalCents(p: Product, qty: number): number {
  if (qty <= 0) return 0;

  if (p.unit === "dozen") {
    const whole = Math.floor(qty);
    const hasHalf = qty - whole >= 0.5;
    const half = hasHalf
      ? typeof p.halfDozenPriceCents === "number" && p.halfDozenPriceCents > 0
        ? p.halfDozenPriceCents
        : Math.round(p.priceCents / 2)
      : 0;
    return whole * p.priceCents + half;
  }

  const dz =
    typeof p.dozenPriceCents === "number" && p.dozenPriceCents > 0 ? p.dozenPriceCents : null;
  if (!dz || qty < 12) return p.priceCents * qty;
  return Math.floor(qty / 12) * dz + (qty % 12) * p.priceCents;
}

// ── Precio mayorista ─────────────────────────────────────────────────
// El café que compra diez docenas no paga lo que paga quien compra una. Eso es
// una segunda lista de precios, no un descuento: un descuento hay que
// recalcularlo a mano en cada pedido, y el primer día que te equivocas en la
// resta el error se va con la factura.

/** ¿Este producto tiene precio mayorista puesto? */
export function hasWholesalePrice(p: Product): boolean {
  return (typeof p.wholesalePriceCents === "number" && p.wholesalePriceCents > 0)
    || (p.unit === "unit" && typeof p.wholesaleDozenPriceCents === "number" && p.wholesaleDozenPriceCents > 0);
}

/**
 * El mismo producto, contado a precio mayorista.
 *
 * Devuelve un Product normal con los precios cambiados, y por eso NADA más
 * abajo tiene que enterarse: `lineTotalCents`, el escalón de medias docenas y
 * los totales del pedido siguen siendo exactamente el mismo código. Un segundo
 * camino de cálculo "para mayoristas" sería un segundo sitio donde el precio
 * se puede equivocar.
 *
 * Un producto SIN precio mayorista vuelve tal cual: al por mayor se cobra el
 * precio de siempre. Es lo prudente — inventar un descuento por omisión sería
 * regalar mercadería sin que nadie lo haya decidido — y la ficha del producto
 * avisa de cuáles se quedaron sin poner.
 *
 * La media docena mayorista no es un campo aparte: sale a la mitad de la
 * docena mayorista. Al por mayor no se regatea la media docena, y un tercer
 * campo por producto era más ficha que negocio.
 */
export function wholesaleView(p: Product): Product {
  if (!hasWholesalePrice(p)) return p;
  // Filled varieties can have only a wholesale pack price. Loose pieces
  // retain the normal unit rate until a wholesale unit rate is configured.
  const price = p.wholesalePriceCents && p.wholesalePriceCents > 0 ? p.wholesalePriceCents : p.priceCents;
  const dz =
    typeof p.wholesaleDozenPriceCents === "number" && p.wholesaleDozenPriceCents > 0
      ? p.wholesaleDozenPriceCents
      : null;
  return {
    ...p,
    priceCents: price,
    dozenPriceCents: dz,
    // Si el producto se vende por mitades de mostrador, también al por mayor.
    halfDozenPriceCents: allowsHalfDozen(p) ? Math.round(price / 2) : null,
  };
}

/** El catálogo entero a precio mayorista, por id. */
export function wholesaleById(byId: Record<string, Product>): Record<string, Product> {
  return Object.fromEntries(Object.entries(byId).map(([id, p]) => [id, wholesaleView(p)]));
}

/** Los que se venderían al precio de siempre por no tener uno mayorista. */
export function missingWholesale(products: Product[]): Product[] {
  return products.filter((p) => p.active !== false && !hasWholesalePrice(p));
}

/** True when this product can be bought by the half dozen (owner set a ½ price). */
export function allowsHalfDozen(p: Product): boolean {
  return p.unit === "dozen" && typeof p.halfDozenPriceCents === "number" && p.halfDozenPriceCents > 0;
}

/**
 * Snap a quantity to something this product can actually be sold in: halves for
 * ½-dozen products, whole units otherwise, and never a positive amount below the
 * product's minimum — anything between 1 and the minimum rounds UP to it, so the
 * stepper jumps 0 → 3 on a product that goes in threes instead of parking on a
 * quantity the server would reject.
 */
export function snapQty(p: Product, qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const snapped = allowsHalfDozen(p) ? Math.round(qty * 2) / 2 : Math.floor(qty);
  if (snapped <= 0) return 0;
  return Math.max(snapped, minQtyOf(p));
}

/**
 * Igual que snapQty pero SIN el mínimo del cliente: sólo deja la cantidad en un
 * escalón que el producto se puede vender (medias o unidades enteras).
 *
 * Es lo que usa el pedido manual. El mínimo existe para la tienda —"la crema
 * pastelera va de a 3"— y la ficha del producto ya se lo promete al dueño:
 * "Desde Pedido manual tú cargas lo que quieras igual". Con snapQty no era
 * cierto: en un producto con mínimo 5, el "+" saltaba de 0 a 5 docenas de una y
 * el "−" no podía bajar nunca (4 volvía a subir a 5), así que ni se podía sacar
 * el producto del pedido.
 */
export function snapQtyAdmin(p: Product, qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const snapped = allowsHalfDozen(p) ? Math.round(qty * 2) / 2 : Math.floor(qty);
  return snapped > 0 ? snapped : 0;
}

/**
 * Stepping DOWN from the minimum empties the line instead of stopping at an
 * amount that can't be ordered — snapQty alone would push 2 back up to 3 and the
 * "−" button would look broken.
 */
export function stepDown(p: Product, qty: number, step: number): number {
  const next = Math.round((qty - step) * 2) / 2;
  return next < minQtyOf(p) ? 0 : snapQty(p, next);
}

/** Products whose minimum the cart is breaking (customer-side rule only). */
export function belowMinimum(products: Product[], qty: Record<string, number>): Product[] {
  return products.filter((p) => {
    const q = qty[p.id] || 0;
    return q > 0 && q < minQtyOf(p);
  });
}

/**
 * Business rule for customer orders: a HALF dozen may never be sold on its own —
 * the order as a whole has to add up to at least one full dozen. So ½ clásicas +
 * ½ rellenas is fine (6+6=12), while ½ clásicas alone, or ½ clásicas + 3 rellenas
 * (9 units), are not. Orders without any half are unaffected.
 *
 * Only applies to what customers order: the obrador can load a lone half dozen
 * from the panel (/api/admin/manual-order does not call this).
 *
 * A product whose minimum IS half a dozen (`soloHalfOk`) is exempt: the owner
 * already declared that half of it is a complete sale.
 */
export function halfDozenRuleOk(lines: { qty: number; dozenFactor: number; soloOk?: boolean }[]): boolean {
  // A half from a product the owner sells by the half doesn't strand anything.
  const hasHalf = lines.some(
    (l) => l.qty > 0 && !l.soloOk && Math.abs(l.qty - Math.round(l.qty)) > 0.001
  );
  if (!hasHalf) return true;
  const dozens = lines.reduce((a, l) => a + l.qty * l.dozenFactor, 0);
  // Tolerate float dust (0.5 + 6×(1/12) is 0.9999999…).
  return dozens >= 0.999;
}

/** Hard ceiling per cart line, shared by the shop and the order APIs. */
export const MAX_QTY = 500;

/** The dozens an order adds up to, across every line. */
export function cartDozens(lines: { qty: number; dozenFactor: number }[]): number {
  return lines.reduce((a, l) => a + (l.qty > 0 ? l.qty * l.dozenFactor : 0), 0);
}

export interface CompletionOption {
  productId: string;
  /** How much to ADD to that product's current quantity, in its own unit. */
  addQty: number;
  /** What adding it costs on top of the current cart. */
  addCents: number;
}

/**
 * When a half dozen is stranded below a full dozen, what could complete it.
 * Each option is the smallest addition of that product that gets the order to a
 * full dozen, priced as the difference against the cart as it stands (so a unit
 * product crossing into its per-dozen deal quotes the real number). Cheapest
 * first; empty when the cart is already fine.
 */
export function completionOptions(products: Product[], qty: Record<string, number>): CompletionOption[] {
  const lines = products.map((p) => ({ qty: qty[p.id] || 0, dozenFactor: p.dozenFactor }));
  if (halfDozenRuleOk(lines)) return [];

  const missing = 1 - cartDozens(lines);
  const out: CompletionOption[] = [];
  for (const p of products) {
    if (p.active === false) continue;
    const current = qty[p.id] || 0;
    // Smallest step of THIS product that covers what's missing.
    const raw = missing / p.dozenFactor;
    const step = allowsHalfDozen(p) ? 0.5 : 1;
    let addQty = Math.ceil(raw / step - 0.001) * step;
    // Never suggest an amount that breaks the product's own minimum: offering
    // "+2 crema pastelera" would build a cart the server refuses.
    if (current + addQty < minQtyOf(p)) addQty = minQtyOf(p) - current;
    if (!Number.isFinite(addQty) || addQty <= 0) continue;
    if (typeof p.stock === "number" && current + addQty > p.stock) continue;
    out.push({
      productId: p.id,
      addQty,
      addCents: lineTotalCents(p, current + addQty) - lineTotalCents(p, current),
    });
  }
  return out.sort((a, b) => a.addCents - b.addCents);
}

export const CATALOG_BY_ID: Record<string, Product> = Object.fromEntries(
  CATALOG.map((p) => [p.id, p])
);

/** Generic status labels, index = status (0..4). */
export const STATUS_LABELS = ["Recibido", "Horneando", "Listo", "En camino", "Entregado"] as const;

/**
 * Editorial note the customer sees, per status. Depends on fulfillment for the
 * "ready" step and, at status 0, on whether the order is actually paid — so a
 * reserved-but-unpaid order never claims "Pago confirmado".
 *
 * Sin emoji al final, y eso se decidió mirando la pantalla: esta frase vive en
 * la misma tarjeta que el icono de la etapa, así que un 🔥 de color aquí abajo
 * quedaba justo debajo de una llama dibujada a línea arriba. La misma idea
 * contada de dos maneras en cuatro centímetros. El icono ya la cuenta.
 */
export function statusNote(status: OrderStatus, fulfillment: Fulfillment, paid = false, locale: Locale = "es"): string {
  const en = locale === "en";
  switch (status) {
    case 0:
      if (paid) return en ? "Payment confirmed — heading to the bakery soon" : "Pago confirmado — entra al obrador pronto";
      return en ? "Order received — we'll confirm the details" : "Pedido recibido — te confirmamos los detalles";
    case 1:
      return en ? "In the oven · 72 hours, no shortcuts" : "En el horno · 72 horas, sin atajos";
    case 2:
      if (fulfillment === "delivery") return en ? "Ready! Heading out for delivery soon" : "¡Lista! Sale a reparto en breve";
      return en ? "Ready! We'll see you at pickup" : "¡Lista! Te esperamos en el pickup";
    case 3:
      return en ? "On its way to your door" : "En camino a tu puerta";
    default:
      return "";
  }
}

/**
 * The customer-facing progress steps, which differ by fulfillment.
 * Pickup skips "En camino" (status 3): ready → picked up.
 */
export function customerSteps(fulfillment: Fulfillment, locale: Locale = "es"): { label: string; status: OrderStatus }[] {
  const L = locale === "en"
    ? { received: "Received", baking: "Baking", ready: "Ready", enroute: "On the way", delivered: "Delivered", pickedup: "Picked up" }
    : { received: "Recibido", baking: "Horneando", ready: "Listo", enroute: "En camino", delivered: "Entregado", pickedup: "Retirado" };
  if (fulfillment === "delivery") {
    return [
      { label: L.received, status: 0 },
      { label: L.baking, status: 1 },
      { label: L.ready, status: 2 },
      { label: L.enroute, status: 3 },
      { label: L.delivered, status: 4 },
    ];
  }
  return [
    { label: L.received, status: 0 },
    { label: L.baking, status: 1 },
    { label: L.ready, status: 2 },
    { label: L.pickedup, status: 4 },
  ];
}

/** Progress-bar fill (0–100%) for the current status within its fulfillment's steps. */
export function progressPercent(status: OrderStatus, fulfillment: Fulfillment): number {
  const steps = customerSteps(fulfillment);
  // Highest step whose status has been reached.
  let idx = 0;
  steps.forEach((s, i) => {
    if (status >= s.status) idx = i;
  });
  const raw = steps.length > 1 ? idx / (steps.length - 1) : 1;
  return status >= 4 ? 100 : Math.max(6, raw * 100);
}

/** Next status when the obrador/driver advances an order. Pickup skips 3. */
export function nextStatus(status: OrderStatus, fulfillment: Fulfillment): OrderStatus | null {
  if (status >= 4) return null;
  if (fulfillment === "pickup" && status === 2) return 4; // ready → picked up
  return (status + 1) as OrderStatus;
}

/**
 * Button label for advancing an order (obrador + driver), y su icono aparte.
 *
 * El emoji vivía dentro de la etiqueta. Se saca porque este botón es el que más
 * se toca del panel, y un emoji lo dibuja el sistema operativo de cada teléfono:
 * el mismo botón se veía de tres formas distintas. El icono va en una función
 * hermana para que la etiqueta siga siendo texto puro — así se puede medir, se
 * puede traducir y se puede leer en voz alta.
 */
export function statusActionIcon(status: OrderStatus, fulfillment: Fulfillment): "flame" | "check" | "truck" | "box" | null {
  if (status === 0) return "flame";
  if (status === 1) return "check";
  if (status === 2) return fulfillment === "delivery" ? "truck" : "box";
  if (status === 3) return "check";
  return null;
}

/** Button label for advancing an order (obrador + driver). */
export function statusActionLabel(status: OrderStatus, fulfillment: Fulfillment): string {
  if (status === 0) return "Empezar a hornear";
  if (status === 1) return "Marcar como listo";
  if (status === 2) return fulfillment === "delivery" ? "Salió a reparto" : "Marcar retirado";
  if (status === 3) return "Marcar entregado";
  return "";
}

/** Public and automatic orders require notice; authenticated staff-created manual orders are exempt. */
export const MIN_LEAD_HOURS = 24;

// ── Firestore-backed catalog helpers (shared by server + client) ──────
// The code CATALOG above is the seed/fallback; the `products` collection can
// override those and add new products. These pure helpers merge a raw doc.

/** Inventory retains individual pieces even when the catalog sells by the dozen. */
export function stockQty(unit: Product["unit"], qty: number): number {
  const pieces = unit === "dozen" ? 12 : 1;
  return Math.round(qty * pieces) / pieces;
}

type DocData = Record<string, unknown>;

/** Layer admin-editable fields from a Firestore doc onto a code product. */
export function applyProductOverride(base: Product, data: DocData): Product {
  const out = { ...base };
  if (typeof data.priceCents === "number" && data.priceCents > 0) out.priceCents = Math.round(data.priceCents);
  if (typeof data.active === "boolean") out.active = data.active;
  // Same clear-me-out branch every other optional field has: without it, a
  // price-covering override saved once could never be removed again.
  if (typeof data.sub === "string" && data.sub.trim()) out.sub = data.sub.trim();
  else if (data.sub === "") out.sub = "";
  if (typeof data.nameEs === "string" && data.nameEs.trim()) out.nameEs = data.nameEs.trim();
  if (typeof data.nameEn === "string" && data.nameEn.trim()) out.nameEn = data.nameEn.trim();
  if (typeof data.emoji === "string" && data.emoji.trim()) out.emoji = data.emoji.trim();
  if (typeof data.imageUrl === "string") out.imageUrl = data.imageUrl || null;
  if (typeof data.sortOrder === "number") out.sortOrder = data.sortOrder;
  if (typeof data.stock === "number" && Number.isFinite(data.stock) && data.stock >= 0) out.stock = base.unit === "dozen" ? data.stock : Math.round(data.stock);
  else if (data.stock === null) out.stock = null;
  if (typeof data.dozenPriceCents === "number" && data.dozenPriceCents > 0) out.dozenPriceCents = Math.round(data.dozenPriceCents);
  else if (data.dozenPriceCents === null) out.dozenPriceCents = null;
  if (typeof data.halfDozenPriceCents === "number" && data.halfDozenPriceCents > 0) out.halfDozenPriceCents = Math.round(data.halfDozenPriceCents);
  else if (data.halfDozenPriceCents === null) out.halfDozenPriceCents = null;
  if (typeof data.minQty === "number" && data.minQty > 0) out.minQty = Math.round(data.minQty * 2) / 2;
  else if (data.minQty === null || data.minQty === 0) out.minQty = null;
  if (typeof data.wholesalePriceCents === "number" && data.wholesalePriceCents > 0) out.wholesalePriceCents = Math.round(data.wholesalePriceCents);
  else if (data.wholesalePriceCents === null) out.wholesalePriceCents = null;
  if (typeof data.wholesaleDozenPriceCents === "number" && data.wholesaleDozenPriceCents > 0) out.wholesaleDozenPriceCents = Math.round(data.wholesaleDozenPriceCents);
  else if (data.wholesaleDozenPriceCents === null) out.wholesaleDozenPriceCents = null;
  return out;
}

/** Build a full Product from a Firestore doc (a product NOT in the code catalog). Returns null if invalid. */
export function productFromDoc(id: string, data: DocData): Product | null {
  const nameEs = typeof data.nameEs === "string" ? data.nameEs.trim() : "";
  const priceCents = Math.round(Number(data.priceCents));
  const unit: ProductUnit | null = data.unit === "unit" ? "unit" : data.unit === "dozen" ? "dozen" : null;
  if (!nameEs || !Number.isFinite(priceCents) || priceCents <= 0 || !unit) return null;
  return {
    id,
    slug: typeof data.slug === "string" && data.slug ? data.slug : id,
    emoji: typeof data.emoji === "string" && data.emoji ? data.emoji : "🥐",
    nameEs,
    nameEn: typeof data.nameEn === "string" && data.nameEn ? data.nameEn : nameEs,
    sub: typeof data.sub === "string" ? data.sub : "",
    priceCents,
    unit,
    dozenFactor: typeof data.dozenFactor === "number" ? data.dozenFactor : unit === "dozen" ? 1 : 1 / 12,
    active: data.active !== false,
    sortOrder: typeof data.sortOrder === "number" ? data.sortOrder : 100,
    imageUrl: typeof data.imageUrl === "string" ? data.imageUrl || null : null,
    stock: typeof data.stock === "number" && Number.isFinite(data.stock) && data.stock >= 0 ? unit === "dozen" ? data.stock : Math.round(data.stock) : null,
    dozenPriceCents: typeof data.dozenPriceCents === "number" && data.dozenPriceCents > 0 ? Math.round(data.dozenPriceCents) : null,
    minQty: typeof data.minQty === "number" && data.minQty > 0 ? Math.round(data.minQty * 2) / 2 : null,
    halfDozenPriceCents: typeof data.halfDozenPriceCents === "number" && data.halfDozenPriceCents > 0 ? Math.round(data.halfDozenPriceCents) : null,
    wholesalePriceCents: typeof data.wholesalePriceCents === "number" && data.wholesalePriceCents > 0 ? Math.round(data.wholesalePriceCents) : null,
    wholesaleDozenPriceCents: typeof data.wholesaleDozenPriceCents === "number" && data.wholesaleDozenPriceCents > 0 ? Math.round(data.wholesaleDozenPriceCents) : null,
  };
}

/** Merge the code catalog with all Firestore product docs into an effective catalog map. */
export function buildCatalog(docs: Record<string, DocData>): Product[] {
  const byId: Record<string, Product> = {};
  for (const p of CATALOG) byId[p.id] = { ...p };
  for (const [id, data] of Object.entries(docs)) {
    if (byId[id]) byId[id] = applyProductOverride(byId[id], data);
    else {
      const prod = productFromDoc(id, data);
      if (prod) byId[id] = prod;
    }
  }
  return Object.values(byId).sort((a, b) => a.sortOrder - b.sortOrder);
}

