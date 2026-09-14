import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/** Mark a request as contacted/resolved without changing any submitted details. */
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)
    || typeof body.id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.id)
    || !["new", "contacted", "resolved"].includes(String(body.status))) {
    return NextResponse.json({ error: "Solicitud o estado inválido" }, { status: 400 });
  }
  const db = adminDb();
  const ref = db.doc(`preorders/${body.id}`);
  const found = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const status = String(body.status);
    tx.update(ref, { status, updatedAt: Date.now(), updatedBy: actor.uid });
    tx.create(db.collection("auditLog").doc(), {
      action: "preorder.status",
      actor: { uid: actor.uid, email: actor.email ?? "" },
      summary: `Solicitud web: ${status === "resolved" ? "resuelta" : status === "contacted" ? "contactada" : "pendiente"}`,
      meta: { preorderId: ref.id, before: snap.data()?.status ?? "new", after: status },
      flagged: false,
      createdAt: Date.now(),
    });
    return true;
  });
  if (!found) return NextResponse.json({ error: "Solicitud no encontrada" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
