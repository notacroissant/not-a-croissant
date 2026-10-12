import { adminDb } from "@/lib/firebase/admin";
import { verifiedTwilioForm } from "@/lib/twilioWebhook";
import { canAdvanceWhatsappStatus, whatsappAddress } from "@/lib/communicationPolicy";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const form = await verifiedTwilioForm(req, "/api/whatsapp/status");
  if (!form) return new Response("Invalid signature", { status: 403 });
  const params = new URL(req.url).searchParams, threadId = params.get("thread") || "", messageId = params.get("message") || "", sid = form.get("MessageSid") || "", status = form.get("MessageStatus") || "";
  if (!/^[a-f0-9]{64}$/.test(threadId) || !/^[a-f0-9-]{36}$/i.test(messageId) || !/^SM[0-9a-f]{32}$/i.test(sid) || !canAdvanceWhatsappStatus("", status)) return new Response("Invalid callback", { status: 400 });
  const db = adminDb(), ref = db.doc(`whatsappThreads/${threadId}`), msg = ref.collection("messages").doc(messageId);
  try {
    await db.runTransaction(async tx => {
      const [thread, message] = await Promise.all([tx.get(ref), tx.get(msg)]), row = thread.data(), previous = message.data();
      if (!row || !previous || row.address !== whatsappAddress(form.get("To")) || row.from !== whatsappAddress(form.get("From")) || (previous.providerSid && previous.providerSid !== sid)) return;
      if (canAdvanceWhatsappStatus(previous.status, status)) tx.update(msg, { status, providerSid: sid, errorCode: Number(form.get("ErrorCode")) || null, updatedAt: Date.now() });
      if (row.sendingId === messageId) tx.update(ref, { sendingId: null });
    });
    return new Response(null, { status: 204 });
  } catch { return new Response("Unable to save status", { status: 503 }); }
}
