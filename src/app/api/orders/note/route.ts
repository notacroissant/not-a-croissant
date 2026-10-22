import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { guardarNotaInterna } from "@/lib/notaInterna";
import { auditLog, actorFrom } from "@/lib/audit";

export const runtime = "nodejs";

/** Admin saves/clears an internal note on an order (not shown to the customer). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  let note: string;
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    note = String(body.note ?? "");
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  await guardarNotaInterna(orderId, note);

  // Order number just for the audit line — best-effort, never blocks the save.
  const orderNum = await ref
    .get()
    .then((s) => (s.data()?.orderNum as string | undefined) ?? orderId)
    .catch(() => orderId);
  const clean = note.trim();

  await auditLog({
    action: "order.note",
    actor: actorFrom(decoded),
    summary: clean
      ? `Editó la nota interna del pedido ${orderNum}`
      : `Borró la nota interna del pedido ${orderNum}`,
    // Never copy the note's TEXT into the append-only log: internal notes talk
    // about people and the log can't be edited or deleted. Length only.
    meta: { orderId, orderNum, noteLength: clean.length },
    flagged: false,
  });
  return NextResponse.json({ ok: true });
}
