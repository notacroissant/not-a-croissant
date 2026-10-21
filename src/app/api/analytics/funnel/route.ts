import { createHash } from "node:crypto";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { FUNNEL_SOURCES, validFunnelId, type FunnelSource } from "@/lib/funnel";
import { funnelDate, recordFunnelStage, revokeAnalyticsConsent, touchCheckoutPresence } from "@/lib/funnelServer";
import { validAnalyticsConsent } from "@/lib/analyticsConsent";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { siteBaseUrl } from "@/lib/site";

export const runtime = "nodejs";
const empty = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
export async function POST(req: Request) {
  if (process.env.VERCEL_ENV !== "production") return empty();
  if (req.headers.get("origin") !== new URL(siteBaseUrl()).origin) return new Response(null, { status: 403 });
  if (/bot|crawler|spider|headless/i.test(req.headers.get("user-agent") || "")) return empty();
  if (Number(req.headers.get("content-length")) > 1024) return new Response(null, { status: 413 });
  try {
    const raw = await req.text();
    if (raw.length > 1024) return new Response(null, { status: 413 });
    const body = JSON.parse(raw);
    // Withdrawal is a privacy operation, including when DNT/GPC are enabled.
    if (body?.action === "revoke" && validFunnelId(body.consentId)) {
      const hash = createHash("sha256").update(`${funnelDate()}:${clientIp(req)}`).digest("hex");
      if (!(await rateLimit(`privacy:${hash}`, 90, 60_000)).ok) return new Response(null, { status: 429 });
      await revokeAnalyticsConsent(body.consentId); return empty();
    }
    if (req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") return empty();
    if (body?.action === "checkout_presence") {
      if (!validFunnelId(body.id) || !validAnalyticsConsent(body.consent)) return empty();
      if (req.headers.has("authorization")) {
        const user = await verifyBearer(req.headers.get("authorization"));
        if (!user) return new Response(null, { status: 401 });
        if ((await adminDb().doc(`users/${user.uid}`).get()).data()?.role !== "customer") return empty();
      }
      const hash = createHash("sha256").update(`${funnelDate()}:${clientIp(req)}`).digest("hex");
      if (!(await rateLimit(`funnel:${hash}`, 90, 60_000)).ok) return new Response(null, { status: 429 });
      await touchCheckoutPresence(body.id, body.consent);
      return empty();
    }
    if (!body || !validFunnelId(body.id) || !["visit", "cart", "checkout"].includes(body.stage)
      || !FUNNEL_SOURCES.includes(body.source) || !["mobile", "desktop"].includes(body.device)) return new Response(null, { status: 400 });
    if (!validAnalyticsConsent(body.consent)) return empty();
    if (req.headers.has("authorization")) {
      const user = await verifyBearer(req.headers.get("authorization"));
      if (!user) return new Response(null, { status: 401 });
      if ((await adminDb().doc(`users/${user.uid}`).get()).data()?.role !== "customer") return empty();
    }
    // Only a daily hash is retained by the existing abuse limiter; no raw IP in analytics.
    const hash = createHash("sha256").update(`${funnelDate()}:${clientIp(req)}`).digest("hex");
    const limit = await rateLimit(`funnel:${hash}`, 90, 60_000);
    if (!limit.ok) return new Response(null, { status: 429 });
    await recordFunnelStage(body.id, body.stage, { source: body.source as FunnelSource, device: body.device, consent: body.consent,
      ...(validFunnelId(body.campaignId) ? { campaignId: body.campaignId } : {}) });
    return empty();
  } catch { return new Response(null, { status: 503 }); }
}
