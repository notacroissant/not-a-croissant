import "server-only";
import { siteBaseUrl } from "./site";

/**
 * Centralized transactional email via Resend. All sends are best-effort and
 * silently no-op when RESEND_API_KEY / RESEND_FROM are not configured, so the
 * app never breaks in dev or in a partially-configured environment.
 */

interface SendArgs {
  to: string;
  subject: string;
  /** Inner HTML — wrapped in the branded shell below. */
  body: string;
  /** Optional preheader (inbox preview text). */
  preview?: string;
}

/** Brand-styled HTML wrapper matching the site's cream/ink/terracotta palette. */
function shell(body: string, preview?: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#f5efe4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#3b0a0a">
${preview ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preview}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5efe4;padding:28px 0">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fffaf1;border-radius:20px;overflow:hidden;box-shadow:0 8px 30px rgba(59,10,10,.08)">
      <tr><td style="background:#3b0a0a;padding:22px 28px">
        <div style="font-size:20px;font-weight:800;color:#f5efe4;letter-spacing:.02em">Not a Croissant<span style="color:#e0a458">™</span></div>
        <div style="font-size:12px;color:#e0a458;font-style:italic;margin-top:2px">Medialunas · 72 horas · sin atajos</div>
      </td></tr>
      <tr><td style="padding:26px 28px;font-size:15px;line-height:1.6;color:#3b0a0a">
        ${body}
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid rgba(59,10,10,.1);font-size:11.5px;color:rgba(59,10,10,.55)">
        Not a Croissant · New York · Este correo se envió automáticamente por tu pedido.
      </td></tr>
    </table>
  </td></tr>
</table></body></html>`;
}

export async function sendEmail({ to, subject, body, preview }: SendArgs): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from || !to) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html: shell(body, preview) }),
    });
    if (!res.ok) {
      console.error("[email] Resend responded", res.status, await res.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (e) {
    console.error("[email] send failed", e);
    return false;
  }
}

const money = (cents: number) => "$" + (cents / 100).toFixed(2);

/** Small primary button used in some emails. */
function cta(href: string, label: string): string {
  return `<a href="${href}" style="display:inline-block;background:#c65d3b;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px;margin-top:6px">${label}</a>`;
}

const siteUrl = () => siteBaseUrl();

// ── Ready-made templates ─────────────────────────────────────────────

export function orderConfirmationEmail(orderNum: string, totalCents: number, isZelle: boolean) {
  return {
    subject: `Pedido ${orderNum} recibido — Not a Croissant`,
    preview: `Tu pedido ${orderNum} por ${money(totalCents)} fue registrado.`,
    body: `<p style="margin:0 0 12px">¡Gracias por tu pedido! 🥐</p>
      <p style="margin:0 0 12px">Registramos el pedido <b>${orderNum}</b> por un total de <b>${money(totalCents)}</b>.</p>
      ${
        isZelle
          ? `<p style="margin:0 0 12px">Recibimos tu pago por <b>Zelle</b>. En cuanto verifiquemos el comprobante te confirmamos y tu medialuna entra a su proceso de 72 horas.</p>`
          : `<p style="margin:0 0 12px">Tu medialuna empieza su proceso de 72 horas — sin atajos.</p>`
      }
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/orders", "Ver estado del pedido")}</p>`,
  };
}

export function statusChangeEmail(orderNum: string, status: 2 | 3 | 4, fulfillment: "pickup" | "delivery") {
  const map = {
    2: {
      subject: `Tu pedido ${orderNum} está listo 🥐`,
      msg:
        fulfillment === "delivery"
          ? "¡Tus medialunas están listas! Salen a reparto en breve."
          : "¡Tus medialunas están listas para pickup! Te esperamos.",
    },
    3: {
      subject: `Tu pedido ${orderNum} va en camino 🚗`,
      msg: "Tu pedido salió a reparto — llega pronto a tu puerta.",
    },
    4: {
      subject: `Tu pedido ${orderNum} fue entregado ✓`,
      msg: "¡Entregado! Gracias por elegir Not a Croissant. A disfrutar 🥐",
    },
  } as const;
  const m = map[status];
  return {
    subject: m.subject,
    preview: m.msg,
    body: `<p style="margin:0 0 12px">${m.msg}</p><p style="margin:0">Pedido <b>${orderNum}</b>.</p>`,
  };
}

export function zelleProofReceivedEmail(orderNum: string) {
  return {
    subject: `Recibimos tu comprobante — pedido ${orderNum}`,
    preview: `Estamos verificando tu pago por Zelle del pedido ${orderNum}.`,
    body: `<p style="margin:0 0 12px">¡Gracias! Recibimos el comprobante de tu pago por <b>Zelle</b> para el pedido <b>${orderNum}</b>.</p>
      <p style="margin:0">Lo verificamos a la brevedad y te confirmamos. Tu medialuna ya está en camino a su proceso de 72 horas.</p>`,
  };
}

export function paymentConfirmedEmail(orderNum: string, totalCents: number) {
  return {
    subject: `Pago confirmado — pedido ${orderNum} ✓`,
    preview: `Confirmamos tu pago de ${money(totalCents)} del pedido ${orderNum}.`,
    body: `<p style="margin:0 0 12px">✓ Confirmamos tu pago de <b>${money(totalCents)}</b> para el pedido <b>${orderNum}</b>.</p>
      <p style="margin:0">¡Todo listo! Te avisamos cuando tu horneada esté en marcha.</p>`,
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
  isZellePending: boolean;
  reservation?: boolean;
}) {
  const payLabel: Record<string, string> = { card: "Tarjeta", apple: "Apple Pay", google: "Google Pay", zelle: "Zelle" };
  const payValue = o.reservation
    ? "Reserva — paga al confirmar la fecha"
    : (payLabel[o.paymentMethod] ?? o.paymentMethod) + (o.isZellePending ? " — <b>pendiente de verificar comprobante</b>" : "");
  return {
    subject: `🥐 Nuevo pedido ${o.orderNum} · ${money(o.totalCents)}${o.reservation ? " · confirmar fecha" : o.isZellePending ? " · verificar Zelle" : ""}`,
    preview: `${o.customerName} — ${o.itemsText}`,
    body: `<p style="margin:0 0 12px"><b>Nuevo pedido ${o.orderNum}</b></p>
      <table style="font-size:14px;line-height:1.7">
        <tr><td style="color:#8a6a52;padding-right:12px">Cliente</td><td><b>${o.customerName}</b> · ${o.customerEmail}</td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Pedido</td><td>${o.itemsText}</td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Total</td><td><b>${money(o.totalCents)}</b></td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Pago</td><td>${payValue}</td></tr>
        <tr><td style="color:#8a6a52;padding-right:12px">Entrega</td><td>${o.fulfillment === "delivery" ? "Delivery" : "Pickup"}${o.pickupDate ? " · " + o.pickupDate : ""}</td></tr>
      </table>
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/admin", "Abrir el obrador")}</p>`,
  };
}

export function dateConfirmedEmail(
  orderNum: string,
  date: string,
  fulfillment: "pickup" | "delivery",
  needsPayment = false,
  orderId?: string
) {
  const payUrl = orderId ? `${siteUrl()}/app/pay?order=${encodeURIComponent(orderId)}` : `${siteUrl()}/app/orders`;
  return {
    subject: `Fecha confirmada para tu pedido ${orderNum} 📅`,
    preview: `Confirmamos ${fulfillment === "delivery" ? "la entrega" : "el retiro"} para el ${date}.`,
    body: `<p style="margin:0 0 12px">¡Listo! Confirmamos la fecha de tu pedido <b>${orderNum}</b>.</p>
      <p style="margin:0 0 12px">📅 <b>${date}</b> — ${fulfillment === "delivery" ? "te lo entregamos ese día" : "te esperamos para el retiro"}.</p>
      ${needsPayment ? `<p style="margin:0 0 12px">Ya podés <b>completar el pago</b> (tarjeta o Zelle) para que tu pedido entre a producción.</p>` : ""}
      <p style="margin:16px 0 0">${cta(needsPayment ? payUrl : siteUrl() + "/app/orders", needsPayment ? "Pagar ahora" : "Ver mi pedido")}</p>`,
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Broadcast announcement to subscribers (subject + free-text body from the obrador). */
export function announcementEmail(subject: string, message: string) {
  // Escape, then preserve the line breaks from the plain-text message.
  const html = escapeHtml(message)
    .split(/\n\n+/)
    .map((para) => `<p style="margin:0 0 12px">${para.replace(/\n/g, "<br>")}</p>`)
    .join("");
  return {
    subject,
    preview: message.replace(/\s+/g, " ").trim().slice(0, 140),
    body: `${html}
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app", "Ver la tienda")}</p>`,
  };
}

/** Weekly business digest for the obrador (owner-facing). */
export function weeklySummaryEmail(s: {
  paidCount: number;
  revenueCents: number;
  pendingCents: number;
  topProduct: string | null;
  expenseCents: number;
  netCents: number;
}) {
  const row = (label: string, value: string) =>
    `<tr><td style="color:#8a6a52;padding:4px 12px 4px 0">${label}</td><td style="text-align:right;font-weight:700">${value}</td></tr>`;
  return {
    subject: `Resumen de la semana 🥐 · ${money(s.revenueCents)} · ${s.paidCount} pedidos`,
    preview: `${s.paidCount} pedidos · ${money(s.revenueCents)} · neto ${money(s.netCents)}`,
    body: `<p style="margin:0 0 12px">Tu semana en Not a Croissant (últimos 7 días):</p>
      <table style="width:100%;font-size:14px;line-height:1.7">
        ${row("Pedidos pagados", String(s.paidCount))}
        ${row("Ingresos", money(s.revenueCents))}
        ${row("Gastos", money(s.expenseCents))}
        ${row("Ganancia neta", `<span style="color:${s.netCents >= 0 ? "#4a7c59" : "#c0392b"}">${money(s.netCents)}</span>`)}
        ${s.topProduct ? row("Más vendido", s.topProduct) : ""}
        ${s.pendingCents > 0 ? row("Por cobrar", money(s.pendingCents)) : ""}
      </table>
      <p style="margin:16px 0 0">${cta(siteUrl() + "/app/admin", "Abrir el panel")}</p>`,
  };
}

export function newsletterWelcomeEmail() {
  return {
    subject: `Estás en la lista 🥐 — Not a Croissant`,
    preview: "Te avisamos primero de cada horneada y las novedades.",
    body: `<p style="margin:0 0 12px">¡Bienvenido/a a Not a Croissant!</p>
      <p style="margin:0 0 12px">Vas a ser de los primeros en enterarte de cada horneada, los pedidos abiertos y las novedades.</p>
      <p style="margin:16px 0 0">${cta(siteUrl(), "Ver la carta")}</p>`,
  };
}
