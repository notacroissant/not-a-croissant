import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { validTerms, type PaymentTerms } from "@/lib/paymentTerms";

export const runtime = "nodejs";

/** Plain-Spanish name for each field of the customer card, for the audit line. */
const META_LABELS: Record<string, string> = {
  note: "nota",
  paymentTerms: "plazo de pago",
  badges: "etiquetas",
  nameOverride: "nombre",
  phoneOverride: "teléfono",
  emailOverride: "email",
};

export interface CustomerMeta {
  key: string;
  paymentTerms?: PaymentTerms | null;
  note?: string | null;
  badges?: string[];
  nameOverride?: string | null;
  phoneOverride?: string | null;
  emailOverride?: string | null;
  updatedAt?: number;
  /**
   * Set when the account behind this card was deleted. The card itself stays —
   * it is built from orders, which survive on purpose — so this is what tells
   * the panel to show "cuenta borrada" and stop offering the delete button.
   */
  deletedAt?: number | null;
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
  if (body.paymentTerms !== undefined) {
    const t = body.paymentTerms;
    if (key === "manual" || encodeURIComponent(key).length > 300 || (t !== null && !validTerms(t))) {
      return NextResponse.json({ error: "Revisa la ficha y el plazo de pago." }, { status: 400 });
    }
    patch.paymentTerms = t === null ? null : { from: t.from, days: t.days };
  }
  if (body.note !== undefined) patch.note = String(body.note ?? "").trim().slice(0, 500) || null;
  if (Array.isArray(body.badges)) {
    patch.badges = (body.badges as unknown[]).map((b) => String(b)).filter(Boolean).slice(0, 20);
  }
  if (body.name !== undefined) patch.nameOverride = String(body.name ?? "").trim().slice(0, 120) || null;
  if (body.phone !== undefined) { patch.phoneOverride = String(body.phone ?? "").trim().slice(0, 40) || null; patch.phoneE164 = normalizeWhatsappPhone(patch.phoneOverride); }
  if (body.email !== undefined) patch.emailOverride = String(body.email ?? "").trim().toLowerCase().slice(0, 200) || null;

  await adminDb().doc(`customerMeta/${docId(key)}`).set(patch, { merge: true });

  const changed = Object.keys(patch).filter((k) => k !== "updatedAt");
  const labels = changed.map((k) => META_LABELS[k]).filter(Boolean);
  await auditLog({
    action: "customer.meta-save",
    actor: actorFrom(decoded),
    summary: labels.length
      ? `Editó la ficha del cliente ${key} (${labels.join(", ")})`
      : `Guardó la ficha del cliente ${key} (sin cambios)`,
    meta: { key, changed, badges: patch.badges },
    flagged: false,
  });
  return NextResponse.json({ ok: true });
}
