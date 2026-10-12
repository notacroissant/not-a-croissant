import "server-only";
import twilio from "twilio";
import { siteBaseUrl } from "./site";

/** Validate the exact canonical callback URL, never a client-supplied Host header. */
export async function verifiedTwilioForm(req: Request, path: "/api/sms/incoming" | "/api/sms/status" | "/api/whatsapp/incoming" | "/api/whatsapp/status") {
  const token = process.env.TWILIO_AUTH_TOKEN, account = process.env.TWILIO_ACCOUNT_SID;
  const signature = req.headers.get("x-twilio-signature");
  if (!token || !account || !signature || !req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return null;
  const raw = await req.text();
  if (raw.length > 16_384) return null;
  const search = new URL(req.url).search;
  const url = `${siteBaseUrl()}${path}${search}`;
  const form = new URLSearchParams(raw);
  const params: Record<string, string | string[]> = Object.create(null);
  for (const name of new Set(form.keys())) {
    const values = form.getAll(name);
    params[name] = values.length === 1 ? values[0] : values;
  }
  if (!twilio.validateRequest(token, signature, url, params) || form.get("AccountSid") !== account
    || (path.startsWith("/api/sms/") && form.has("MessagingServiceSid") && form.get("MessagingServiceSid") !== process.env.TWILIO_MESSAGING_SERVICE_SID)) return null;
  return form;
}

