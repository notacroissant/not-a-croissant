import { verifiedTwilioForm } from "@/lib/twilioWebhook";
import { InboxError, saveIncomingWhatsapp } from "@/lib/whatsappInbox";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const form = await verifiedTwilioForm(req, "/api/whatsapp/incoming");
  if (!form) return new Response("Invalid signature", { status: 403 });
  try {
    await saveIncomingWhatsapp(form);
    return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>', { headers: { "Content-Type": "text/xml", "Cache-Control": "no-store" } });
  } catch (e) { return new Response("Unable to save message", { status: e instanceof InboxError ? e.status : 503 }); }
}
