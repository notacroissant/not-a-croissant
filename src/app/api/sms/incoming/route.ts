import { adminDb } from "@/lib/firebase/admin";
import { smsPhoneKey } from "@/lib/orderSms";
import { normalizeSmsPhone } from "@/lib/smsConsent";
import { verifiedTwilioForm } from "@/lib/twilioWebhook";
export const runtime = "nodejs";

/** Advanced Opt-Out supplies STOP/START/HELP and sends the confirmation itself. */
export async function POST(req: Request) {
  const form = await verifiedTwilioForm(req, "/api/sms/incoming");
  if (!form) return new Response("Invalid signature", { status: 403 });
  const phone = normalizeSmsPhone(form.get("From")), sid = form.get("MessageSid") || form.get("SmsSid") || "";
  if (!phone || !/^SM[0-9a-f]{32}$/.test(sid)) return new Response("Invalid message", { status: 400 });
  const keyword = (form.get("OptOutType") || form.get("Body") || "").trim().toUpperCase();
  const stop = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT", "BAJA", "PARAR"].includes(keyword);
  const start = ["START", "UNSTOP", "ALTA"].includes(keyword);
  try {
    if (stop || start) {
      const db = adminDb(), key = smsPhoneKey(phone);
      await db.runTransaction(async tx => {
        const event = db.doc(`smsInboundEvents/${sid}`);
        if ((await tx.get(event)).exists) return;
        tx.create(event, { phoneKey: key, type: stop ? "STOP" : "START", createdAt: Date.now() });
        tx.set(db.doc(`smsPreferences/${key}`), { optedOut: stop, updatedAt: Date.now() }, { merge: true });
      });
    }
    // With Advanced Opt-Out enabled Twilio has already sent HELP; don't send twice.
    const help = ["HELP", "INFO", "AYUDA"].includes(keyword) && !form.has("OptOutType");
    const message = help ? "<Message>Not a Croissant: For help with order SMS, contact hola@notacroissant.com or visit https://www.notacroissant.com/sms. Reply STOP to unsubscribe. Message and data rates may apply.</Message>" : "";
    return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${message}</Response>`, { headers: { "Content-Type": "text/xml", "Cache-Control": "no-store" } });
  } catch { return new Response("Unable to save preference", { status: 503 }); }
}
