import { orderItemName } from './catalog';
import { frozenBakeGuideEmailSection } from "./frozenBakeGuide";
import { orderTimeWindowLabel, serviceDateLabel, timeSlotLabel, type TimeSlot } from './serviceSchedule';
import "server-only";
import { guestLinkForEmail } from "./guest";
import { sendTrackedEmail, type EmailMeta } from "./emailDelivery";
import { siteBaseUrl } from "./site";
import { fmtQty, fmtQtyUnit } from "./format";
import type { Locale } from "./i18n";
import { ROLE_BLURB_EN, ROLE_BLURB_ES, ROLE_EN, ROLE_ES } from "./invites";
import type { UserRole } from "./types";
import type { CorreoId } from "./correos";
import { correoApagado } from "./correosServer";
import { ORDER_SUPPORT_EMAIL } from "./orderSupport";
import { pickupDetailsForEmail } from "./pickupDetailsServer";
import { pickupDetailsCopy, type PrivatePickupDetails } from "./pickupDetails";

/**
 * Centralized transactional email via Resend. All sends are best-effort and
 * retain a visible delivery record when configuration or sending fails. Order
 * operations still complete when the email provider is unavailable.
 */

export interface SendArgs {
  manualPhotoLink?: boolean;
  newsletter?: EmailMeta["newsletter"];
  campaignId?: string;
  recipientId?: string;
  orderId?: string;
  dedupeKey?: string;
  to: string;
  subject: string;
  /** Inner HTML — wrapped in the branded shell below. */
  body: string;
  /** Optional preheader (inbox preview text). */
  preview?: string;
  /** Recipient language (localizes the branded shell). Defaults to Spanish. */
  locale?: Locale;
  /**
   * Why this email arrived, for the footer. Defaults to the order wording —
   * which is right for most of them and plainly wrong for the ones that aren't
   * about an order, like a team invitation.
   */
  footerNote?: string;
  /**
   * Set ONLY on genuine mailing-list sends (announcements, newsletter). Adds the
   * one-click unsubscribe headers Gmail and Yahoo look for. Order emails must
   * NOT carry it: they aren't a list, and offering to unsubscribe from your own
   * receipt is nonsense.
   */
  unsubscribeUrl?: string;
  /**
   * Cuál de los correos del catálogo es este. Lo pone cada plantilla, así que
   * las rutas no tienen que acordarse de nada: hacen `sendEmail({ to, ...mail })`
   * y el nombre viaja dentro. Sin él, el correo se manda siempre — es lo que
   * pasa con el de anuncios, que no es automático y no se apaga desde aquí.
   */
  correo?: CorreoId;
}

/**
 * Brand-styled HTML wrapper matching the site's cream/ink/terracotta palette.
 * Exportado para poder probarlo: es donde vive el encabezado, y el encabezado
 * ya se rompió una vez de una forma que sólo se veía abriendo el correo.
 */
export function shell(body: string, preview: string | undefined, locale: Locale, footerNote?: string): string {
  const tagline = locale === "en" ? "Medialunas · 72 hours · no shortcuts" : "Medialunas · 72 horas · sin atajos";
  const why =
    footerNote ??
    (locale === "en" ? "This email was sent automatically for your order." : "Este correo se envió automáticamente por tu pedido.");
  const footer = `Not a Croissant · New York · ${why}`;
  // EL ENCABEZADO ES UNA IMAGEN, Y ESO ES A PROPÓSITO.
  //
  // Era una celda granate con el logotipo crema encima. Gmail en modo oscuro
  // INVIERTE los colores del correo pero no toca las imágenes: el granate se
  // volvía rosa claro, el logotipo seguía siendo crema, y el nombre de la marca
  // desaparecía sobre su propio fondo. No hay color que sobreviva a eso — la
  // única forma de que fondo y logotipo viajen juntos es que sean el mismo
  // píxel. La banda se hornea en scripts/make-email-header.mjs (`npm run
  // email-header`) y hay una por idioma, porque la bajada va dentro.
  //
  // Las dos `meta` de color-scheme piden que no inviertan nada. Apple Mail y
  // Outlook las respetan; Gmail en Android no, de ahí la imagen.
  //
  // Y es la ÚNICA imagen del correo: uno hecho todo de imágenes es justo lo que
  // Gmail manda a Promociones.
  //
  // Del <img>: el `alt` lleva la marca y la bajada, para quien tenga las
  // imágenes bloqueadas (que es mucha gente por defecto); `width`/`height` van
  // como atributos además de en el estilo, porque Outlook ignora el segundo;
  // `display:block` evita la franja fantasma que Gmail deja debajo; y el `color`
  // es para el alt — sin él heredaba el tono oscuro del cuerpo y quedaba texto
  // granate sobre fondo granate. La celda conserva el granate de fondo justo
  // para ese caso.
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"></head>
<body style="margin:0;background:#f5efe4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#3b0a0a">
${preview ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preview}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5efe4;padding:28px 0">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fffaf1;border-radius:20px;overflow:hidden;box-shadow:0 8px 30px rgba(59,10,10,.08)">
      <tr><td style="background:#3b0a0a;padding:0">
        <img src="${siteBaseUrl()}/email-header-${locale}.png" alt="${BRAND} — ${tagline}" width="480" height="128"
             style="display:block;border:0;outline:none;text-decoration:none;width:100%;max-width:480px;height:auto;color:#f5efe4;font-size:17px;line-height:1.35;font-weight:800;letter-spacing:.02em" />
      </td></tr>
      <tr><td style="padding:26px 28px;font-size:15px;line-height:1.6;color:#3b0a0a">
        ${body}
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid rgba(59,10,10,.1);font-size:11.5px;color:rgba(59,10,10,.55)">
        ${footer}
      </td></tr>
    </table>
  </td></tr>
</table></body></html>`;
}

/** The name every recipient sees in their inbox. */
const BRAND = "Not a Croissant";

/**
 * Force the sender's display name.
 *
 * Resend takes `Nombre <casilla@dominio>`. RESEND_FROM often ends up holding
 * just the address, or whatever name the mail provider filled in by default —
 * and THAT is the name every customer sees. The brand is not something an
 * environment variable should be able to get wrong, so we always rebuild the
 * header from the configured address plus the name above.
 */
export function fromHeader(raw: string): string {
  const inAngles = raw.match(/<([^>]+)>/);
  const addr = (inAngles ? inAngles[1] : raw).trim();
  return `${BRAND} <${addr}>`;
}

/**
 * A plain-text version of the email. Sending HTML with no text alternative is
 * one of the things spam filters count against you, and it's what a watch or a
 * screen reader falls back to.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<br\s*\/?>/gi, "\n")
    // Paragraphs and headings get a blank line after them; rows and list items
    // just break, so a list reads as a list and not as one run-on block.
    .replace(/<\/(p|h1|h2|h3)>/gi, "\n\n")
    .replace(/<\/(div|tr|li)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "· ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendEmail(args: SendArgs): Promise<boolean> {
  const { to, subject, body, preview, locale = "es", footerNote, unsubscribeUrl, correo, orderId, dedupeKey } = args;
  try {
    const disabled = correo ? await correoApagado(correo) : false;
    let content = body;
    if (orderId && !disabled && correo && ["pago-confirmado", "fecha-confirmada", "estado-listo", "pedido-actualizado"].includes(correo)) {
      const pickup = await pickupDetailsForEmail(orderId, to);
      if (pickup) content += pickupDetailsEmailSection(pickup, locale);
    }
    if (orderId && !disabled) {
      if (args.manualPhotoLink && correo === "estado-entregado") {
        try {
          const { issueManualOrderLink } = await import("./manualOrderLink");
          const { url } = await issueManualOrderLink(orderId, false, to);
          content += cta(url, locale === "en" ? "View delivery photo" : "Ver foto de entrega");
        } catch { console.error("[delivery] private tracking link unavailable"); }
      }
      const link = await guestLinkForEmail(orderId, to);
      if (link) {
        const base = siteBaseUrl();
        content = content.replace(/href="([^"]+)"/g, (match, url: string) => ["/app/orders", "/app/pay", "/app/confirm"].some(path => url.startsWith(base + path)) ? `href="${link}"` : match);
        content += `<p><a href="${link}">${locale === "en" ? "View your order without a password" : "Ver tu pedido sin contraseña"}</a></p>`;
      }
    }
    // Preserve private fragments; never rewrite external payment or account-action links.
    const origin = new URL(siteBaseUrl()).origin;
    content = content.replace(/href="([^"]+)"/g, (match, href: string) => {
      try {
        const url = new URL(href.replace(/&amp;/g, "&"), origin);
        if (url.origin !== origin || !["/app", "/app/orders", "/app/pay", "/app/confirm", "/guest"].includes(url.pathname)) return match;
        url.searchParams.set("lang", locale);
        return `href="${escapeHtml(url.toString())}"`;
      } catch { return match; }
    });
    if (orderId) content += `<p style="font-size:12px">${locale === "en" ? "Questions about your order?" : "¿Necesitas ayuda con tu pedido?"} <a href="mailto:${ORDER_SUPPORT_EMAIL}">${ORDER_SUPPORT_EMAIL}</a></p>`;
    if (unsubscribeUrl) {
      content += `<p style="margin-top:24px;font-size:12px"><a href="${escapeHtml(unsubscribeUrl)}">${locale === "en" ? "Unsubscribe from these updates" : "Dejar de recibir estas novedades"}</a></p>`;
    }
    const replyTo = orderId ? ORDER_SUPPORT_EMAIL : process.env.RESEND_REPLY_TO?.trim() || (process.env.ADMIN_EMAILS ?? "").split(",")[0]?.trim() || "";
    return await sendTrackedEmail({
      from: fromHeader(process.env.RESEND_FROM || ""), to, subject,
      html: shell(content, preview, locale, footerNote), text: htmlToText(content),
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...(unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    }, { orderId, disabled, dedupeKey, newsletter: args.newsletter, campaignId: args.campaignId, recipientId: args.recipientId });
  } catch (e) { console.error("[email] failed", e); return false; }
}

const money = (cents: number) => "$" + (cents / 100).toFixed(2);

export function pickupDetailsEmailSection(details: PrivatePickupDetails, locale: Locale): string {
  const copy = pickupDetailsCopy(locale);
  return `<div style="margin:20px 0;padding:16px;border:1px solid #ddc3ab;border-radius:12px;background:#fff7ec"><h3 style="margin:0 0 10px;font-size:16px">${copy.title}</h3><p style="font-size:17px;font-weight:700">${escapeHtml(details.address)}</p><p>${copy.note}</p><p>${cta(escapeHtml(details.mapsUrl), copy.directions)}</p></div>`;
}

/** Small primary button used in some emails. */
function cta(href: string, label: string): string {
  return `<a href="${href}" style="display:inline-block;background:#c65d3b;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px;margin-top:6px">${label}</a>`;
}

const siteUrl = () => siteBaseUrl();

/**
 * Escape anything a PERSON typed before it goes into an email. Customers pick
 * their own name at sign-up and it lands in the mail the obrador reads as
 * trustworthy, so an unescaped name is a way to slip a phishing link in there.
 * Applies to the preheader too — `shell()` interpolates it into the HTML.
 */
export const escapeHtml = (s: string) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ── Ready-made templates ─────────────────────────────────────────────

/** Data saved in checkout; no date or bank payment is inferred by this email. */
export type SavedOrderDetails = {
  items?: ReadonlyArray<{ name: string; productId?: string; unit: "unit" | "dozen"; qty: number }>;
  requestedDate?: string | null;
  timeSlot?: TimeSlot | null;
  deliveryWindowStart?: string;
  deliveryWindowEnd?: string;
};

export function orderConfirmationEmail(orderNum: string, totalCents: number, isZelle: boolean, locale: Locale = "es", fulfillment?: "pickup" | "delivery", hasFrozenClassics = false, details?: SavedOrderDetails) {
  const en = locale === "en";
  const selected = (details?.items ?? []).filter(i => Number.isFinite(i.qty) && i.qty > 0).slice(0, 30).map(i => `<li>${escapeHtml(orderItemName(i, locale))}: ${escapeHtml(fmtQtyUnit(i.unit, i.qty, locale))}</li>`).join("");
  const requested = details?.requestedDate ? `<p><b>${en ? "Requested date (not confirmed)" : "Fecha solicitada (sin confirmar)"}:</b> ${escapeHtml(serviceDateLabel(details.requestedDate, locale))}${details.timeSlot ? ` · ${escapeHtml(orderTimeWindowLabel({ ...details, fulfillment }, locale))}` : ""}</p>` : "";
  const next = fulfillment === "delivery"
    ? (en ? "Your delivery request is saved, but the date is NOT confirmed and no payment is due yet. NOT must approve the delivery date first. Please do not pay yet. We will email you when it is confirmed." : "Tu solicitud de entrega está guardada, pero la fecha NO está confirmada y todavía no tienes que pagar. NOT debe aprobar el día de entrega primero. Todavía no envíes el pago. Te avisaremos por email cuando se confirme.")
    : totalCents === 0
      ? (en ? "No payment is required for this $0 order. NOT still needs to confirm the pickup date." : "Este pedido de $0 no requiere pago. NOT aún tiene que confirmar la fecha de retiro.")
    : isZelle
      ? (en ? "This order is NOT paid. Open the same order for Zelle payment details, then upload your receipt. We will verify the bank transfer; do not create a second order." : "El pedido NO está pagado. Entra en este mismo pedido para ver los datos de Zelle y sube el comprobante después de transferir. Verificaremos el ingreso; no hagas otro pedido.")
      : (en ? "Checkout saved this order, but card payment is NOT confirmed. Return to this same order to finish paying. If you already paid, check the latest status before paying again." : "El checkout guardó el pedido, pero el pago con tarjeta NO está confirmado. Vuelve a este mismo pedido para terminar de pagar. Si ya pagaste, revisa el estado antes de pagar otra vez.");
  return {
    correo: "pedido-recibido" as const, locale,
    subject: fulfillment === "delivery" ? (en ? `Delivery request ${orderNum} saved — date pending` : `Solicitud de entrega ${orderNum} guardada — fecha pendiente`) : totalCents === 0 ? (en ? `Order ${orderNum} saved — no payment needed` : `Pedido ${orderNum} guardado — sin pago requerido`) : (en ? `Order ${orderNum} saved — payment not confirmed` : `Pedido ${orderNum} guardado — pago sin confirmar`),
    preview: fulfillment === "delivery" ? (en ? "The delivery date is still pending; do not pay yet." : "La fecha de entrega está pendiente; todavía no pagues.") : totalCents === 0 ? (en ? "Your $0 order was saved; the pickup date is still pending." : "Pedido de $0 registrado; la fecha de retiro sigue pendiente.") : (en ? "Checkout saved your order, but payment is not confirmed." : "Guardamos el pedido, pero todavía no confirmamos el pago."),
    body: `<p><b>${en ? "Order saved — not a payment confirmation" : "Pedido guardado — NO confirma el pago"}</b></p><p>${en ? "We saved order" : "Registramos el pedido"} <b>${escapeHtml(orderNum)}</b> · <b>${money(totalCents)}</b>. ${en ? "This email may arrive while you are still finishing checkout." : "Este correo puede llegar mientras todavía terminas el checkout."}</p>
      ${selected ? `<p><b>${en ? "Products selected" : "Productos seleccionados"}:</b></p><ul>${selected}</ul>` : ""}
      ${requested}
      <p>${next}</p>
      <p>${cta(siteUrl() + "/app/orders", en ? "View my order" : "Ver mi pedido")}</p>
      <p style="font-size:13px">${en ? "If the items are wrong, contact NOT with this order number before paying. Do not create another order." : "Si los productos son incorrectos, escribe a NOT con este número antes de pagar. No crees otro pedido."}</p>${hasFrozenClassics ? `<p style="font-size:13px">${en ? "The Bake at Home guide will arrive once this frozen purchase is paid." : "La guía Bake at Home llegará cuando se confirme el pago de esta compra de congeladas."}</p>` : ""}`,
  };
}

export function statusChangeEmail(orderNum: string, status: 2 | 3 | 4, fulfillment: "pickup" | "delivery", locale: Locale = "es", withPhoto = false, manual = false) {
  const maps = {
    en: {
      2: {
        subject: `Your order ${orderNum} is ready 🥐`,
        msg: fulfillment === "delivery" ? "Your medialunas are ready. We will notify you when they leave for delivery." : "Your medialunas are ready for pickup! Check your order for the agreed pickup details.",
      },
      3: { subject: `Your order ${orderNum} is on the way 🚗`, msg: "Your order is out for delivery — arriving soon at your door." },
      4: { subject: fulfillment === "pickup" ? `Your order ${orderNum} was picked up ✓` : `Your order ${orderNum} was delivered ✓`, msg: fulfillment === "pickup" ? "Picked up! Thanks for choosing Not a Croissant. Enjoy 🥐" : "Delivered! Thanks for choosing Not a Croissant. Enjoy 🥐" },
    },
    es: {
      2: {
        subject: `Tu pedido ${orderNum} está listo 🥐`,
        msg: fulfillment === "delivery" ? "¡Tus medialunas están listas! Te avisaremos cuando salgan a reparto." : "¡Tus medialunas están listas para recoger! Consulta en tu pedido el lugar y horario acordados para retirarlas.",
      },
      3: { subject: `Tu pedido ${orderNum} va en camino 🚗`, msg: "Tu pedido salió a reparto — llega pronto a tu puerta." },
      4: { subject: fulfillment === "pickup" ? `Retiraste tu pedido ${orderNum} ✓` : `Tu pedido ${orderNum} fue entregado ✓`, msg: fulfillment === "pickup" ? "¡Pedido retirado! Gracias por elegir Not a Croissant. A disfrutar 🥐" : "¡Entregado! Gracias por elegir Not a Croissant. A disfrutar 🥐" },
    },
  } as const;
  const m = maps[locale][status];
  const orderWord = locale === "en" ? "Order" : "Pedido";
  const showPhoto = withPhoto && status === 4 && fulfillment === "delivery";
  const notice = locale === "en" ? "See where we left your order. Your photo is available in private tracking for 30 days." : "Puedes ver dónde dejamos tu pedido en el seguimiento privado. La foto estará disponible durante 30 días.";
  const link = showPhoto && !manual ? cta(siteUrl() + "/app/orders", locale === "en" ? "View delivery photo" : "Ver foto de entrega") : "";
  // Tres correos distintos con la misma forma. Cada uno lleva su nombre porque
  // se apagan por separado: hay quien quiere avisar de que el pedido está listo
  // y no volver a escribir cuando ya lo tiene en la mano.
  const cual = ({ 2: "estado-listo", 3: "estado-en-camino", 4: "estado-entregado" } as const)[status];
  return {
    correo: cual,
    locale,
    subject: m.subject,
    preview: m.msg,
    ...(showPhoto && manual ? { manualPhotoLink: true } : {}),
    body: `<p style="margin:0 0 12px">${m.msg}</p><p style="margin:0">${orderWord} <b>${orderNum}</b>.</p>${showPhoto ? `<p>${notice}</p>${link}` : ""}`,
  };
}

export function zelleProofReceivedEmail(orderNum: string, locale: Locale = "es") {
  if (locale === "en") {
    return {
    correo: "comprobante-recibido" as const,
      locale,
      subject: `We received your proof — order ${orderNum}`,
      preview: `We're verifying your Zelle payment for order ${orderNum}.`,
      body: `<p style="margin:0 0 12px">Thanks! We received the proof of your <b>Zelle</b> payment for order <b>${orderNum}</b>.</p>
      <p style="margin:0">We received your receipt, not a confirmed bank payment. We will contact you if anything is missing; please do not pay again.</p>`,
    };
  }
  return {
    correo: "comprobante-recibido" as const,
    locale,
    subject: `Recibimos tu comprobante — pedido ${orderNum}`,
    preview: `Estamos verificando tu pago por Zelle del pedido ${orderNum}.`,
    body: `<p style="margin:0 0 12px">¡Gracias! Recibimos el comprobante de tu pago por <b>Zelle</b> para el pedido <b>${orderNum}</b>.</p>
      <p style="margin:0">Recibimos tu comprobante, pero aún no hemos verificado el ingreso bancario. Te contactaremos si falta algún dato; no vuelvas a pagar.</p>`,
  };
}

export function zelleOrderConfirmedEmail(orderNum: string, date: string, fulfillment: "pickup" | "delivery", locale: Locale = "es") {
  const en = locale === "en";
  return {
    correo: "comprobante-recibido" as const, locale,
    subject: en ? `Zelle receipt accepted — ${orderNum} (bank pending)` : `Comprobante Zelle aceptado — ${orderNum} (banco por verificar)`,
    preview: en ? "Your Zelle receipt was accepted, but the bank transfer is not yet verified." : "Comprobante aceptado, pero el ingreso bancario sigue por verificar.",
    body: `<p>${en ? "Your order" : "Tu pedido"} <b>${escapeHtml(orderNum)}</b> ${en ? "was scheduled for" : "quedó programado para"} <b>${escapeHtml(serviceDateLabel(date, locale))}</b> (${en ? fulfillment : fulfillment === "delivery" ? "entrega" : "recogida"}).</p>
      <p>${en ? "We accepted your Zelle receipt. You do not need to send another payment. Bank verification is handled separately." : "Aceptamos tu comprobante de Zelle. No necesitas volver a pagar. La verificación del ingreso bancario se realiza por separado."}</p>`,
  };
}

export function orderExpiredEmail(orderNum: string, locale: Locale = "es") {
  const en = locale === "en", number = escapeHtml(orderNum);
  return {
    correo: "pedido-cancelado" as const, locale,
    subject: en ? `Order ${orderNum} expired without payment` : `Pedido ${orderNum} cancelado por falta de pago`,
    preview: en ? "We did not receive payment confirmation within 48 hours." : "No recibimos confirmación del pago en 48 horas.",
    body: `<p>${en ? `Your order <b>${number}</b> was cancelled automatically because no payment was confirmed within 48 hours.` : `Tu pedido <b>${number}</b> se canceló automáticamente porque no se confirmó el pago en 48 horas.`}</p><p>${en ? "Please do not pay this cancelled order. You can place a new order, subject to availability. If you already sent a payment, contact us with your order number so we can review it." : "No pagues este pedido cancelado. Puedes hacer uno nuevo, sujeto a disponibilidad. Si ya enviaste un pago, escríbenos con tu número de pedido para revisarlo."}</p>`,
  };
}

export function paymentConfirmedEmail(orderNum: string, totalCents: number, locale: Locale = "es", hasFrozenClassics = false) {
  if (locale === "en") {
    return {
    correo: "pago-confirmado" as const,
      locale,
      subject: `Payment confirmed — order ${orderNum} ✓`,
      preview: `We confirmed your ${money(totalCents)} payment for order ${orderNum}.`,
      body: `<p style="margin:0 0 12px">✓ We confirmed your payment of <b>${money(totalCents)}</b> for order <b>${orderNum}</b>.</p>
      <p style="margin:0">You can check the date and fulfillment details in your order.</p>${hasFrozenClassics ? frozenBakeGuideEmailSection(locale) : ""}`,
    };
  }
  return {
    correo: "pago-confirmado" as const,
    locale,
    subject: `Pago confirmado — pedido ${orderNum} ✓`,
    preview: `Confirmamos tu pago de ${money(totalCents)} del pedido ${orderNum}.`,
    body: `<p style="margin:0 0 12px">✓ Confirmamos tu pago de <b>${money(totalCents)}</b> para el pedido <b>${orderNum}</b>.</p>
      <p style="margin:0">Puedes consultar la fecha y los datos de entrega o retiro en tu pedido.</p>${hasFrozenClassics ? frozenBakeGuideEmailSection(locale) : ""}`,
  };
}

export function newOrderAdminEmail(o: {
  orderNum: string;
  customerName: string;
  customerEmail: string;
  itemsText: string;
  totalCents: number;
  paymentMethod: string;
  fulfillment: string;
  pickupDate: string | null;
  timeSlot?: TimeSlot | null;
  isZellePending: boolean;
  reservation?: boolean;
}) {
  // Customer-chosen text: name, email and the item description.
  const name = escapeHtml(o.customerName);
  const email = escapeHtml(o.customerEmail);
  const items = escapeHtml(o.itemsText);
  const payLabel: Record<string, string> = { card: "Tarjeta", apple: "Apple Pay", google: "Google Pay", zelle: "Zelle" };
  // El método de pago también llega en el body del pedido, así que el fallback
  // es texto escrito por una persona y va escapado igual que el nombre. Sin
  // esto, cualquier cliente con cuenta metía un <a href> en la fila "Pago" del
  // correo que lee el obrador: phishing que parece salir de la propia tienda.
  const payValue = o.reservation
    ? "Reserva — paga al confirmar la fecha"
    : (payLabel[o.paymentMethod] ?? escapeHtml(o.paymentMethod)) +
      (o.isZellePending ? " — <b>cliente todavía no adjuntó comprobante; pago sin confirmar</b>" : "");
  return {
    correo: "nuevo-pedido" as const,
    subject: `🥐 Nuevo pedido ${o.orderNum} · ${money(o.totalCents)}${o.reservation ? " · confirmar fecha" : o.isZellePending ? " · falta comprobante Zelle" : ""}`,
    preview: `${name} — ${items}`,
    body: `<p style="margin:0 0 12px"><b>${o.isZellePending ? "Pedido iniciado · sin comprobante" : "Nuevo pedido"} ${o.orderNum}</b></p>
      <table style="font-size:14px;line-height:1.7">
        <tr><td style="color:#8a6a52;padding-right:12px">Cliente</td><td><b>${name}</b> · ${email}</td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Pedido</td><td>${items}</td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Total</td><td><b>${money(o.totalCents)}</b></td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Pago</td><td>${payValue}</td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Entrega</td><td>${o.fulfillment === "delivery" ? "Delivery" : "Pickup"}${o.pickupDate ? " · " + escapeHtml(o.pickupDate) : ""} · ${timeSlotLabel(o.timeSlot)}</td></tr>
      </table>
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/admin", o.isZellePending ? "Ver pedido pendiente en el panel" : "Abrir el obrador")}</p>`,
  };
}

export function dateConfirmedEmail(
  orderNum: string,
  date: string,
  fulfillment: "pickup" | "delivery",
  needsPayment = false,
  orderId?: string,
  locale: Locale = "es",
  timeSlot?: TimeSlot | null,
  zelleOnly = false,
  totalCents?: number,
  deliveryWindow?: { deliveryWindowStart?: string; deliveryWindowEnd?: string }
) {
  date = escapeHtml(serviceDateLabel(date, locale));
  const slotText = `<p style="margin:0 0 12px">${locale === 'en' ? 'Time of day' : 'Franja'}: <b>${escapeHtml(orderTimeWindowLabel({ ...deliveryWindow, fulfillment, timeSlot }, locale))}</b> · ${locale === 'en' ? 'New York time' : 'Hora de Nueva York'}</p>`;
  const payUrl = orderId ? `${siteUrl()}/app/pay?order=${encodeURIComponent(orderId)}` : `${siteUrl()}/app/orders`;
  const amount = typeof totalCents === "number" && Number.isSafeInteger(totalCents) && totalCents > 0 ? money(totalCents) : null;
  if (locale === "en") {
    return {
    correo: "fecha-confirmada" as const,
      locale,
      subject: needsPayment ? `Delivery date confirmed — payment pending (${orderNum})` : `Date confirmed for your order ${orderNum} 📅`,
      preview: `We confirmed ${fulfillment === "delivery" ? "delivery" : "pickup"} for ${date}.`,
      body: `<p style="margin:0 0 12px">Done! We confirmed the date for your order <b>${orderNum}</b>.</p>
      <p style="margin:0 0 12px">📅 <b>${date}</b> — ${fulfillment === "delivery" ? "we'll deliver it that day" : "we'll see you for pickup"}.</p>
      ${slotText}
      ${needsPayment ? `<p style="margin:0 0 12px">The delivery date is confirmed, but <b>payment is still pending</b>${amount ? ` (${amount})` : ""}. You can now pay ${zelleOnly ? "by Zelle" : "(card or Zelle)"}. If you already paid, check the latest status before paying again.</p>` : ""}
      <p style="margin:16px 0 0">${cta(needsPayment ? payUrl : siteUrl() + "/app/orders", needsPayment ? (zelleOnly ? "View Zelle payment instructions" : "Complete payment") : "View my order")}</p>`,
    };
  }
  return {
    correo: "fecha-confirmada" as const,
    locale,
    subject: needsPayment ? `Entrega confirmada — pago pendiente (${orderNum})` : `Fecha confirmada para tu pedido ${orderNum} 📅`,
    preview: `Confirmamos ${fulfillment === "delivery" ? "la entrega" : "el retiro"} para el ${date}.`,
    body: `<p style="margin:0 0 12px">¡Listo! Confirmamos la fecha de tu pedido <b>${orderNum}</b>.</p>
      <p style="margin:0 0 12px">📅 <b>${date}</b> — ${fulfillment === "delivery" ? "te lo entregamos ese día" : "te esperamos para el retiro"}.</p>
      ${slotText}
      ${needsPayment ? `<p style="margin:0 0 12px">La fecha de entrega está confirmada, pero <b>el pago sigue pendiente</b>${amount ? ` (${amount})` : ""}. Ya puedes pagar ${zelleOnly ? "por Zelle" : "(tarjeta o Zelle)"}. Si ya pagaste, revisa el estado antes de volver a pagar.</p>` : ""}
      <p style="margin:16px 0 0">${cta(needsPayment ? payUrl : siteUrl() + "/app/orders", needsPayment ? (zelleOnly ? "Ver datos de pago Zelle" : "Completar pago") : "Ver mi pedido")}</p>`,
  };
}

/** Order cancelled (with optional refund). Customer-facing. */
export function orderCancelledEmail(orderNum: string, refundedCents: number | null, isOnline: boolean, locale: Locale = "es", cancellationReason?: string | null) {
  const amount = refundedCents != null ? money(refundedCents) : "";
  const reason = cancellationReason?.trim();
  const reasonBlock = reason
    ? `<p style="margin:0 0 12px"><b>${locale === "en" ? "Reason for cancellation" : "Motivo de cancelación"}:</b><br />${escapeHtml(reason).replace(/\r?\n/g, "<br />")}</p>`
    : "";
  if (locale === "en") {
    const body = refundedCents != null
      ? `<p style="margin:0 0 12px">We cancelled your order <b>${orderNum}</b> ${isOnline ? "and initiated a refund of" : "and will arrange a refund of"} <b>${amount}</b>.</p>
         <p style="margin:0">${isOnline ? "The amount will return to your payment method within a few business days." : "We will contact you to coordinate the refund through your original payment method. This email does not confirm that the money has been returned."} Thanks for understanding. 🥐</p>`
      : `<p style="margin:0 0 12px">We cancelled your order <b>${orderNum}</b>.</p>
         <p style="margin:0">If you have any questions, reply to this email. Thanks for understanding. 🥐</p>`;
    return {
    correo: "pedido-cancelado" as const,
      locale,
      subject: `Your order ${orderNum} was cancelled`,
      preview: refundedCents != null ? (isOnline ? `Order ${orderNum} cancelled; refund initiated.` : `Order ${orderNum} cancelled; refund to be arranged.`) : `We cancelled order ${orderNum}.`,
      body: body.replace("</p>", () => `</p>${reasonBlock}`),
    };
  }
  const body = refundedCents != null
    ? `<p style="margin:0 0 12px">Cancelamos tu pedido <b>${orderNum}</b> ${isOnline ? "e iniciamos el reembolso de" : "y coordinaremos la devolución de"} <b>${amount}</b>.</p>
       <p style="margin:0">${isOnline ? "El importe volverá a tu método de pago en unos días hábiles." : "Te contactaremos para coordinar la devolución por el medio de pago original. Este correo no confirma que el dinero ya se haya devuelto."} Gracias por tu comprensión. 🥐</p>`
    : `<p style="margin:0 0 12px">Cancelamos tu pedido <b>${orderNum}</b>.</p>
       <p style="margin:0">Ante cualquier duda, responde este correo. Gracias por tu comprensión. 🥐</p>`;
  return {
    correo: "pedido-cancelado" as const,
    locale,
    subject: `Tu pedido ${orderNum} fue cancelado`,
    preview: refundedCents != null ? (isOnline ? `Pedido ${orderNum} cancelado; reembolso iniciado.` : `Pedido ${orderNum} cancelado; devolución por coordinar.`) : `Cancelamos el pedido ${orderNum}.`,
    body: body.replace("</p>", () => `</p>${reasonBlock}`),
  };
}

/**
 * Automatic payment reminder (daily cron). `kind`:
 *  - "pickup-expiring": unpaid pickup that will auto-cancel in ~24h.
 *  - "delivery-ready": confirmed-date delivery still unpaid.
 */
export function paymentReminderEmail(
  orderNum: string,
  totalCents: number,
  orderId: string,
  kind: "pickup-expiring" | "delivery-ready",
  locale: Locale = "es"
) {
  const payUrl = `${siteUrl()}/app/pay?order=${encodeURIComponent(orderId)}`;
  if (locale === "en") {
    const msg =
      kind === "pickup-expiring"
        ? `Your order <b>${orderNum}</b> (${money(totalCents)}) is still unpaid. Complete the payment to keep it — unpaid orders are cancelled automatically after 48 hours.`
        : `The date for your order <b>${orderNum}</b> is confirmed and payment (${money(totalCents)}) is now open. Pay to lock in your batch.`;
    return {
    correo: "recordatorio-pago" as const,
      locale,
      subject: kind === "pickup-expiring" ? `Your order ${orderNum} needs payment ⏳` : `Reminder: pay your order ${orderNum} 🥐`,
      preview: `Order ${orderNum} · ${money(totalCents)} pending payment.`,
      body: `<p style="margin:0 0 12px">${msg}</p>
      <p style="margin:16px 0 0">${cta(payUrl, "Pay now")}</p>`,
    };
  }
  const msg =
    kind === "pickup-expiring"
      ? `Tu pedido <b>${orderNum}</b> (${money(totalCents)}) sigue sin pagar. Completa el pago para mantenerlo — los pedidos sin pagar se cancelan solos a las 48 horas.`
      : `La fecha de tu pedido <b>${orderNum}</b> ya está confirmada y el pago (${money(totalCents)}) está habilitado. Paga para asegurar tu horneada.`;
  return {
    correo: "recordatorio-pago" as const,
    locale,
    subject: kind === "pickup-expiring" ? `Tu pedido ${orderNum} espera el pago ⏳` : `Recordatorio: paga tu pedido ${orderNum} 🥐`,
    preview: `Pedido ${orderNum} · ${money(totalCents)} pendiente de pago.`,
    body: `<p style="margin:0 0 12px">${msg}</p>
      <p style="margin:16px 0 0">${cta(payUrl, "Pagar ahora")}</p>`,
  };
}

/** Weekly-subscription order created (Mondays). Customer-facing. */
export function subscriptionOrderEmail(orderNum: string, totalCents: number, orderId: string, locale: Locale = "es", fulfillment: "pickup" | "delivery" = "pickup") {
  if (fulfillment === "delivery") return {
    correo: "pedido-semanal" as const, locale,
    subject: locale === "en" ? `Weekly order ${orderNum}: delivery under review` : `Pedido semanal ${orderNum}: entrega por confirmar`,
    preview: locale === "en" ? "We will confirm delivery before requesting payment." : "Confirmaremos la entrega antes de solicitar el pago.",
    body: locale === "en"
      ? `<p>Your weekly order <b>${escapeHtml(orderNum)}</b> is saved · ${money(totalCents)}.</p><p>We will review your address and delivery date before requesting payment. Please do not pay yet. There is no automatic charge.</p><p>${cta(siteUrl() + "/app/orders", "View my order")}</p>`
      : `<p>Tu pedido semanal <b>${escapeHtml(orderNum)}</b> está registrado · ${money(totalCents)}.</p><p>Revisaremos tu dirección y la fecha de entrega antes de solicitar el pago. Todavía no pagues. No hay ningún cobro automático.</p><p>${cta(siteUrl() + "/app/orders", "Ver mi pedido")}</p>`,
  };
  const payUrl = `${siteUrl()}/app/pay?order=${encodeURIComponent(orderId)}`;
  if (locale === "en") {
    return {
    correo: "pedido-semanal" as const,
      locale,
      subject: `Your weekly order is reserved 🥐 (${orderNum})`,
      preview: `We reserved your weekly medialunas — ${money(totalCents)}.`,
      body: `<p style="margin:0 0 12px">Your weekly subscription is in! We reserved order <b>${orderNum}</b> (${money(totalCents)}) for this week's batch.</p>
      <p style="margin:0 0 12px">Pay to confirm it. If you want to skip a week, contact us to cancel this order. Creating the order does not charge you automatically. You can pause the subscription anytime from “My account”.</p>
      <p style="margin:16px 0 0">${cta(payUrl, "Pay this week's order")}</p>`,
    };
  }
  return {
    correo: "pedido-semanal" as const,
    locale,
    subject: `Tu pedido semanal está reservado 🥐 (${orderNum})`,
    preview: `Reservamos tus medialunas de la semana — ${money(totalCents)}.`,
    body: `<p style="margin:0 0 12px">¡Llegó tu suscripción semanal! Reservamos el pedido <b>${orderNum}</b> (${money(totalCents)}) para la horneada de esta semana.</p>
      <p style="margin:0 0 12px">Págalo para confirmarlo. Si quieres saltarte esta semana, contáctanos para cancelar el pedido. Crear el pedido no genera un cobro automático. Puedes pausar la suscripción cuando quieras desde “Mi cuenta”.</p>
      <p style="margin:16px 0 0">${cta(payUrl, "Pagar el pedido de la semana")}</p>`,
  };
}

/** Refund processed (full or partial). Customer-facing. */
export function refundEmail(orderNum: string, amountCents: number, isPartial: boolean, isOnline: boolean, locale: Locale = "es") {
  if (locale === "en") {
    return {
    correo: "reembolso" as const,
      locale,
      subject: `Refund for your order ${orderNum}`,
      preview: isOnline ? `Refund initiated for order ${orderNum}.` : `Refund to be arranged for order ${orderNum}.`,
      body: `<p style="margin:0 0 12px">${isOnline ? "We initiated" : "We will arrange"} ${isPartial ? "a partial refund" : "the refund"} of your order <b>${orderNum}</b> for <b>${money(amountCents)}</b>.</p>
        <p style="margin:0">${isOnline ? "The amount will return to your payment method within a few business days." : "We will contact you to coordinate the return of the funds. This email does not confirm that the money has been returned."} Thanks 🥐</p>`,
    };
  }
  return {
    correo: "reembolso" as const,
    locale,
    subject: `Reembolso de tu pedido ${orderNum}`,
    preview: isOnline ? `Reembolso iniciado para el pedido ${orderNum}.` : `Devolución por coordinar para el pedido ${orderNum}.`,
    body: `<p style="margin:0 0 12px">${isOnline ? "Iniciamos" : "Coordinaremos"} ${isPartial ? "un reembolso parcial" : "el reembolso"} de tu pedido <b>${orderNum}</b> por <b>${money(amountCents)}</b>.</p>
      <p style="margin:0">${isOnline ? "El importe volverá a tu método de pago en unos días hábiles." : "Te contactaremos para coordinar la devolución. Este correo no confirma que el dinero ya se haya devuelto."} Gracias 🥐</p>`,
  };
}

/**
 * El pedido cambió desde el panel. Customer-facing.
 *
 * Lleva el detalle nuevo entero, y no sólo "tu pedido cambió": el cliente
 * recibe esto sin haberlo pedido, así que tiene que poder comprobar de un
 * vistazo que lo que dice el correo es lo que él acordó por teléfono.
 *
 * `dueCents` es la diferencia por cobrar cuando el pedido creció después de
 * pagarse. Se dice claramente que **no se le cobró nada**: recibir un correo de
 * "debes $12" sin saber si ya te lo sacaron de la tarjeta es exactamente el
 * tipo de susto que no queremos causar.
 */
export function orderEditedEmail(
  orderNum: string,
  lines: { productId?: string; name: string; qty: number; lineTotalCents: number }[],
  totalCents: number,
  money_: { refundCents?: number; dueCents?: number; refundOnline?: boolean },
  locale: Locale = "es"
) {
  const en = locale === "en";
  const rows = lines
    .map(
      (l) =>
        `<tr><td style="padding:4px 0">${escapeHtml(orderItemName(l, locale))} × ${fmtQty(l.qty)}</td>` +
        `<td style="padding:4px 0;text-align:right">${money(l.lineTotalCents)}</td></tr>`
    )
    .join("");
  const tabla = `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 12px">${rows}
      <tr><td style="padding:8px 0 0;border-top:1px solid rgba(59,10,10,.15);font-weight:700">${en ? "Total" : "Total"}</td>
      <td style="padding:8px 0 0;border-top:1px solid rgba(59,10,10,.15);text-align:right;font-weight:700">${money(totalCents)}</td></tr></table>`;

  const refund = money_.refundCents && money_.refundCents > 0
    ? en
      ? money_.refundOnline === false
        ? `<p>We will contact you to arrange a refund of <b>${money(money_.refundCents)}</b>. The money has not been returned automatically.</p>`
        : `<p style="margin:0 0 12px">We're refunding <b>${money(money_.refundCents)}</b> — it'll be back in your account within a few business days.</p>`
      : money_.refundOnline === false
        ? `<p>Te contactaremos para coordinar una devolución de <b>${money(money_.refundCents)}</b>. El dinero no se ha devuelto automáticamente.</p>`
        : `<p style="margin:0 0 12px">Te devolvemos <b>${money(money_.refundCents)}</b> — lo verás de vuelta en unos días hábiles.</p>`
    : "";
  const due = money_.dueCents && money_.dueCents > 0
    ? en
      ? `<p style="margin:0 0 12px">There's <b>${money(money_.dueCents)}</b> left to pay. <b>We have not charged this additional amount automatically</b> — we'll sort it out with you directly.</p>`
      : `<p style="margin:0 0 12px">Queda una diferencia de <b>${money(money_.dueCents)}</b> por pagar. <b>No hemos cobrado esa diferencia automáticamente</b> — lo coordinamos contigo.</p>`
    : "";

  if (en) {
    return {
    correo: "pedido-actualizado" as const,
      locale,
      subject: `We updated your order ${orderNum}`,
      preview: `Your order ${orderNum} is now ${money(totalCents)}.`,
      body: `<p style="margin:0 0 12px">We updated your order <b>${orderNum}</b>. This is how it stands now:</p>
      ${tabla}${refund}${due}
      <p style="margin:0 0 12px">If something doesn't look right, just reply to this email.</p>
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/orders", "View my order")}</p>`,
    };
  }
  return {
    correo: "pedido-actualizado" as const,
    locale,
    subject: `Actualizamos tu pedido ${orderNum}`,
    preview: `Tu pedido ${orderNum} queda en ${money(totalCents)}.`,
    body: `<p style="margin:0 0 12px">Actualizamos tu pedido <b>${orderNum}</b>. Así queda:</p>
      ${tabla}${refund}${due}
      <p style="margin:0 0 12px">Si algo no cuadra, responde este correo y lo vemos.</p>
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/orders", "Ver mi pedido")}</p>`,
  };
}

/** Broadcast announcement to subscribers (subject + free-text body from the obrador). */
export function announcementEmail(subject: string, message: string, locale: Locale = "es", button?: { label: string; url: string }) {
  // Escape, then preserve the line breaks from the plain-text message.
  const html = escapeHtml(message)
    .split(/\n\n+/)
    .map((para) => `<p style="margin:0 0 12px">${para.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return {
    subject,
    locale,
    footerNote: locale === "en" ? "You received this email because you subscribed to our updates." : "Recibes este correo porque te suscribiste a nuestras novedades.",
    preview: escapeHtml(message.replace(/\s+/g, " ").trim().slice(0, 140)),
    body: `${html}
      ${button && !button.url ? "" : `<p style="margin:16px 0 0">${cta(escapeHtml(button?.url || siteUrl() + "/app"), escapeHtml(button?.label || (locale === "en" ? "Shop now" : "Ver la tienda")))}</p>`}`,
  };
}

/** The preview uses the same brand shell; it never records or sends an email. */
export function previewAnnouncement(subject: string, message: string, locale: Locale, button?: { label: string; url: string }) {
  const mail = announcementEmail(subject, message, locale, button);
  const content = `${mail.body}<p style="margin-top:24px;font-size:12px">${locale === "en" ? "Unsubscribe from these updates" : "Dejar de recibir estas novedades"}</p>`;
  return { subject: mail.subject, html: shell(content, mail.preview, locale, mail.footerNote) };
}

/**
 * Team invitation: someone with no account is asked to join as admin / editor /
 * driver. Everything person-supplied goes through escapeHtml — this mail is read
 * by a teammate as trustworthy, so it must never carry someone else's markup.
 */
/**
 * `invitedBy` es un NOMBRE, no una dirección: el asunto decía
 * "luna@notacroissant.com te invitó a…" y la casilla de quien invita viajaba en
 * cada invitación. Si llega vacío la carta dice "Te invitaron" y no enseña
 * nada — ver `inviterLabel` en lib/invites.
 */
export function teamInviteEmail(role: string, url: string, invitedBy: string, locale: Locale = "es") {
  const by = escapeHtml(invitedBy);
  const safeUrl = encodeURI(url);
  const en = locale === "en";
  const roleName = (en ? ROLE_EN : ROLE_ES)[role as UserRole] ?? role;
  const blurb = (en ? ROLE_BLURB_EN : ROLE_BLURB_ES)[role as UserRole] ?? "";

  // A cream panel with a gold rule down the side: it reads as a card even with
  // images blocked, which is how most people will open this.
  const roleCard = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0">
      <tr>
        <td style="width:4px;background:#e0a458;border-radius:4px 0 0 4px"></td>
        <td style="background:#f5efe4;border-radius:0 12px 12px 0;padding:16px 18px">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#b4532a">${en ? "Your role" : "Tu rol"}</div>
          <div style="font-size:17px;font-weight:800;margin-top:3px;text-transform:capitalize">${roleName}</div>
          <div style="font-size:13.5px;line-height:1.55;color:rgba(59,10,10,.75);margin-top:6px">${blurb}</div>
        </td>
      </tr>
    </table>`;

  const eyebrow = `<div style="font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#b4532a">${
    en ? "Team invitation" : "Invitación al equipo"
  }</div>`;

  if (en) {
    return {
    correo: "invitacion-equipo" as const,
      locale,
      footerNote: "You got this because someone on the team invited you.",
      subject: by ? `${by} invited you to Not a Croissant 🥐` : `You've been invited to Not a Croissant 🥐`,
      preview: `Join as ${roleName} — pick a password and you're in.`,
      body: `${eyebrow}
      <div style="font-size:26px;font-weight:800;line-height:1.1;margin:6px 0 12px">Come bake with us</div>
      <p style="margin:0 0 4px">${by ? `<b>${by}</b> invited you` : "You've been invited"} to join the <b>Not a Croissant</b> team.</p>
      ${roleCard}
      <p style="margin:0 0 4px">Tap below and pick a password. That's it — no forms.</p>
      <p style="margin:14px 0 0">${cta(safeUrl, "Accept the invitation")}</p>
      <p style="margin:18px 0 0;font-size:12.5px;color:#8a6a52">The link works once and expires in 7 days. If you weren't expecting this, you can ignore this email.</p>`,
    };
  }
  return {
    correo: "invitacion-equipo" as const,
    locale,
    footerNote: "Te llegó porque alguien del equipo te invitó.",
    subject: by ? `${by} te invitó a Not a Croissant 🥐` : `Te invitaron a Not a Croissant 🥐`,
    preview: `Sumate como ${roleName} — eliges una contraseña y listo.`,
    body: `${eyebrow}
      <div style="font-size:26px;font-weight:800;line-height:1.1;margin:6px 0 12px">Ven a hornear con nosotros</div>
      <p style="margin:0 0 4px">${by ? `<b>${by}</b> te invitó` : "Te invitaron"} a sumarte al equipo de <b>Not a Croissant</b>.</p>
      ${roleCard}
      <p style="margin:0 0 4px">Toca el botón y elige una contraseña. Eso es todo, no hay formularios.</p>
      <p style="margin:14px 0 0">${cta(safeUrl, "Aceptar la invitación")}</p>
      <p style="margin:18px 0 0;font-size:12.5px;color:#8a6a52">El link sirve una sola vez y vence en 7 días. Si no lo esperabas, puedes ignorar este email.</p>`,
  };
}

/** Weekly business digest for the obrador (owner-facing). */
export function weeklySummaryEmail(s: {
  paidCount: number;
  revenueCents: number;
  pendingCents: number;
  topProduct: string | null;
  expenseCents: number;
  netCents: number | null;
  periodStart?: string;
  periodEnd?: string;
  accountingComplete?: boolean;
  accountingNote?: string | null;
  buyers?: { current: number; previous: number; returning: number };
  /** What Stripe kept on the week's card sales (already subtracted from netCents). */
  stripeFeeCents?: number;
}) {
  const row = (label: string, value: string) =>
    `<tr><td style="color:#8a6a52;padding:4px 12px 4px 0">${label}</td><td style="text-align:right;font-weight:700">${value}</td></tr>`;
  return {
    correo: "resumen-semanal" as const,
    subject: `Resumen de la semana 🥐 · ${s.accountingComplete === false ? "contabilidad pendiente de revisión" : money(s.revenueCents)} · ${s.paidCount} pedidos`,
    preview: `${s.paidCount} pedidos · ${money(s.revenueCents)} registrados${s.netCents !== null && s.accountingComplete !== false ? ` · resultado ${money(s.netCents)}` : " · contabilidad incompleta"}`,
    body: `<p style="margin:0 0 12px">Tu semana en Not a Croissant${s.periodStart && s.periodEnd ? ` (${escapeHtml(s.periodStart)} al ${escapeHtml(s.periodEnd)}, Nueva York)` : " (últimos 7 días)"}:</p>
      ${s.accountingComplete === false ? `<p style="padding:12px;background:#fff0d9;border-radius:8px">${escapeHtml(s.accountingNote || "La contabilidad de este periodo está incompleta. Las cifras son parciales y el resultado no está disponible.")}</p>` : ""}
      <table style="width:100%;font-size:14px;line-height:1.7">
        ${row("Pedidos cobrados", String(s.paidCount))}
        ${s.buyers ? row("Compradores identificados con fecha de cobro", String(s.buyers.current)) +
          row("Compradores de la semana anterior", String(s.buyers.previous)) +
          row("De esta semana, con compras anteriores al lunes", String(s.buyers.returning)) : ""}
        ${row("Ingresos registrados", money(s.revenueCents))}
        ${s.stripeFeeCents ? row("Comisión de tarjeta", money(s.stripeFeeCents)) : ""}
        ${row("Gastos registrados", money(s.expenseCents))}
        ${s.netCents !== null && s.accountingComplete !== false ? row("Resultado registrado", `<span style="color:${s.netCents >= 0 ? "#4a7c59" : "#c0392b"}">${money(s.netCents)}</span>`) : row("Resultado registrado", "Pendiente de completar la contabilidad")}
        ${s.topProduct ? row("Más vendido", escapeHtml(s.topProduct)) : ""}
        ${s.pendingCents > 0 ? row("Por cobrar de pedidos de esa semana", money(s.pendingCents)) : ""}
      </table>
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/admin", "Abrir el panel")}</p>`,
  };
}

export function cartReminderEmail(locale: Locale) {
  const en = locale === "en";
  return {
    correo: "recordatorio-carrito" as const, locale,
    subject: en ? "A little reminder from NOT." : "Un recordatorio de NOT.",
    preview: en ? "Here’s the cart reminder you requested." : "Este es el aviso que pediste sobre tu carrito.",
    body: `<p>${en ? "You asked us to remind you about your medialunas. If you’d like to pick up where you left off, open this link in the same browser you used yesterday." : "Nos pediste que te recordáramos tus medialunas. Si quieres retomar tu compra, abre este enlace en el mismo navegador que usaste ayer."}</p>
      <p style="margin:20px 0">${cta(siteUrl() + "/app/checkout", en ? "Return to my cart" : "Volver a mi carrito")}</p>
      <p>${en ? "With love," : "Con cariño,"}<br>NOT A CROISSANT</p>`,
    footerNote: en ? "You requested this one-time email at checkout. No items or dates were reserved." : "Pediste este único correo al comprar. No se reservaron productos ni fechas.",
  };
}

export function newsletterWelcomeEmail(locale: Locale = "es") {
  if (locale === "en") {
    return {
    correo: "bienvenida-lista" as const,
      locale,
      footerNote: "You received this email because you subscribed to our updates.",
      subject: `You're on the list 🥐 — Not a Croissant`,
      preview: "New flavors, special batches and news from NOT.",
      body: `<p style="margin:0 0 12px">Welcome to Not a Croissant!</p>
      <p style="margin:0 0 12px">You'll receive updates about new flavors, special batches and news from NOT.</p>
      <p style="margin:16px 0 0">${cta(siteUrl(), "See the menu")}</p>`,
    };
  }
  return {
    correo: "bienvenida-lista" as const,
    locale,
    footerNote: "Recibes este correo porque te suscribiste a nuestras novedades.",
    subject: `Estás en la lista 🥐 — Not a Croissant`,
    preview: "Nuevos sabores, horneadas especiales y novedades de NOT.",
    body: `<p style="margin:0 0 12px">¡Bienvenido/a a Not a Croissant!</p>
      <p style="margin:0 0 12px">Recibirás novedades sobre nuevos sabores, horneadas especiales y noticias de NOT.</p>
      <p style="margin:16px 0 0">${cta(siteUrl(), "Ver la carta")}</p>`,
  };
}



/** Verification codes should never appear in the email log or retry queue. */
export async function sendOrderVerificationCode(to: string, code: string, locale: Locale, requestId: string) {
  const key = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM;
  if (!key || !from) return false;
  const en = locale === "en";
  const subject = en ? "Your Not a Croissant verification code" : "Tu código de verificación de Not a Croissant";
  const heading = en ? "Enter this code on your order page" : "Introduce este código en la página de tu pedido";
  const note = en ? "This code expires in 10 minutes. If you did not request it, you can ignore this email." : "El código caduca en 10 minutos. Si no lo solicitaste, puedes ignorar este correo.";
  const content = `<p>${heading}</p><p style="font-size:26px;font-weight:bold">${escapeHtml(code)}</p><p>${note}</p>`;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `order-link-${requestId}` },
      body: JSON.stringify({ from: fromHeader(from), to, subject, html: shell(content, undefined, locale), text: htmlToText(content) }),
      signal: AbortSignal.timeout(15_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
