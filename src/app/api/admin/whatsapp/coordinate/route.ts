import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { InboxError } from "@/lib/whatsappInbox";
import { coordinationPreview, sendCoordination } from "@/lib/whatsappCoordinationServer";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function handle(req: Request, send: boolean) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return json({ error: "Sin permiso" }, 403);
  const limited = await rateLimit(`whatsapp-coordinate-${user.uid}`, 30, 60000);
  if (!limited.ok) return tooManyRequests(limited.retryAfterSec);
  try {
    const profile = (await adminDb().doc(`users/${user.uid}`).get()).data();
    const actor = { uid: user.uid, email: user.email, name: String(profile?.name || user.name || "Equipo NOT") };
    if (!send) return json(await coordinationPreview(new URL(req.url).searchParams.get("orderId") || "", actor));
    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ error: "Solicitud inválida." }, 400);
    return json(await sendCoordination(String(payload.orderId || ""), payload, actor));
  } catch (error) {
    return json({ error: error instanceof InboxError ? error.message : "No se pudo confirmar la acción. Revisa el estado antes de intentar otro envío." }, error instanceof InboxError ? error.status : 503);
  }
}
export const GET = (req: Request) => handle(req, false);
export const POST = (req: Request) => handle(req, true);
