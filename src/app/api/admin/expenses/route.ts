import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Accept only a Firebase Storage https URL for the receipt (or null). */
function validReceiptUrl(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (!/(^|\.)firebasestorage\.googleapis\.com$|(^|\.)storage\.googleapis\.com$|(^|\.)firebasestorage\.app$/.test(u.host)) return null;
    return s;
  } catch {
    return null;
  }
}

/** List recent expenses (admin only). */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const snap = await adminDb().collection("expenses").orderBy("date", "desc").limit(300).get();
  const expenses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return NextResponse.json({ expenses });
}

/** Add an expense (admin only). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const amountCents = Math.round(Number(body.amountCents));
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return NextResponse.json({ error: "Monto inválido" }, { status: 400 });
  }
  const category = String(body.category ?? "").trim().slice(0, 60) || "Otros";
  const note = String(body.note ?? "").trim().slice(0, 300) || null;
  const rawDate = String(body.date ?? "").trim();
  const date = DATE_RE.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);

  const receiptUrl = validReceiptUrl(body.receiptUrl);
  const ref = await adminDb().collection("expenses").add({
    amountCents,
    category,
    note,
    date,
    receiptUrl,
    createdAt: Date.now(),
    createdBy: decoded.email ?? decoded.uid,
  });

  await auditLog({
    action: "expense.save",
    actor: actorFrom(decoded),
    summary: `Cargó un gasto de ${fmtCents(amountCents)} (${category})`,
    meta: { id: ref.id, amountCents, category, date, hasReceipt: Boolean(receiptUrl) },
    flagged: false,
  });
  return NextResponse.json({ ok: true, id: ref.id });
}

/** Delete an expense (admin only). */
export async function DELETE(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const id = new URL(req.url).searchParams.get("id")?.trim() || "";
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });
  // Read the amount before it's gone — best-effort, never blocks the delete.
  const ref = adminDb().doc(`expenses/${id}`);
  const prev = await ref
    .get()
    .then((s) => (s.data() as Record<string, unknown> | undefined) ?? null)
    .catch(() => null);
  await ref.delete();

  const amountCents = Math.round(Number(prev?.amountCents)) || 0;
  const category = String(prev?.category ?? "").trim();
  await auditLog({
    action: "expense.delete",
    actor: actorFrom(decoded),
    summary: `Borró el gasto de ${fmtCents(amountCents)}${category ? ` (${category})` : ""}`,
    meta: { id, amountCents, category: category || null, date: prev?.date ?? null },
    flagged: true,
  });
  return NextResponse.json({ ok: true });
}
