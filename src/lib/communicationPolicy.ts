/** Pure boundaries shared by API routes and their tests. */
export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;
export function whatsappAddress(value: unknown): string | null {
  const text = String(value ?? "").trim().replace(/^whatsapp:/, "");
  return /^\+[1-9]\d{7,14}$/.test(text) ? `whatsapp:${text}` : null;
}
export function replyWindowOpen(lastInboundAt: number, now = Date.now()) {
  return Number.isFinite(lastInboundAt) && lastInboundAt > 0 && lastInboundAt <= now && now - lastInboundAt < WHATSAPP_WINDOW_MS;
}
export function safePushEndpoint(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return null;
    if (!["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com"].includes(u.hostname)
      && !u.hostname.endsWith(".notify.windows.com")) return null;
    return u.href;
  } catch { return null; }
}
export function notificationPath(value: unknown): string {
  return typeof value === "string" && /^\/app\/admin(?:[?#]|$)/.test(value) && !/[\\\r\n]/.test(value) ? value : "/app/admin";
}
const ranks: Record<string, number> = { accepted: 0, queued: 1, sending: 2, sent: 3, delivered: 4, read: 5, failed: 4, undelivered: 4 };
export function canAdvanceWhatsappStatus(old: string, next: string) {
  if (!Object.hasOwn(ranks, next)) return false;
  if (["read", "failed", "undelivered"].includes(old)) return false;
  if (old === "delivered") return next === "read";
  return (ranks[next] ?? -1) >= (ranks[old] ?? -1);
}
