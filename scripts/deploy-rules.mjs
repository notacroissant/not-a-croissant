// Publish firestore.rules via the Firebase Rules REST API, authenticating with the
// service account (JWT bearer flow). Run: node scripts/deploy-rules.mjs
// Needs GOOGLE_APPLICATION_CREDENTIALS pointing at the service-account JSON.
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";

const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keyPath) {
  console.error("Set GOOGLE_APPLICATION_CREDENTIALS to the service-account JSON path.");
  process.exit(1);
}
const sa = JSON.parse(readFileSync(keyPath, "utf8"));
const project = sa.project_id;
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

function b64url(input) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: sa.token_uri,
      iat: now,
      exp: now + 3600,
    })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const sig = b64url(signer.sign(sa.private_key));
  const jwt = `${header}.${claim}.${sig}`;

  const res = await fetch(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error("Token error: " + JSON.stringify(data));
  return data.access_token;
}

async function main() {
  const token = await getAccessToken();
  const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // 1. Create a ruleset.
  const rsRes = await fetch(`https://firebaserules.googleapis.com/v1/projects/${project}/rulesets`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ source: { files: [{ name: "firestore.rules", content: rules }] } }),
  });
  const rs = await rsRes.json();
  if (!rsRes.ok) throw new Error("Ruleset error: " + JSON.stringify(rs));
  console.log("✓ Ruleset created:", rs.name);

  // 2. Point the cloud.firestore release at it (patch existing, create if missing).
  const releaseName = `projects/${project}/releases/cloud.firestore`;
  let relRes = await fetch(`https://firebaserules.googleapis.com/v1/${releaseName}`, {
    method: "PATCH",
    headers: auth,
    body: JSON.stringify({ release: { name: releaseName, rulesetName: rs.name } }),
  });
  if (relRes.status === 404) {
    relRes = await fetch(`https://firebaserules.googleapis.com/v1/projects/${project}/releases`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ name: releaseName, rulesetName: rs.name }),
    });
  }
  const rel = await relRes.json();
  if (!relRes.ok) throw new Error("Release error: " + JSON.stringify(rel));
  console.log("✓ Firestore rules published to", project);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
