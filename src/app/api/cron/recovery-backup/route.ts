import { NextResponse } from "next/server";
import { runRecoveryBackup } from "@/lib/recoveryBackupServer";
import { backupStatus } from "@/lib/backupServer";
import { notifyError } from "@/lib/notifyError";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const result = await runRecoveryBackup();
  const database = await backupStatus();
  if (database.stale || database.state === "error") await notifyError("Falta una copia reciente de la base de datos", new Error("Revisa el estado de las copias en el panel."));
  return NextResponse.json({ ok: result.state === "ok" && !database.stale, state: result.state }, { status: result.state === "error" || database.stale ? 503 : 200 });
}
