import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { sendEmail, newsletterWelcomeEmail } from "@/lib/email";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  let email = "";
  try {
    ({ email } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  email = String(email ?? "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Email inválido" }, { status: 400 });
  }

  // Use the email as the doc id to dedupe subscriptions. Only welcome brand-new
  // subscribers (don't re-email on a repeat submit).
  const ref = adminDb().doc(`subscribers/${encodeURIComponent(email)}`);
  const existing = await ref.get();
  await ref.set({ email, createdAt: FieldValue.serverTimestamp() }, { merge: true });

  if (!existing.exists) {
    const mail = newsletterWelcomeEmail();
    void sendEmail({ to: email, ...mail });
  }

  return NextResponse.json({ ok: true });
}
