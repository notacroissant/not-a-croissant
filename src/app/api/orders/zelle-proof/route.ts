import { sendOrderNotification } from "@/lib/orderNotifications";
import { checkShopper } from "@/lib/botProtection";
import { NextResponse } from "next/server";
import { verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { sendEmail, zelleProofReceivedEmail } from "@/lib/email";
import { sendAdminPush } from "@/lib/push";
import { actorFrom, auditLog } from "@/lib/audit";
import { attachReceipt, processReceipt, receiptHash, receiptId, receiptUrl, ZelleProofError } from "@/lib/zelleProofServer";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const blocked = await checkShopper();
  if (blocked) return blocked;
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const rlIp = await rateLimit(`zelle-proof-ip:${clientIp(req)}`, 40, 60 * 60 * 1000);
  if (!rlIp.ok) return tooManyRequests(rlIp.retryAfterSec);
  const rl = await rateLimit(`zelle-proof:${decoded.uid}`, 30, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }

  try {
    const orderId = receiptId(body.orderId);
    const url = receiptUrl(body.url, decoded.uid, orderId);
    const { order, read } = await attachReceipt(orderId, url, receiptHash(body.sha256), decoded.uid);
    const actor = actorFrom(decoded);
    await auditLog({
      action: "order.zelle-proof", actor,
      summary: `El cliente adjuntó el comprobante de Zelle del pedido ${order.orderNum}`,
      meta: { orderId, orderNum: order.orderNum, previousAutomaticTipCents: order.tipSource === "zelle-receipt" ? order.tipCents ?? 0 : 0 }, flagged: false,
    });
    const result = read ? await processReceipt(read, actor) : { confirmed: false };
    if (!result.confirmed) {
      await sendOrderNotification(order.id, "receipt-received");
      if (order.customerEmail) {
        const mail = zelleProofReceivedEmail(order.orderNum, order.locale);
        await sendEmail({ orderId: order.id, to: order.customerEmail, ...mail });
      }
      await sendAdminPush(`Zelle por revisar ${order.orderNum}`, `${order.customerName} subió el comprobante`, { url: "/app/admin", type: "zelle" });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ZelleProofError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[zelle-proof] no se pudo guardar el comprobante", error);
    return NextResponse.json({ error: "No se pudo guardar el comprobante. Intenta de nuevo." }, { status: 500 });
  }
}

