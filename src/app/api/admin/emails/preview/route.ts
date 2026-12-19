import { NextResponse } from "next/server";
import { verifyStaff } from "@/lib/firebase/admin";
import { esCorreoId, type CorreoId } from "@/lib/correos";
import { LOCALES, type Locale } from "@/lib/i18n";
import {
  cartReminderEmail,
  dateConfirmedEmail,
  newsletterWelcomeEmail,
  newOrderAdminEmail,
  orderCancelledEmail,
  orderConfirmationEmail,
  orderEditedEmail,
  paymentConfirmedEmail,
  paymentReminderEmail,
  refundEmail,
  shell,
  statusChangeEmail,
  subscriptionOrderEmail,
  teamInviteEmail,
  weeklySummaryEmail,
  zelleProofReceivedEmail,
} from "@/lib/email";

export const runtime = "nodejs";

/**
 * Cómo se ve un correo, de verdad.
 *
 * La vista previa la arma EL MISMO CÓDIGO QUE MANDA, con datos de ejemplo. La
 * alternativa —escribir en el panel una copia de cómo es cada correo— se
 * desincroniza el primer día que alguien cambie una frase en email.ts, y a
 * partir de ahí la pantalla enseña un correo que ya no existe. Aquí eso no
 * puede pasar: si cambia la plantilla, cambia lo que se ve.
 *
 * Y NO mira el interruptor a propósito: hay que poder leer un correo apagado
 * para decidir si encenderlo.
 */

/** Un pedido de mentira, con datos que se reconocen como ejemplo. */
const NUM = "NAC-EJEMPLO";
const TOTAL = 4800;

function armar(id: CorreoId, locale: Locale): { subject: string; body: string; preview?: string; footerNote?: string; locale?: Locale } | null {
  switch (id) {
    case "pedido-recibido":
      return orderConfirmationEmail(NUM, TOTAL, true, locale);
    case "comprobante-recibido":
      return zelleProofReceivedEmail(NUM, locale);
    case "pago-confirmado":
      return paymentConfirmedEmail(NUM, TOTAL, locale);
    case "fecha-confirmada":
      return dateConfirmedEmail(NUM, locale === "en" ? "Saturday, October 10" : "sábado 10 de octubre", "pickup", true, "ejemplo", locale);
    case "estado-listo":
      return statusChangeEmail(NUM, 2, "pickup", locale);
    case "estado-en-camino":
      return statusChangeEmail(NUM, 3, "delivery", locale);
    case "estado-entregado":
      return statusChangeEmail(NUM, 4, "delivery", locale);
    case "recordatorio-carrito": {
      const mail = cartReminderEmail(locale);
      return { ...mail, body: mail.body + '<p style="font-size:12px">' + (locale === "en" ? "Unsubscribe from these updates" : "Dejar de recibir estas novedades") + "</p>" };
    }
    case "recordatorio-pago":
      return paymentReminderEmail(NUM, TOTAL, "ejemplo", "delivery-ready", locale);
    case "pedido-semanal":
      return subscriptionOrderEmail(NUM, TOTAL, "ejemplo", locale);
    case "pedido-actualizado":
      return orderEditedEmail(
        NUM,
        [
          { name: "Medialuna de manteca", qty: 12, lineTotalCents: 3600 },
          { name: "Medialuna salada", qty: 6, lineTotalCents: 1200 },
        ],
        TOTAL,
        { refundCents: 600 },
        locale
      );
    case "pedido-cancelado":
      return orderCancelledEmail(NUM, TOTAL, true, locale);
    case "reembolso":
      return refundEmail(NUM, 1200, true, true, locale);
    case "bienvenida-lista":
      return newsletterWelcomeEmail(locale);
    case "nuevo-pedido":
      return newOrderAdminEmail({
        orderNum: NUM,
        customerName: "Ana Ejemplo",
        customerEmail: "ana@ejemplo.com",
        itemsText: "1 docena de manteca · ½ docena salada",
        totalCents: TOTAL,
        paymentMethod: "zelle",
        fulfillment: "delivery",
        pickupDate: "sábado 12 de septiembre",
        isZellePending: true,
      });
    case "resumen-semanal":
      return weeklySummaryEmail({
        paidCount: 14,
        buyers: { current: 12, previous: 10, returning: 4 },
        revenueCents: 62400,
        pendingCents: 4800,
        topProduct: "Medialuna de manteca",
        expenseCents: 18000,
        netCents: 42500,
        stripeFeeCents: 1900,
      });
    case "invitacion-equipo":
      return teamInviteEmail("admin", "https://notacroissant.com/app/invite/ejemplo", "Not a Croissant", locale);
    case "aviso-error":
      // Este no sale de una plantilla: lo arma notifyError.ts a mano. Se copia
      // su forma para que la pantalla no tenga un hueco donde los demás tienen
      // una vista previa.
      return {
        subject: "⚠️ Error en la página: stripe-webhook",
        preview: "Algo falló en el servidor y puede necesitar tu atención.",
        body: `<p style="margin:0 0 12px"><b>Algo falló en el servidor.</b></p>
          <p style="margin:0 0 12px">Dónde: <b>stripe-webhook</b></p>
          <pre style="margin:0;background:#f1e4d3;border-radius:8px;padding:10px;font-size:11px;white-space:pre-wrap;word-break:break-word">Error: ejemplo de lo que se vería aquí</pre>
          <p style="margin:12px 0 0;font-size:12px;color:#8a6a52">Si se repite, revisa los logs de Vercel. (Máx. 5 avisos por hora.)</p>`,
      };
  }
}

export async function GET(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const url = new URL(req.url);
  const id = url.searchParams.get("correo");
  const pedido = url.searchParams.get("idioma");
  const locale: Locale = (LOCALES as readonly string[]).includes(pedido ?? "") ? (pedido as Locale) : "es";
  if (!esCorreoId(id)) return NextResponse.json({ error: "Ese correo no existe" }, { status: 400 });

  const mail = armar(id, locale);
  if (!mail) return NextResponse.json({ error: "Ese correo no existe" }, { status: 400 });

  return NextResponse.json({
    asunto: mail.subject,
    html: shell(mail.body, mail.preview, mail.locale ?? locale, mail.footerNote),
  });
}
