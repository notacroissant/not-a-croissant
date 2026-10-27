import { NextResponse } from "next/server";
import { processEmailProviderEvents, recordEmailProviderEvent, verifyResendWebhook } from "@/lib/emailProviderWebhook";
export const runtime = "nodejs";
export const maxDuration = 30;
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Canal no configurado." }, { status: 503 });
  if (Number(req.headers.get("content-length")) > 64_000) return NextResponse.json({ error: "Solicitud no válida." }, { status: 413 });
  const body = await req.text();
  if (Buffer.byteLength(body, "utf8") > 64_000 || !verifyResendWebhook(body, req.headers, secret)) return NextResponse.json({ error: "Firma no válida." }, { status: 400 });
  let payload: unknown; try { payload = JSON.parse(body); } catch { return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 }); }
  try {
    await recordEmailProviderEvent(req.headers.get("svix-id")!, payload);
    await processEmailProviderEvents(5);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "No se pudo registrar el evento." }, { status: 503 }); }
}
