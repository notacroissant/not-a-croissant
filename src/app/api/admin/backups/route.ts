import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { backupStatus, runBackup } from "@/lib/backupServer";
import { recoveryBackupStatus, runRecoveryBackup } from "@/lib/recoveryBackupServer";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return NextResponse.json({ ...await backupStatus(), recovery: await recoveryBackupStatus() }, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const rl = await rateLimit(`backup:${actor.uid}`, 3, 3_600_000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
  const [result, recovery] = await Promise.all([runBackup(), runRecoveryBackup()]);
  return NextResponse.json({ ...await backupStatus(), recovery: await recoveryBackupStatus() }, { status: result.state === "error" || recovery.state === "error" ? 503 : 200 });
}

