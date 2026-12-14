import "server-only";
import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "./firebase/admin";
import { sendOrderVerificationCode } from "./email";
import { clientIp, rateLimit } from "./rateLimit";
import type { Order } from "./types";

const CODE_MS = 10 * 60_000;
const SESSION_MS = 8 * 60 * 60_000;
const SEND_INTERVAL_MS = 60_000;
const HOUR = 60 * 60_000;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
// Never reuse an email-provider credential as a cookie-signing key.
const signingKey = () => process.env.ORDER_LINK_VERIFICATION_SECRET || "";
const sign = (key: string, data: unknown[]) => createHmac("sha256", key).update(JSON.stringify(data)).digest("hex");
function matches(actual: string, expected: unknown) {
  return typeof expected === "string" && /^[a-f0-9]{64}$/.test(expected)
    && timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}

export function orderLinkEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export function orderLinkScope(kind: "manual" | "guest", order: Pick<Order, "id" | "userId" | "customerEmail" | "locale">, linkHash: string) {
  const orderKey = digest(JSON.stringify([kind, order.id]));
  const email = orderLinkEmail(order.customerEmail);
  const binding = digest(JSON.stringify([orderKey, linkHash, order.userId, email]));
  return { orderKey, binding, email, locale: order.locale, cookie: `__Host-not-order-${binding.slice(0, 24)}` };
}
type Scope = ReturnType<typeof orderLinkScope>;

export const orderLinkJson = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
});

export function hasOrderLinkVerification(req: Request, scope: Scope, now = Date.now()) {
  const key = signingKey();
  if (!scope.email || !key) return false;
  const cookie = (req.headers.get("cookie") || "").split(/;\s*/).find(value => value.startsWith(scope.cookie + "="));
  const match = cookie?.slice(scope.cookie.length + 1).match(/^(\d{13})\.([a-f0-9]{64})$/);
  if (!match) return false;
  const expiry = Number(match[1]);
  return expiry > now && expiry <= now + SESSION_MS && matches(sign(key, ["order-link-session:v1", scope.binding, expiry]), match[2]);
}

type Challenge = { id: string; binding: string; mac: string | null; issuedAt: number; expiresAt: number; attempts: number };
export async function handleOrderLinkVerification(req: Request, scope: Scope, body: Record<string, unknown>) {
  const key = signingKey();
  if (!scope.email) return orderLinkJson({ code: "CONTACT_SUPPORT" }, 409);
  if (!key) return orderLinkJson({ code: "VERIFICATION_UNAVAILABLE" }, 503);
  const send = body.action === "send-code";
  if (!send && (typeof body.code !== "string" || !/^\d{6}$/.test(body.code))) return orderLinkJson({ code: "INVALID_CODE" }, 400);
  const ip = await rateLimit(`order-link-${send ? "send" : "verify"}:${clientIp(req)}`, send ? 20 : 60, HOUR);
  if (!ip.ok) return orderLinkJson({ code: "VERIFICATION_LIMIT" }, 429);
  const db = adminDb(), ref = db.doc(`orderLinkVerifications/${scope.orderKey}`);
  const codeMac = (id: string, code: unknown) => sign(key, ["order-link-code:v1", scope.binding, id, code]);

  if (send) {
    const [orderLimit, emailLimit] = await Promise.all([
      rateLimit(`order-link-order:${scope.orderKey}`, 5, HOUR),
      rateLimit(`order-link-recipient:${digest(scope.email)}`, 10, HOUR),
    ]);
    if (!orderLimit.ok || !emailLimit.ok) return orderLinkJson({ code: "VERIFICATION_LIMIT" }, 429);
    const code = randomInt(1_000_000).toString().padStart(6, "0"), id = randomUUID();
    const created = await db.runTransaction(async tx => {
      const previous = (await tx.get(ref)).data() as Challenge | undefined;
      const now = Date.now();
      if (previous && now - previous.issuedAt < SEND_INTERVAL_MS) return false;
      tx.set(ref, { id, binding: scope.binding, mac: codeMac(id, code), issuedAt: now, expiresAt: now + CODE_MS, attempts: 0 });
      return true;
    });
    if (!created) return orderLinkJson({ code: "VERIFICATION_LIMIT" }, 429);
    const sent = await sendOrderVerificationCode(scope.email, code, scope.locale ?? (body.locale === "en" ? "en" : "es"), id);
    return sent ? orderLinkJson({ ok: true }) : orderLinkJson({ code: "VERIFICATION_UNAVAILABLE" }, 503);
  }

  const verified = await db.runTransaction(async tx => {
    const challenge = (await tx.get(ref)).data() as Challenge | undefined;
    if (!challenge?.mac || challenge.binding !== scope.binding || challenge.expiresAt <= Date.now() || challenge.attempts >= 5) return false;
    if (!matches(codeMac(challenge.id, body.code), challenge.mac)) {
      tx.update(ref, { attempts: challenge.attempts + 1 });
      return false;
    }
    tx.update(ref, { mac: null });
    return true;
  });
  if (!verified) return orderLinkJson({ code: "INVALID_CODE" }, 403);
  const expiry = Date.now() + SESSION_MS;
  const response = orderLinkJson({ ok: true });
  response.cookies.set(scope.cookie, `${expiry}.${sign(key, ["order-link-session:v1", scope.binding, expiry])}`, {
    httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: SESSION_MS / 1000,
  });
  return response;
}
