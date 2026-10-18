import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifiedTwilioForm } from "@/lib/twilioWebhook";
import { canAdvanceWhatsappStatus, whatsappAddress } from "@/lib/communicationPolicy";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const form = await verifiedTwilioForm(req, "/api/whatsapp/status");
  if (!form) return new Response("Invalid signature", { status: 403 });
  const params = new URL(req.url).searchParams, threadId = params.get("thread") || "", messageId = params.get("message") || "", sid = form.get("MessageSid") || "", status = form.get("MessageStatus") || "";
  if (!/^[a-f0-9]{64}$/.test(threadId) || !/^(?:[a-f0-9-]{36}|auto_[a-f0-9]{64})$/i.test(messageId) || !/^(?:SM|MM)[0-9a-f]{32}$/i.test(sid) || !canAdvanceWhatsappStatus("", status)) return new Response("Invalid callback", { status: 400 });
  const db = adminDb(), ref = db.doc(`whatsappThreads/${threadId}`), msg = ref.collection("messages").doc(messageId);
  const errorCode = Number(form.get("ErrorCode")) || null;
  const eventKey = createHash("sha256").update(JSON.stringify([sid, status, errorCode])).digest("hex");
  try {
    await db.runTransaction(async tx => {
      const historyRef = msg.collection("statusEvents").doc(eventKey);
      const [thread, message, receipt] = await tx.getAll(ref, msg, historyRef), row = thread.data(), previous = message.data();
      if (!row || !previous || row.address !== whatsappAddress(form.get("To")) || row.from !== whatsappAddress(form.get("From")) || (previous.providerSid && previous.providerSid !== sid)) return;
      if (receipt.exists) return;
      const now = Date.now(), entry = { status, providerSid: sid, errorCode, at: now, source: "twilio-callback" };
      tx.create(historyRef, entry);
      const patch = { providerSid: sid, updatedAt: now, statusHistory: FieldValue.arrayUnion(entry),
        ...(canAdvanceWhatsappStatus(previous.status, status) ? { status, errorCode } : {}) };
      tx.update(msg, patch);
      if (previous.automatic && /^[a-f0-9]{64}$/.test(previous.eventId)) tx.update(db.doc(`whatsappOrderEvents/${previous.eventId}`), patch);
      if (row.sendingId === messageId) tx.update(ref, { sendingId: null });
      if (errorCode === 21610) {
        const key = createHash("sha256").update(row.phone).digest("hex");
        tx.set(db.doc(`whatsappPreferences/${key}`), { optedOut: true, updatedAt: now }, { merge: true });
      }
    });
    return new Response(null, { status: 204 });
  } catch { return new Response("Unable to save status", { status: 503 }); }
}

