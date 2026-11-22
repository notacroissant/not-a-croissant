import twilio from "twilio";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export async function GET(req: Request) {
  const fail = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (!await verifyAdmin(req.headers.get("authorization"))) return fail(403);
  const params = new URL(req.url).searchParams;
  const thread = params.get("thread") || "", message = params.get("message") || "";
  const index = Number(params.get("index"));
  if (!/^[a-f0-9]{64}$/.test(thread) || !/^(SM|MM)[a-f0-9]{32}$/i.test(message) || !Number.isInteger(index) || index < 0 || index >= 10) return fail(400);
  try {
    const row = (await adminDb().doc(`whatsappThreads/${thread}/messages/${message}`).get()).data();
    if (row?.direction !== "in" || row.providerSid !== message || !(row.mediaCount > index)) return fail(404);
    const account = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN;
    if (!account || !token) return fail(503);
    const media = await twilio(account, token).messages(message).media.list({ limit: 10 });
    const item = media[index];
    if (!item || !/^ME[a-f0-9]{32}$/i.test(item.sid)) return fail(404);
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages/${message}/Media/${item.sid}`, {
      headers: { Authorization: "Basic " + Buffer.from(account + ":" + token).toString("base64") }, cache: "no-store", signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) return fail(response.status === 404 ? 404 : 502);
    return new Response(response.body, { headers: {
      "Content-Type": item.contentType, "Cache-Control": "private, no-store",
      "Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff"
    } });
  } catch { return fail(502); }
}
