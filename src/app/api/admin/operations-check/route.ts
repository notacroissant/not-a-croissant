import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { operationsHealth, testOperationsAlert } from "@/lib/operationsHealth";
export const runtime = "nodejs";
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return NextResponse.json(await operationsHealth(), { headers: { "Cache-Control": "no-store" } });
}
export async function POST(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const limit = await rateLimit(`operations-check:${user.uid}`, 2, 3_600_000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  return NextResponse.json(await testOperationsAlert());
}
