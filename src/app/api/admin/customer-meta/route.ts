import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export interface CustomerMeta {
  key: string;
  note?: string | null;
  badges?: string[];
  nameOverride?: string | null;
  phoneOverride?: string | null;
  emailOverride?: string | null;
  updatedAt?: number;
}

const docId = (key: string) => encodeURIComponent(key).slice(0, 300);

/** List all customer metas (admin only). */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const snap = await adminDb().collection("customerMeta").limit(500).get();
  const metas = snap.docs.map((d) => ({ key: decodeURIComponent(d.id), ...(d.data() as Omit<CustomerMeta, "key">) }));
  return NextResponse.json({ metas });
}

/** Upsert a customer's meta (note, badges, and hand-edited name/phone/email overrides). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const key = String(body.key ?? "").trim();
  if (!key || key === "—") return NextResponse.json({ error: "Falta la clave del cliente" }, { status: 400 });

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  if (body.note !== undefined) patch.note = String(body.note ?? "").trim().slice(0, 500) || null;
  if (Array.isArray(body.badges)) {
    patch.badges = (body.badges as unknown[]).map((b) => String(b)).filter(Boolean).slice(0, 20);
  }
  if (body.name !== undefined) patch.nameOverride = String(body.name ?? "").trim().slice(0, 120) || null;
  if (body.phone !== undefined) patch.phoneOverride = String(body.phone ?? "").trim().slice(0, 40) || null;
  if (body.email !== undefined) patch.emailOverride = String(body.email ?? "").trim().toLowerCase().slice(0, 200) || null;

  await adminDb().doc(`customerMeta/${docId(key)}`).set(patch, { merge: true });
  return NextResponse.json({ ok: true });
}
