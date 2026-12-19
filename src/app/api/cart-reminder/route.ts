import { NextResponse } from "next/server";
import { verifyBearer } from "@/lib/firebase/admin";
import { normalizeNewsletterEmail } from "@/lib/newsletter";
import { cartPreference } from "@/lib/cartReminderServer";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";

export const runtime = "nodejs";

async function handle(req: Request) {
  const account = await verifyBearer(req.headers.get("authorization"));
  const email = normalizeNewsletterEmail(account?.email);
  if (!account?.email_verified || !email || account.firebase?.sign_in_provider === "anonymous") {
    return new Response(null, { status: 403 });
  }
  const action = req.method === "DELETE" ? "cancel" : req.method === "POST" ? "request" : "check";
  let locale: "es" | "en" = "es";
  if (action === "request") {
    const data = await req.json().catch(() => null);
    if (data?.consent !== true || !["es", "en"].includes(data.locale)) return new Response(null, { status: 400 });
    locale = data.locale;
    const limit = await rateLimit("cart-reminder:" + account.uid, 10, 3_600_000);
    if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  }
  const result = await cartPreference(account.uid, email, action, locale);
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}

export { handle as GET, handle as POST, handle as DELETE };
