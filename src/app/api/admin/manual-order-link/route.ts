import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { issueManualOrderLink, ManualLinkError } from "@/lib/manualOrderLink";

export const runtime = "nodejs";
export async function POST(req: Request) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const data = await req.json();
    const result = await issueManualOrderLink(data?.orderId);
    await auditLog({ action: "order.note", actor: actorFrom(admin),
      summary: "Generó un enlace privado para completar un pedido manual",
      meta: { orderId: data.orderId }, flagged: false });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof ManualLinkError ? err.message : "No se pudo crear el enlace." },
      { status: err instanceof ManualLinkError ? err.status : 500 });
  }
}
