import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runEmailWorker } from "@/lib/emailCampaignServer";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET, actual = Buffer.from(req.headers.get("authorization") || ""), expected = Buffer.from(`Bearer ${secret || ""}`);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  try { return NextResponse.json(await runEmailWorker(), { headers: { "Cache-Control": "no-store" } }); }
  catch { return NextResponse.json({ error: "El lote no se completó; los intentos se conservan." }, { status: 503 }); }
}
