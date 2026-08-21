import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { verifyEmail } from "@/lib/unsubscribe";

export const runtime = "nodejs";

/**
 * Leave the announcement list. Public by design — it's clicked straight from an
 * inbox — so the address carries an HMAC that this route checks before removing
 * anything.
 *
 * Two entry points, because mail clients use both:
 *  - POST: Gmail's and Yahoo's one-click unsubscribe. No page, just a 200.
 *  - GET:  a person clicking the link in the footer. Gets a small page back.
 */

async function drop(email: string, token: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e || !verifyEmail(e, token)) return false;
  // Same doc id the newsletter signup writes.
  await adminDb().doc(`subscribers/${encodeURIComponent(e)}`).delete().catch(() => {});
  return true;
}

function params(req: Request) {
  const url = new URL(req.url);
  return {
    email: url.searchParams.get("e") ?? "",
    token: url.searchParams.get("t") ?? "",
  };
}

export async function POST(req: Request) {
  const { email, token } = params(req);
  // Always 200: a mail client retrying a "failed" unsubscribe helps nobody, and
  // a different answer for a bad token would confirm which addresses exist.
  await drop(email, token);
  return new NextResponse(null, { status: 200 });
}

export async function GET(req: Request) {
  const { email, token } = params(req);
  const ok = await drop(email, token);
  const title = ok ? "Listo, te sacamos de la lista" : "No pudimos procesar el link";
  const line = ok
    ? "No vas a recibir más anuncios nuestros. Los correos de tus pedidos te siguen llegando."
    : "El link puede estar incompleto o vencido. Escríbenos y lo hacemos a mano.";
  return new NextResponse(
    `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Not a Croissant</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f5efe4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1816;padding:24px">
<div style="max-width:420px;background:#fffaf1;border-radius:20px;padding:32px 28px;text-align:center;box-shadow:0 8px 30px rgb(var(--ink-rgb) / .08)">
  <div style="font-size:19px;font-weight:800">Not a Croissant<span style="color:#e0a458">™</span></div>
  <h1 style="font-size:21px;margin:16px 0 8px">${title}</h1>
  <p style="font-size:14px;line-height:1.6;color:rgb(var(--ink-rgb) / .7);margin:0">${line}</p>
  <a href="/" style="display:inline-block;margin-top:20px;background:#1c1816;color:#f5efe4;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px">Ir al sitio</a>
</div></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}
