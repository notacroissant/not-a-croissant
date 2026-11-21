import { test } from "node:test";
import assert from "node:assert/strict";
import { provisionCoordinationTemplates } from "./setup-whatsapp-coordination.mjs";
import templates from "../src/lib/whatsappCoordinationTemplates.json" with { type: "json" };
const account = "ACfixture";
function fixture(existing = false) {
  const contents = existing ? Object.entries(templates).map(([language, t], i) => ({ sid: `HX${String(i).repeat(32)}`, account_sid: account, language, friendly_name: t.name, types: { "twilio/text": { body: t.body } } })) : [];
  const writes = [], logs = [];
  const request = async (url, options) => {
    assert.ok(url.startsWith("https://content.twilio.com/v1/Content"));
    assert.equal(options.redirect, "error");
    const body = options.body ? JSON.parse(options.body) : null;
    if (body) writes.push({ url, body });
    if (url.endsWith("ApprovalRequests/whatsapp")) return Response.json({ ...body, status: "received" });
    if (url.endsWith("ApprovalRequests")) return Response.json({ whatsapp: existing ? { status: "approved", category: "UTILITY" } : null });
    if (body) { const row = { ...body, account_sid: account, sid: `HX${String(contents.length).repeat(32)}` }; contents.push(row); return Response.json(row); }
    return Response.json({ contents, meta: { next_page_url: null } });
  };
  return { contents, writes, logs, request, run: () => provisionCoordinationTemplates({ account, token: "fixture", request, log: line => logs.push(JSON.parse(line)) }) };
}
test("creates only two localized utility templates, never a customer message", async () => {
  const f = fixture(); await f.run(); assert.equal(f.writes.length, 4);
  assert.deepEqual(f.writes.filter(w => w.body.language).map(w => w.body.language), ["en", "es"]);
  assert.ok(f.writes.filter(w => w.body.category).every(w => w.body.category === "UTILITY"));
  assert.deepEqual(f.logs.map(row => row.status), ["received", "received"]);
});
test("existing approved definitions are read without creating or editing templates", async () => {
  const f = fixture(true); await f.run(); assert.equal(f.writes.length, 0);
  assert.deepEqual(f.logs.map(row => row.status), ["approved", "approved"]);
});
test("a name collision with different text stops instead of overwriting", async () => {
  const f = fixture(true); f.contents[0].types["twilio/text"].body = "Different text";
  await assert.rejects(f.run, /mismatch/); assert.equal(f.writes.length, 0);
});
test("provider timeouts do not cause automatic creation retries", async () => {
  let calls = 0;
  await assert.rejects(() => provisionCoordinationTemplates({ account, token: "fixture", request: async () => { calls++; throw new Error("timeout"); }, log: () => {} }), /timeout/);
  assert.equal(calls, 1);
});
