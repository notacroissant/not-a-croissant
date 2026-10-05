import { NextResponse } from "next/server";
import { verifyBearer } from "@/lib/firebase/admin";
import { redeemGuest, GuestAccessError } from "@/lib/guest";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const rl = await rateLimit(`guest-access:${clientIp(req)}`, 20, 60_000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
  const body = await req.json().catch(() => null);
  if (typeof body?.token !== "string") return NextResponse.json({ error: "Enlace inválido." }, { status: 400 });
  try { return NextResponse.json(await redeemGuest(body.token, await verifyBearer(req.headers.get("authorization"))), { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return NextResponse.json({ error: e instanceof GuestAccessError ? e.message : "No se pudo abrir el pedido. Inténtalo de nuevo.", code: e instanceof GuestAccessError ? e.code : "ACCESS_FAILED" }, { status: 403 }); }
}
