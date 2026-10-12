import "server-only";
import { createHash } from "node:crypto";
import webpush, { type PushSubscription } from "web-push";
import { adminDb } from "./firebase/admin";
import { notificationPath, safePushEndpoint } from "./communicationPolicy";

export const subscriptionKey = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");
export function webPushConfigured() {
  return !!(process.env.WEB_PUSH_PUBLIC_KEY && process.env.WEB_PUSH_PRIVATE_KEY);
}
export function parsePushSubscription(value: unknown): PushSubscription | null {
  const s = value as Partial<PushSubscription> | null;
  const endpoint = safePushEndpoint(s?.endpoint);
  if (!endpoint || !s?.keys || !/^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh ?? "") || !/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth ?? "")) return null;
  return { endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}
export async function dispatchWebPush(title: string, body: string, data?: Record<string, string>, onlyKey?: string) {
  if (!webPushConfigured()) return { sent: 0, failed: 0 };
  const db = adminDb();
  const docs = onlyKey ? [await db.doc(`adminWebPushSubscriptions/${onlyKey}`).get()] : (await db.collection("adminWebPushSubscriptions").get()).docs;
  let sent = 0, failed = 0;
  // Bound concurrent network requests; each owner is checked at send time.
  for (let offset = 0; offset < docs.length; offset += 10) {
    await Promise.all(docs.slice(offset, offset + 10).map(async doc => {
      const row = doc.data();
      if (!row) return;
      const owner = row.uid ? (await db.doc(`users/${row.uid}`).get()).data() : null;
      if (owner?.role !== "admin" || owner.guest === true) { await doc.ref.delete(); return; }
      const subscription = parsePushSubscription(row.subscription);
      if (!subscription) { await doc.ref.delete(); return; }
      try {
        await webpush.sendNotification(subscription, JSON.stringify({ title: title.slice(0, 120), body: body.slice(0, 300), url: notificationPath(data?.url), tag: data?.tag || data?.type || "not-update" }), {
          TTL: 3600, timeout: 10000,
          vapidDetails: { subject: "mailto:will@notacroissant.com", publicKey: process.env.WEB_PUSH_PUBLIC_KEY!, privateKey: process.env.WEB_PUSH_PRIVATE_KEY! },
        });
        sent++;
      } catch (e) {
        failed++;
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await doc.ref.delete();
        console.error("[web-push] delivery failed", status || "network");
      }
    }));
  }
  return { sent, failed };
}
