import { orderDeliveryWindow } from "@/lib/serviceSchedule";
import { NextResponse } from "next/server";
import { verifyAdmin, adminDb } from "@/lib/firebase/admin";
import { sendEmail, escapeHtml } from "@/lib/email";
import { coordinationMessage } from "@/lib/whatsappCoordination";
import { NOT_WHATSAPP_PHONE, waLink } from "@/lib/whatsapp";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import type { Order } from "@/lib/types";

export async function POST(req: Request) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return NextResponse.json({error:"Sin permiso"}, {status:403});
  const limit = await rateLimit("coordination-email-" + admin.uid, 30, 60000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  const payload = await req.json().catch(() => null);
  if (typeof payload?.orderId !== "string" || !/^[\w-]{1,128}$/.test(payload.orderId)) return NextResponse.json({error:"Pedido inválido"}, {status:400});
  const snap = await adminDb().collection("orders").doc(payload.orderId).get();
  if (!snap.exists) return NextResponse.json({error:"Pedido no encontrado"}, {status:404});
  const order = {...snap.data(), id:snap.id} as Order;
  if (orderDeliveryWindow(order)) return NextResponse.json({error:"El pedido tiene horario fijo de reparto."}, {status:409});
  const locale = coordinationMessage(order).locale;
  if (!locale || !order.customerEmail || order.cancelledAt || order.paymentStatus === "refunded" || order.status >= 4) return NextResponse.json({error:"Revisa el correo, el idioma y el estado del pedido."}, {status:409});
  const es = locale === "es";
  const ref = escapeHtml(order.orderNum);
  const pickup = order.fulfillment === "pickup";
  const link = waLink(NOT_WHATSAPP_PHONE, es ? `Hola, quiero coordinar mi pedido ${order.orderNum}.` : `Hi, I'd like to arrange my order ${order.orderNum}.`)!;
  const body = es ? `Hola, ${escapeHtml(order.customerName)}. Escríbenos por WhatsApp para acordar el horario de ${pickup ? "recogida" : "entrega"} de tu pedido ${ref}.` : `Hi ${escapeHtml(order.customerName)}, message us on WhatsApp to arrange a ${pickup ? "pickup" : "delivery"} time for order ${ref}.`;
  const ok = await sendEmail({orderId:snap.id, to:order.customerEmail, locale, subject:(es ? "Coordinemos tu pedido " : "Let's arrange your order ") + order.orderNum, body:`<p>${body}</p><p><a href="${escapeHtml(link)}">${es ? "Escribir a NOT por WhatsApp" : "Message NOT on WhatsApp"}</a></p>`, dedupeKey:`coordination-email:${order.customerEmail}:${locale}:${order.fulfillment}`});
  return NextResponse.json(ok ? {ok:true} : {error:"No se pudo confirmar el envío. Revisa el historial de correos."}, {status:ok ? 200 : 503});
}
