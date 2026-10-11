import { adminDb } from "@/lib/firebase/admin";
import { smsPhoneKey } from "@/lib/orderSms";
import { verifiedTwilioForm } from "@/lib/twilioWebhook";
export const runtime = "nodejs";
const progress: Record<string, number> = { accepted: 0, scheduled: 0, queued: 1, sending: 2, sent: 3, delivered: 4, undelivered: 4, failed: 4 };

export async function POST(req: Request) {
  const form = await verifiedTwilioForm(req, "/api/sms/status");
  if (!form) return new Response("Invalid signature", { status: 403 });
  const id = new URL(req.url).searchParams.get("delivery") || "", sid = form.get("MessageSid") || "", status = form.get("MessageStatus") || "";
  if (!/^[a-f0-9]{64}$/.test(id) || !/^SM[0-9a-f]{32}$/.test(sid) || !Object.hasOwn(progress, status)) return new Response("Invalid callback", { status: 400 });
  try {
    const db = adminDb(), ref = db.doc(`smsDeliveries/${id}`);
    await db.runTransaction(async tx => {
      const row = (await tx.get(ref)).data();
      if (!row || row.phone !== form.get("To") || (row.providerSid && row.providerSid !== sid)) return;
      if (["delivered", "failed", "undelivered"].includes(row.status) || (progress[row.status] ?? -1) > progress[status]) return;
      const code = Number(form.get("ErrorCode")) || null;
      tx.update(ref, { status, providerSid: sid, errorCode: code, updatedAt: Date.now() });
      if (code === 21610) tx.set(db.doc(`smsPreferences/${smsPhoneKey(row.phone)}`), { optedOut: true, updatedAt: Date.now() }, { merge: true });
    });
    return new Response(null, { status: 204 });
  } catch { return new Response("Unable to save status", { status: 503 }); }
}
