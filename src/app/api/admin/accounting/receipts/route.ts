import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { AccountingReceiptError, finalizeAccountingReceipt, prepareAccountingReceipt, readPrivateReceipt } from "@/lib/accountingReceiptServer";
import { rateLimit } from "@/lib/rateLimit";
export const runtime = "nodejs";
export const maxDuration = 120;
const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Authorization", "X-Content-Type-Options": "nosniff" };
const errorResponse = (error: unknown) => NextResponse.json({ error: error instanceof AccountingReceiptError ? error.message : "No se pudo acceder al comprobante. Vuelve a intentarlo." }, { status: error instanceof AccountingReceiptError ? error.status : 503, headers });
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403, headers });
  const limit = await rateLimit(`accounting-receipts:${actor.uid}`, 120, 3_600_000);
  if (!limit.ok) return NextResponse.json({ error: "Has realizado demasiadas cargas. Inténtalo más tarde." }, { status: 429, headers: { ...headers, "Retry-After": String(limit.retryAfterSec) } });
  try {
    const body = await req.json().catch(() => { throw new AccountingReceiptError("Solicitud inválida."); });
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new AccountingReceiptError("Solicitud inválida.");
    if (body.action === "prepare") return NextResponse.json(await prepareAccountingReceipt(body.id, body.contentType, body.kind, actor.uid), { headers });
    if (body.action === "finalize") return NextResponse.json(await finalizeAccountingReceipt(body.id, body.generation, actor.uid), { headers });
    throw new AccountingReceiptError("Solicitud inválida.");
  } catch (error) { return errorResponse(error); }
}
export async function GET(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403, headers });
  try {
    const url = new URL(req.url), result = await readPrivateReceipt(url.searchParams.get("kind"), url.searchParams.get("id"));
    return new Response(Uint8Array.from(result.bytes), { headers: { ...headers,
      "Content-Type": result.contentType, "Content-Length": String(result.bytes.length),
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "same-origin",
    } });
  } catch (error) { return errorResponse(error); }
}
