import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { applyEmailProviderEvent } from "./emailDelivery";

/** Svix HMAC protocol, verified against its published test vector. Raw body only. */
export function verifyResendWebhook(body: string, headers: Headers, secret: string, now = Date.now()): boolean {
  const id = headers.get("svix-id") || "", timestamp = headers.get("svix-timestamp") || "", signatures = headers.get("svix-signature") || "";
  if (!/^whsec_[A-Za-z0-9+/=]+$/.test(secret) || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || !/^\d{10,12}$/.test(timestamp) || signatures.length > 2000 || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const encoded = secret.slice(6), key = Buffer.from(encoded, "base64");
  if (key.length < 16 || key.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some(signature => {
    if (!signature.startsWith("v1,")) return false;
    const actual = Buffer.from(signature.slice(3), "base64");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}
const EVENTS = new Set(["sent", "delivered", "opened", "clicked", "bounced", "complained", "failed", "suppressed", "delivery_delayed"]);

export async function recordEmailProviderEvent(eventId: string, payload: unknown) {
  if (!payload || typeof payload !== "object") return;
  const v = payload as Record<string, unknown>, data = v.data as Record<string, unknown> | undefined;
  const event = typeof v.type === "string" ? v.type.replace(/^email\./, "") : "";
  if (!EVENTS.has(event) || !data || typeof data.email_id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(data.email_id)) return;
  const at = typeof v.created_at === "string" ? Date.parse(v.created_at) : Date.now();
  if (!Number.isFinite(at) || at < 0 || at > Date.now() + 300_000) return;
  const db = adminDb(), ref = db.doc(`emailProviderEvents/${createHash("sha256").update(eventId).digest("hex")}`);
  await db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return;
    tx.create(ref, { providerId: data.email_id, event, at, createdAt: Date.now(), nextAttemptAt: Date.now(), processedAt: null, expiresAt: new Date(Date.now() + 30 * 86_400_000) });
  });
}

/** The inbox also covers webhooks arriving before the send response stores providerId. */
export async function processEmailProviderEvents(limit = 20) {
  const db = adminDb();
  const pending = await db.collection("emailProviderEvents").where("nextAttemptAt", ">", 0).where("nextAttemptAt", "<=", Date.now()).orderBy("nextAttemptAt").limit(limit).get();
  for (const event of pending.docs) {
    const data = event.data();
    const deliveries = await db.collection("emailDeliveries").where("providerId", "==", data.providerId).limit(2).get();
    if (deliveries.size === 1) {
      await applyEmailProviderEvent(deliveries.docs[0].id, data.event, data.at, data.providerId);
      await event.ref.update({ processedAt: Date.now(), nextAttemptAt: 0 });
    } else await event.ref.update({ nextAttemptAt: Date.now() - data.createdAt > 7 * 86_400_000 ? 0 : Date.now() + 60_000 });
  }
  const expired = await db.collection("emailProviderEvents").where("expiresAt", "<=", new Date()).limit(100).get();
  if (!expired.empty) { const batch = db.batch(); expired.docs.forEach(d => batch.delete(d.ref)); await batch.commit(); }
  return pending.size;
}
