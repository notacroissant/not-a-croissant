import "server-only";
import { getMessaging } from "firebase-admin/messaging";
import { dispatchWebPush } from "./adminWebPush";
import { siteBaseUrl } from "./site";
import { notificationPath } from "./communicationPolicy";
import { adminDb } from "./firebase/admin";

/**
 * Send a push notification to every registered admin device. Best-effort:
 * no-op / logs on error (missing admin creds, no tokens, etc.). Prunes tokens
 * that FCM reports as no longer valid.
 */
export async function sendAdminPush(title: string, body: string, data?: Record<string, string>) {
  try {
    await dispatchWebPush(title, body, data);
    const db = adminDb(); // also ensures the Admin app is initialized
    const snap = await db.collection("adminPushTokens").get();
    const tokens: string[] = [];
    for (const d of snap.docs) {
      const uid = d.data().uid;
      const owner = uid ? (await db.doc(`users/${uid}`).get()).data() : null;
      if (owner?.role === "admin" && owner.guest !== true) tokens.push(d.id);
      else await d.ref.delete();
    }
    if (tokens.length === 0) return;

    const res = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: data ?? {},
      webpush: { fcmOptions: { link: `${siteBaseUrl()}${notificationPath(data?.url)}` } },
    });

    res.responses.forEach((r, i) => {
      if (!r.success) {
        const code = r.error?.code || "";
        if (code.includes("registration-token-not-registered")) {
          void db.doc(`adminPushTokens/${tokens[i]}`).delete().catch(() => {});
        }
      }
    });
  } catch (e) {
    console.error("[push] send failed", e);
  }
}


