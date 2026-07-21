import "server-only";
import { getMessaging } from "firebase-admin/messaging";
import { adminDb } from "./firebase/admin";

/**
 * Send a push notification to every registered admin device. Best-effort:
 * no-op / logs on error (missing admin creds, no tokens, etc.). Prunes tokens
 * that FCM reports as no longer valid.
 */
export async function sendAdminPush(title: string, body: string, data?: Record<string, string>) {
  try {
    const db = adminDb(); // also ensures the Admin app is initialized
    const snap = await db.collection("adminPushTokens").get();
    const tokens = snap.docs.map((d) => d.id).filter(Boolean);
    if (tokens.length === 0) return;

    const res = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: data ?? {},
      webpush: { fcmOptions: { link: data?.url || "/app/admin" } },
    });

    res.responses.forEach((r, i) => {
      if (!r.success) {
        const code = r.error?.code || "";
        if (code.includes("registration-token-not-registered") || code.includes("invalid-argument")) {
          void db.doc(`adminPushTokens/${tokens[i]}`).delete().catch(() => {});
        }
      }
    });
  } catch (e) {
    console.error("[push] send failed", e);
  }
}
