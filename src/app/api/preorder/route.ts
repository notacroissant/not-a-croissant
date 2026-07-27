import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Public pre-order request from the marketing site — stored for the team to confirm by hand. */
export async function POST(req: Request) {
  // Anti-spam: max 8 pre-orders per IP every 10 minutes.
  const rl = await rateLimit(`preorder:${clientIp(req)}`, 8, 10 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let body: Record<string, string> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const cap = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  const email = cap(body.email, 200).toLowerCase();
  const name = cap(body.name, 120);
  if (!EMAIL_RE.test(email) || !name) {
    return NextResponse.json({ error: "Nombre y email son requeridos" }, { status: 400 });
  }

  await adminDb().collection("preorders").add({
    name,
    email,
    phone: cap(body.phone, 40) || null,
    product: cap(body.product, 400) || null,
    date: cap(body.date, 40) || null,
    fulfillment: body.fulfillment === "delivery" ? "delivery" : "pickup",
    notes: cap(body.notes, 1000) || null,
    status: "new",
    createdAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ ok: true });
}
