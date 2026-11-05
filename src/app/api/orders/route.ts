import { NextResponse } from "next/server";
import { thanksgivingOrderError } from "@/lib/thanksgiving";
import { POST as createOrder } from "./createOrder";

export const runtime = "nodejs";

/** Keep the established authentication, pricing, reservation and payment handler intact.
 * A bounded copy adds only the campaign's delivery-date constraint. Replays with
 * the original date are still handled by the existing idempotency mechanism.
 */
export async function POST(req: Request) {
  const copy = req.clone();
  const reader = copy.body?.getReader();
  if (!reader) return createOrder(req);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 64 * 1024) {
        void reader.cancel().catch(() => {});
        return NextResponse.json({ error: "El pedido es demasiado grande." }, { status: 413 });
      }
      chunks.push(value);
    }
  } catch {
    return NextResponse.json({ error: "No pudimos leer el pedido. Inténtalo nuevamente." }, { status: 400 });
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return createOrder(req); }
  const error = thanksgivingOrderError(body);
  if (error) return NextResponse.json({ error, code: "THANKSGIVING_DELIVERY_DATE" }, { status: 400 });
  return createOrder(req);
}
