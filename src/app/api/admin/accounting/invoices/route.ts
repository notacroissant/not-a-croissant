import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { InvoiceCaptureError, invoiceUploadPath, scanPurchaseInvoice } from "@/lib/invoiceCaptureServer";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { invoiceFailureDiagnostic } from "@/lib/invoiceReadError";
export const runtime = "nodejs";
export const maxDuration = 120;
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const limit = await rateLimit(`invoice-capture:${actor.uid}`, 60, 3_600_000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  try {
    const body = await req.json().catch(() => { throw new InvoiceCaptureError("Solicitud inválida."); });
    if (!body || typeof body !== "object") throw new InvoiceCaptureError("Solicitud inválida.");
    const path = invoiceUploadPath(body.id, body.storagePath);
    return NextResponse.json(await scanPurchaseInvoice(body.id, path, actor.uid, body.retry === true), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof InvoiceCaptureError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.warn("[invoice-capture] request failed", invoiceFailureDiagnostic(e));
    return NextResponse.json({ error: "No se pudo procesar la factura. Puedes reintentar sin duplicarla." }, { status: 503 });
  }
}
