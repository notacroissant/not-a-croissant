import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/** Admin registers this device's FCM token to receive order push notifications. */
// NOTE deliberately NOT audit-logged: registering a device for push
// notifications is low-risk housekeeping, and logging it on every phone
// re-registration would only bury the entries that matter in the Registro.

export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let token: string;
  try {
    ({ token } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  token = String(token ?? "").trim();
  if (!token || token.includes("/")) return NextResponse.json({ error: "Token inválido" }, { status: 400 });

  await adminDb().doc(`adminPushTokens/${token}`).set({ token, uid: decoded.uid, updatedAt: Date.now() }, { merge: true });
  return NextResponse.json({ ok: true });
}
