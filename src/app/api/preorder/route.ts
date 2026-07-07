import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Public pre-order request from the marketing site — stored for the team to confirm by hand. */
export async function POST(req: Request) {
  let body: Record<string, string> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  if (!EMAIL_RE.test(email) || !name) {
    return NextResponse.json({ error: "Nombre y email son requeridos" }, { status: 400 });
  }

  await adminDb().collection("preorders").add({
    name,
    email,
    phone: String(body.phone ?? "").trim() || null,
    product: String(body.product ?? "").trim() || null,
    date: String(body.date ?? "").trim() || null,
    fulfillment: body.fulfillment === "delivery" ? "delivery" : "pickup",
    notes: String(body.notes ?? "").trim() || null,
    status: "new",
    createdAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ ok: true });
}
