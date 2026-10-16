import type { Product } from "./types";
import type { WhatsappCustomerOrder } from "./whatsappCustomer";
import { whatsappOrderDue } from "./whatsappCustomer";
import { whatsappOrderSummary } from "./whatsappWorkspace";
import { isTimeSlot, timeSlotLabel, validServiceDate } from "./serviceSchedule";

export type ReplyLocale = "es" | "en";
export type ReplyCategory = "suggested" | "sales" | "orders" | "payments" | "care" | "all";
export const REPLY_CATEGORIES: { id: ReplyCategory; label: string }[] = [
  { id: "suggested", label: "Sugeridas" }, { id: "sales", label: "Consultas" },
  { id: "orders", label: "Pedidos" }, { id: "payments", label: "Pagos" },
  { id: "care", label: "Atención" }, { id: "all", label: "Todas" },
];
export type ReplyProduct = Pick<Product, "id" | "nameEs" | "nameEn" | "priceCents" | "unit" | "active" | "sortOrder" | "stock" | "dozenPriceCents" | "minQty">;
export interface QuickReplyContext {
  locale: ReplyLocale;
  name?: string | null;
  order?: WhatsappCustomerOrder | null;
  products?: ReplyProduct[] | null;
}
export interface QuickReply {
  id: string;
  label: string;
  category: Exclude<ReplyCategory, "suggested" | "all">;
  keywords: string;
  body: string;
  unavailable?: string;
}
const shopLink = (locale: ReplyLocale) => `https://www.notacroissant.com/app?lang=${locale}`;
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export const replySearchText = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const nameForGreeting = (value?: string | null) => {
  const name = (value || "").trim();
  if (!/^[\p{L}\p{M}'’ -]{1,48}$/u.test(name) || /^(cliente|customer|unknown|sin nombre)$/i.test(name)) return "";
  return name.split(/\s+/)[0];
};
export function replyOrderDate(order: WhatsappCustomerOrder, locale: ReplyLocale) {
  if (!validServiceDate(order.confirmedDate)) return null;
  const date = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${order.confirmedDate}T12:00:00Z`));
  return `${date}${isTimeSlot(order.confirmedTimeSlot) ? ` · ${timeSlotLabel(order.confirmedTimeSlot, locale)}` : ""}`;
}
function orderStatus(order: WhatsappCustomerOrder, en: boolean) {
  const ref = order.orderNum;
  if (order.cancelledAt) return en ? `Your order ${ref} is cancelled. If you have a question about it, we're here to help.` : `Tu pedido ${ref} está cancelado. Si tienes alguna duda, estamos aquí para ayudarte.`;
  if (order.paymentStatus === "refunded") return en ? `Your order ${ref} is marked as refunded. Let us know if you need help checking the details.` : `Tu pedido ${ref} figura como reembolsado. Si necesitas revisar algún detalle, te ayudamos.`;
  switch (order.status) {
    case 1: return en ? `Your medialunas are in the making! Order ${ref} is being prepared.` : `¡Tus medialunas están en marcha! El pedido ${ref} está en preparación.`;
    case 2: return order.fulfillment === "delivery"
      ? en ? `Your box is ready! Order ${ref} is prepared for delivery; it hasn't left yet.` : `¡Tu caja está lista! El pedido ${ref} está preparado para el reparto; todavía no ha salido.`
      : en ? `Your medialunas are ready for pickup! Order ${ref}.` : `¡Tus medialunas ya están listas para recoger! Pedido ${ref}.`;
    case 3: return order.fulfillment === "delivery"
      ? en ? `Your medialunas are on their way! Order ${ref} is out for delivery.` : `¡Tus medialunas van de camino! El pedido ${ref} está en reparto.`
      : en ? `Let us check the pickup status of order ${ref} for you.` : `Déjanos revisar el estado de la recogida del pedido ${ref}.`;
    case 4: return en ? `Order ${ref} is marked as ${order.fulfillment === "delivery" ? "delivered" : "picked up"}. We hope you enjoyed every bite! Anything else we can help with?` : `El pedido ${ref} figura como ${order.fulfillment === "delivery" ? "entregado" : "recogido"}. ¡Esperamos que lo hayas disfrutado! ¿Te ayudamos con algo más?`;
    default: return en ? `We've received your order ${ref}. ${replyOrderDate(order, "en") ? "You can check its confirmed date in the order details." : "The date is still pending confirmation. We'll confirm availability with you."}` : `Recibimos tu pedido ${ref}. ${replyOrderDate(order, "es") ? "Puedes consultar la fecha confirmada en los detalles del pedido." : "La fecha sigue pendiente de confirmación. Te confirmamos la disponibilidad."}`;
  }
}
function paymentStatus(order: WhatsappCustomerOrder, en: boolean) {
  const ref = order.orderNum;
  if (order.paymentStatus === "refunded") return en ? `Order ${ref} is marked as refunded. The time it takes to appear depends on your payment provider.` : `El pedido ${ref} figura como reembolsado. El plazo para verlo reflejado depende de tu entidad de pago.`;
  if (order.cancelledAt) return en ? `Order ${ref} is cancelled. We'll check its payment details with you before arranging anything else.` : `El pedido ${ref} está cancelado. Revisamos contigo los detalles del pago antes de gestionar nada más.`;
  if (order.paymentStatus === "paid" && whatsappOrderDue(order) === 0) return en ? `Payment for order ${ref} is confirmed. Thank you for choosing NOT!` : `El pago del pedido ${ref} está confirmado. ¡Gracias por elegir NOT!`;
  if (order.paymentStatus === "paid") return en ? `Order ${ref} has a remaining balance of ${money(whatsappOrderDue(order))} after the changes. We'll help you arrange the remaining payment.` : `El pedido ${ref} tiene un saldo pendiente de ${money(whatsappOrderDue(order))} después de los cambios. Te ayudamos a completar ese importe.`;
  if (order.paymentStatus === "failed") return en ? `The payment for order ${ref} didn't complete. If you see a charge, let us know before trying again so we can check it.` : `El pago del pedido ${ref} no se completó. Si ves un cargo, avísanos antes de intentarlo otra vez para que podamos revisarlo.`;
  return en ? `Payment for order ${ref} is still pending confirmation. ${replyOrderDate(order, "en") ? "If you've already paid, let us know the payment method so we can check it." : "We'll confirm availability first; there's no need to pay yet."}` : `El pago del pedido ${ref} sigue pendiente de confirmar. ${replyOrderDate(order, "es") ? "Si ya pagaste, dinos qué método utilizaste para revisarlo." : "Primero confirmaremos la disponibilidad; todavía no necesitas pagar."}`;
}
function menu(products: ReplyProduct[], en: boolean) {
  const shop = shopLink(en ? "en" : "es");
  const available = products.filter(p => p.active !== false && (p.unit === "dozen" || p.unit === "unit") && Number.isFinite(p.priceCents) && p.priceCents > 0).sort((a, b) => a.sortOrder - b.sortOrder);
  if (!available.length) return en ? `You can check our current menu and available options here:\n${shop}` : `Puedes consultar la carta y las opciones disponibles aquí:\n${shop}`;
  const lines = available.map(p => {
    const name = en ? p.nameEn || p.nameEs : p.nameEs;
    const unit = p.unit === "dozen" ? en ? "dozen" : "docena" : en ? "each" : "unidad";
    const deal = p.unit === "unit" && typeof p.dozenPriceCents === "number" && p.dozenPriceCents > 0 ? ` · ${money(p.dozenPriceCents)}/${en ? "dozen" : "docena"}` : "";
    const min = p.unit === "unit" && p.minQty && p.minQty > 1 ? ` · ${en ? "minimum" : "mínimo"} ${p.minQty}` : "";
    return `• ${name}: ${money(p.priceCents)}/${unit}${deal}${min}${p.stock === 0 ? en ? " · sold out" : " · agotado" : ""}`;
  });
  const intro = en ? "Here's our medialuna menu:" : "Estas son nuestras medialunas:";
  const end = en ? `Options, availability and your final total are shown here:\n${shop}` : `Las opciones, la disponibilidad y el total final aparecen aquí:\n${shop}`;
  // Keep a long future catalog usable without truncating a price mid-sentence.
  const chosen: string[] = [];
  for (const line of lines) { if ([intro, ...chosen, line, end].join("\n\n").length > 1450) break; chosen.push(line); }
  return [intro, chosen.join("\n"), chosen.length < lines.length ? en ? "See the full menu on our website." : "Consulta la carta completa en la web." : "", end].filter(Boolean).join("\n\n");
}
export function whatsappQuickReplies({ locale, name, order, products }: QuickReplyContext): QuickReply[] {
  const en = locale === "en", first = nameForGreeting(name), date = order && replyOrderDate(order, locale), shop = shopLink(locale);
  const missingOrder = !order ? "Vincula un pedido para usar sus datos." : undefined;
  return [
    { id: "hello", label: "Saludo", category: "care", keywords: "hola hello bienvenida", body: en ? `Hi${first ? ` ${first}` : ""}! Welcome to Not a Croissant. Medialunas are our thing. What can we help you with?` : `¡Hola${first ? `, ${first}` : ""}! Bienvenido a Not a Croissant. Lo nuestro son las medialunas. ¿En qué te ayudamos?` },
    { id: "prices", label: "Menú y precios", category: "sales", keywords: "precio carta menu cuanto price cost", body: products ? menu(products, en) : "", unavailable: products ? undefined : "Carga el catálogo para consultar los precios." },
    { id: "shop", label: "Enlace para pedir", category: "sales", keywords: "web ordenar comprar link shop order", body: en ? `Your next box of medialunas starts here:\n${shop}\n\nChoose your favorites and request a date. We'll confirm availability with you.` : `Tu próxima caja de medialunas empieza aquí:\n${shop}\n\nElige tus favoritas y solicita una fecha. Te confirmamos la disponibilidad.` },
    { id: "availability", label: "Fecha y disponibilidad", category: "sales", keywords: "cuando dia disponibilidad available date", body: en ? "What day are you thinking of, and how many medialunas would you like? Let us know whether you'd prefer pickup or delivery so we can check availability." : "¿Para qué día las quieres y cuántas medialunas necesitas? Dinos también si prefieres recogerlas o recibirlas a domicilio para consultar la disponibilidad." },
    { id: "delivery", label: "Consultar delivery", category: "sales", keywords: "delivery envio reparto zona zip entrega", body: en ? "Send us your ZIP code and preferred date, and we'll check delivery availability and the delivery fee before you pay." : "Pásanos tu código postal y la fecha que prefieres. Te confirmamos la disponibilidad del reparto y su coste antes de que pagues." },
    { id: "events", label: "Cafeterías y eventos", category: "sales", keywords: "mayorista wholesale evento cafe catering", body: en ? "Medialunas for your café or event? Tell us the approximate quantity, date or frequency, and location. We'll check what we can offer and prepare a quote." : "¿Medialunas para tu cafetería o evento? Cuéntanos la cantidad aproximada, la fecha o frecuencia y la zona. Revisamos qué podemos ofrecerte y preparamos un presupuesto." },
    { id: "lookup", label: "Localizar un pedido", category: "orders", keywords: "buscar referencia codigo numero email order", body: en ? "Could you send us your order number or the email used to place it? That will help us find it and take a look." : "¿Nos pasas el número de pedido o el email con el que lo hiciste? Así podemos localizarlo y revisarlo contigo." },
    { id: "order", label: "Resumen del pedido", category: "orders", keywords: "resumen total productos summary", body: order ? whatsappOrderSummary({ ...order, confirmedDate: validServiceDate(order.confirmedDate) ? order.confirmedDate : null }, locale) : "", unavailable: missingOrder },
    { id: "status", label: "Estado del pedido", category: "orders", keywords: "estado listo recogida preparado reparto status ready pickup", body: order ? orderStatus(order, en) : "", unavailable: missingOrder },
    { id: "date", label: "Fecha confirmada", category: "orders", keywords: "fecha horario confirmado date time", body: order && date ? en ? `Order ${order.orderNum}: your ${order.fulfillment === "delivery" ? "delivery" : "pickup"} date is confirmed for ${date}.` : `Pedido ${order.orderNum}: la ${order.fulfillment === "delivery" ? "entrega" : "recogida"} está confirmada para el ${date}.` : "", unavailable: missingOrder || (order?.cancelledAt || order?.paymentStatus === "refunded" ? "El pedido está cancelado o reembolsado." : !date ? "Confirma primero la fecha en el pedido." : undefined) },
    { id: "change", label: "Cambiar un pedido", category: "orders", keywords: "cambio cambiar modificar cancelacion change", body: en ? `Tell us what you'd like to change${order ? ` in order ${order.orderNum}` : ""}. We'll check availability and any price difference before confirming the change.` : `Cuéntanos qué te gustaría cambiar${order ? ` del pedido ${order.orderNum}` : ""}. Revisaremos la disponibilidad y cualquier diferencia de precio antes de confirmar el cambio.` },
    { id: "payment", label: "Estado del pago", category: "payments", keywords: "pago saldo pagado tarjeta payment balance", body: order ? paymentStatus(order, en) : "", unavailable: missingOrder },
    { id: "zelle", label: "Comprobante de Zelle", category: "payments", keywords: "zelle comprobante recibo transferencia receipt", body: en ? "If you've already sent your Zelle payment, please upload the receipt in your order details. We'll verify the payment and update your order once it's confirmed." : "Si ya enviaste el pago por Zelle, sube el comprobante en los detalles de tu pedido. Verificaremos el pago y actualizaremos el pedido cuando esté confirmado." },
    { id: "checking", label: "Voy a revisarlo", category: "care", keywords: "espera revisar comprobar checking", body: en ? "Thanks for letting us know. Let us check the details so we can give you a clear answer." : "Gracias por avisarnos. Déjanos revisar los detalles para darte una respuesta clara." },
    { id: "issue", label: "Problema con el pedido", category: "care", keywords: "problema incidencia reclamo reclamacion error complaint", body: en ? `We're sorry something wasn't right${order ? ` with order ${order.orderNum}` : " with your order"}. Tell us what happened and, if it helps, send us a photo. We'll review it with you and work out the next step.` : `Sentimos que algo no haya ido bien${order ? ` con el pedido ${order.orderNum}` : " con tu pedido"}. Cuéntanos qué pasó y, si ayuda, envíanos una foto. Lo revisamos contigo para buscar una solución.` },
    { id: "thanks", label: "Despedida", category: "care", keywords: "gracias despedida thanks bye", body: en ? "Thanks for choosing NOT! We hope you enjoy every last bite. We're here whenever you need us." : "¡Gracias por elegir NOT! Que disfrutes hasta la última medialuna. Aquí estamos para lo que necesites." },
  ];
}
export function suggestedReplyIds(order?: WhatsappCustomerOrder | null): string[] {
  return order ? ["order", "status", replyOrderDate(order, "es") && !order.cancelledAt && order.paymentStatus !== "refunded" ? "date" : "change", "payment", "hello", "issue"] : ["hello", "prices", "shop", "availability", "lookup", "thanks"];
}
export function filterQuickReplies(replies: QuickReply[], category: ReplyCategory, search: string, order?: WhatsappCustomerOrder | null) {
  const query = replySearchText(search).trim().split(/\s+/).filter(Boolean);
  if (query.length) return replies.filter(r => query.every(word => replySearchText(`${r.label} ${r.keywords} ${r.body}`).includes(word)));
  if (category === "suggested") return suggestedReplyIds(order).flatMap(id => replies.filter(r => r.id === id));
  return replies.filter(r => category === "all" || r.category === category);
}
export function quickReplyDraft(draft: string, body: string) {
  const next = [draft.trim(), body.trim()].filter(Boolean).join("\n\n");
  return { text: next, fits: !!body.trim() && next.length <= 1600 };
}

