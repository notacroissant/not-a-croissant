import { createHash } from "node:crypto";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { FUNNEL_SOURCES, validFunnelId, type FunnelSource } from "@/lib/funnel";
import { funnelDate, recordFunnelStage } from "@/lib/funnelServer";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { siteBaseUrl } from "@/lib/site";

export const runtime = "nodejs";
const empty = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
export async function POST(req: Request) {
  if (process.env.VERCEL_ENV !== "production" || req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") return empty();
  if (req.headers.get("origin") !== new URL(siteBaseUrl()).origin) return new Response(null, { status: 403 });
  if (/bot|crawler|spider|headless/i.test(req.headers.get("user-agent") || "")) return empty();
  if (Number(req.headers.get("content-length")) > 1024) return new Response(null, { status: 413 });
  try {
    const raw = await req.text();
    if (raw.length > 1024) return new Response(null, { status: 413 });
    const body = JSON.parse(raw);
    if (!body || !validFunnelId(body.id) || !["visit", "cart", "checkout"].includes(body.stage)
      || !FUNNEL_SOURCES.includes(body.source) || !["mobile", "desktop"].includes(body.device)) return new Response(null, { status: 400 });
    if (req.headers.has("authorization")) {
      const user = await verifyBearer(req.headers.get("authorization"));
      if (!user) return new Response(null, { status: 401 });
      if ((await adminDb().doc(`users/${user.uid}`).get()).data()?.role !== "customer") return empty();
    }
    // Only a daily hash is retained by the existing abuse limiter; no raw IP in analytics.
    const hash = createHash("sha256").update(`${funnelDate()}:${clientIp(req)}`).digest("hex");
    const limit = await rateLimit(`funnel:${hash}`, 90, 60_000);
    if (!limit.ok) return new Response(null, { status: 429 });
    await recordFunnelStage(body.id, body.stage, { source: body.source as FunnelSource, device: body.device });
    return empty();
  } catch { return new Response(null, { status: 503 }); }
}
