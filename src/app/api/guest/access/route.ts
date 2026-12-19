import { verifyBearer } from "@/lib/firebase/admin";
import { guestOrderFromLink, openGuestOrderInAccount, GuestAccessError } from "@/lib/guest";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { guestOrderLinkSummary, orderLinkTracking } from "@/lib/customerOrderSummary";
import { privatePickupDetails } from "@/lib/pickupDetailsServer";
import { safeManualOrderLinkOrigin } from "@/lib/manualOrderLink";
import { handleOrderLinkVerification, hasOrderLinkVerification, orderLinkJson as json, orderLinkScope } from "@/lib/orderLinkVerification";

export const runtime = "nodejs";
export async function POST(req: Request) {
  if (!safeManualOrderLinkOrigin(req)) return json({ code: "FORBIDDEN" }, 403);
  if (Number(req.headers.get("content-length") || 0) > 2048) return json({ code: "INVALID" }, 413);
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > 2048) return json({ code: "INVALID" }, 413);
  let body: Record<string, unknown> | null;
  try { body = JSON.parse(raw); } catch { return json({ code: "INVALID" }, 400); }
  // Legacy callers get the read-only response and cannot exchange an order link for a Firebase token.
  const action = body?.action ?? "read";
  if (!body || typeof action !== "string" || !["read", "delivery-photo", "open", "send-code", "verify-code"].includes(action)) return json({ code: "INVALID" }, 400);
  const limit = await rateLimit(`guest-access:${clientIp(req)}`, 30, 60_000);
  if (!limit.ok) return json({ code: "RATE_LIMIT" }, 429);
  try {
    const linked = await guestOrderFromLink(body.token);
    const { order, hash } = linked;
    const scope = orderLinkScope("guest", order, hash);
    if (action === "send-code" || action === "verify-code") return await handleOrderLinkVerification(req, scope, body);
    const unlocked = hasOrderLinkVerification(req, scope);
    if (action === "open") {
      const user = await verifyBearer(req.headers.get("authorization"));
      return json(await openGuestOrderInAccount(linked, user, unlocked));
    }
    if (action === "delivery-photo") {
      if (!unlocked) return json({ code: "VERIFICATION_REQUIRED" }, 403);
      return await (await import("@/lib/deliveryPhotoServer")).readDeliveryPhoto(order);
    }
    if (!unlocked) return json({ verified: false, canVerify: !!scope.email, tracking: orderLinkTracking(order) });
    return json({ verified: true, order: { ...guestOrderLinkSummary(order), pickupDetails: privatePickupDetails(order) } });
  } catch (e) {
    return json({ code: e instanceof GuestAccessError ? e.code : "ACCESS_FAILED" }, e instanceof GuestAccessError ? 403 : 503);
  }
}
