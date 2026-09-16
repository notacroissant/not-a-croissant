import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { verifyInvoiceProcessor } from "@/lib/documentInvoiceServer";
import { invoiceFailureDiagnostic, InvoiceReadError } from "@/lib/invoiceReadError";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { auditLog } from "@/lib/audit";
export const runtime = "nodejs";
export const maxDuration = 30;
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const data = (await adminDb().doc("accountingInvoiceReader/main").get()).data();
  return NextResponse.json({ processor: data?.processor || "", enabled: data?.enabled === true, projectId: process.env.FIREBASE_ADMIN_PROJECT_ID || "", serviceAccount: process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "" }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const limit = await rateLimit(`invoice-reader-config:${actor.uid}`, 10, 3_600_000); if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.enabled !== "boolean" || (body.enabled && typeof body.processor !== "string")) return NextResponse.json({ error: "Configuración inválida" }, { status: 400 });
  try {
    const processor = body.enabled ? await verifyInvoiceProcessor(body.processor) : "";
    await adminDb().doc("accountingInvoiceReader/main").set({ processor, enabled: body.enabled, updatedAt: Date.now(), updatedBy: actor.uid });
    await auditLog({ action: "accounting.change", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: body.enabled ? "Conectó el lector especializado de facturas" : "Volvió al lector básico de facturas" });
    return NextResponse.json({ processor, enabled: body.enabled });
  } catch (e) {
    console.warn("[invoice-reader] configuration failed", invoiceFailureDiagnostic(e));
    return NextResponse.json({ error: e instanceof InvoiceReadError ? e.message : "No se pudo guardar la configuración del lector." }, { status: 503 });
  }
}
