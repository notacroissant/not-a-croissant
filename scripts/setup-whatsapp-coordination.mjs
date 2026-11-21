// Runs only when explicitly enabled for a production build. Never sends messages
// or prints credentials. Both runtime and setup use this one template definition.
import templates from "../src/lib/whatsappCoordinationTemplates.json" with { type: "json" };

export async function provisionCoordinationTemplates({ account, token, request = fetch, log = console.log }) {
  const auth = `Basic ${Buffer.from(`${account}:${token}`).toString("base64")}`;
  async function api(path, body) {
    const response = await request(`https://content.twilio.com${path}`, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`WhatsApp template setup HTTP ${response.status}`);
    return response.json();
  }
  const contents = [];
  let path = "/v1/Content?PageSize=100";
  for (let page = 0; page < 10; page++) {
    const result = await api(path); contents.push(...result.contents);
    if (!result.meta?.next_page_url) { path = ""; break; }
    const next = new URL(result.meta.next_page_url);
    if (next.origin !== "https://content.twilio.com" || next.pathname !== "/v1/Content") throw new Error("Unexpected Content API pagination");
    path = `${next.pathname}${next.search}`;
  }
  if (path) throw new Error("Template listing incomplete; no templates created");
  for (const [language, template] of Object.entries(templates)) {
    const matches = contents.filter(row => row.friendly_name === template.name);
    if (matches.length > 1) throw new Error(`Duplicate template name: ${template.name}`);
    let content = matches[0];
    if (!content) content = await api("/v1/Content", { friendly_name: template.name, language, variables: template.variables, types: { "twilio/text": { body: template.body } } });
    if (content.account_sid !== account || content.language !== language || content.types?.["twilio/text"]?.body !== template.body || !/^HX[a-f0-9]{32}$/.test(content.sid)) throw new Error(`Template mismatch: ${template.name}`);
    let approval = await api(`/v1/Content/${content.sid}/ApprovalRequests`);
    if (!approval.whatsapp?.status || approval.whatsapp.status === "unsubmitted") {
      const whatsapp = await api(`/v1/Content/${content.sid}/ApprovalRequests/whatsapp`, { name: template.name, category: "UTILITY" });
      approval = { whatsapp };
    }
    log(JSON.stringify({ template: template.name, language, sid: content.sid, status: approval.whatsapp?.status, category: approval.whatsapp?.category }));
  }
}

if (process.env.VERCEL_ENV === "production" && process.env.TWILIO_WHATSAPP_COORDINATION_SETUP === "true") {
  if (process.env.TWILIO_ACCOUNT_SID !== "ACfac0948ed5c53c138a4bf152a4ceb6d1" || !process.env.TWILIO_AUTH_TOKEN || process.env.TWILIO_WHATSAPP_FROM?.replace(/^whatsapp:/, "") !== "+19144547959") throw new Error("WhatsApp production sender is not configured");
  await provisionCoordinationTemplates({ account: process.env.TWILIO_ACCOUNT_SID, token: process.env.TWILIO_AUTH_TOKEN });
}
