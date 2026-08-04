import { NextResponse } from "next/server";
import { adminDb, verifyStaff } from "@/lib/firebase/admin";
import { sendEmail, announcementEmail } from "@/lib/email";
import { unsubscribeUrl } from "@/lib/unsubscribe";
import { auditLog, actorFrom } from "@/lib/audit";

export const runtime = "nodejs";

// Safety caps so a single broadcast can't fan out unbounded.
const MAX_RECIPIENTS = 1000;
const MAX_SUBJECT = 140;
const MAX_MESSAGE = 4000;
const BATCH = 20; // concurrent sends per batch

/** Send an announcement email to every newsletter subscriber (admin or editor). */
export async function POST(req: Request) {
  // Announcements are content, so editors can send them too.
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin", "editor"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { decoded } = staff;

  let body: { subject?: string; message?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const subject = String(body.subject ?? "").trim().slice(0, MAX_SUBJECT);
  const message = String(body.message ?? "").trim().slice(0, MAX_MESSAGE);
  if (!subject) return NextResponse.json({ error: "Falta el asunto" }, { status: 400 });
  if (!message) return NextResponse.json({ error: "Falta el mensaje" }, { status: 400 });

  // Collect unique subscriber emails (capped).
  const snap = await adminDb().collection("subscribers").limit(MAX_RECIPIENTS).get();
  const emails: string[] = [];
  const seen = new Set<string>();
  snap.forEach((d) => {
    const e = String((d.data() as { email?: unknown }).email ?? "").trim().toLowerCase();
    if (e && !seen.has(e)) {
      seen.add(e);
      emails.push(e);
    }
  });

  if (emails.length === 0) {
    return NextResponse.json({ ok: true, sent: 0, total: 0 });
  }

  const mail = announcementEmail(subject, message);
  let sent = 0;
  for (let i = 0; i < emails.length; i += BATCH) {
    const chunk = emails.slice(i, i + BATCH);
    // This one IS a mailing list, so every copy carries its own one-click
    // unsubscribe — it's what keeps announcements out of the spam folder, and
    // the only honest thing to offer someone who didn't ask for this.
    const results = await Promise.all(
      chunk.map((to) => sendEmail({ to, ...mail, unsubscribeUrl: unsubscribeUrl(to) }))
    );
    sent += results.filter(Boolean).length;
  }

  // Un email masivo no se puede deshacer: siempre queda marcado para revisar.
  await auditLog({
    action: "broadcast.send",
    actor: actorFrom(decoded),
    summary: `Envió el anuncio “${subject}” a ${sent} ${sent === 1 ? "suscriptor" : "suscriptores"}${
      sent < emails.length ? ` (de ${emails.length})` : ""
    }`,
    meta: { subject, sent, total: emails.length },
    flagged: true,
  });
  return NextResponse.json({ ok: true, sent, total: emails.length });
}
