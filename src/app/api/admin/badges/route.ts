import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { badgeFromData, slugifyBadge, type Badge } from "@/lib/badges";
import { auditLog, actorFrom } from "@/lib/audit";

export const runtime = "nodejs";

const DOC = "config/badges";

async function readCustom(): Promise<Badge[]> {
  const snap = await adminDb().doc(DOC).get();
  const items = (snap.exists ? (snap.data()?.items as unknown[]) : []) ?? [];
  return (Array.isArray(items) ? items : [])
    .map((x) => badgeFromData(x as Record<string, unknown>))
    .filter((b): b is Badge => !!b);
}

/** List custom badges (builtins live in code). */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return NextResponse.json({ badges: await readCustom() });
}

/** Create or update a custom badge. */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const badge = badgeFromData(body);
  if (!badge) return NextResponse.json({ error: "Badge inválido (falta nombre)" }, { status: 400 });

  const custom = await readCustom();
  const existed = custom.some((b) => b.id === badge.id);
  const next = custom.filter((b) => b.id !== badge.id);
  next.push(badge);
  await adminDb().doc(DOC).set({ items: next.slice(0, 40), updatedAt: Date.now() }, { merge: true });

  await auditLog({
    action: "badge.save",
    actor: actorFrom(decoded),
    summary: `${existed ? "Editó" : "Creó"} la etiqueta de clientes “${badge.label}”`,
    meta: { id: badge.id, label: badge.label, color: badge.color, emoji: badge.emoji },
    flagged: false,
  });
  return NextResponse.json({ ok: true, badge });
}

/** Delete a custom badge by id (builtins can't be deleted). */
export async function DELETE(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const id = slugifyBadge(new URL(req.url).searchParams.get("id") ?? "");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });
  const custom = await readCustom();
  const label = custom.find((b) => b.id === id)?.label ?? id;
  await adminDb().doc(DOC).set({ items: custom.filter((b) => b.id !== id), updatedAt: Date.now() }, { merge: true });

  await auditLog({
    action: "badge.delete",
    actor: actorFrom(decoded),
    summary: `Borró la etiqueta de clientes “${label}”`,
    meta: { id, label },
    flagged: true,
  });
  return NextResponse.json({ ok: true });
}
