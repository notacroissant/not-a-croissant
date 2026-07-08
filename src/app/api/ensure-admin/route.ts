import { NextResponse } from "next/server";
import { adminDb, isAdminEmail, isDriverEmail, verifyBearer } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/**
 * Bootstrap roles on sign-in. If the caller's email is in ADMIN_EMAILS → admin;
 * else if in DRIVER_EMAILS → driver. No-op (stays customer) otherwise. Never
 * downgrades an existing admin. Runs server-side via the Admin SDK (bypasses rules).
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  let role: "admin" | "driver" | null = null;
  if (isAdminEmail(decoded.email)) role = "admin";
  else if (isDriverEmail(decoded.email)) role = "driver";

  if (!role) return NextResponse.json({ role: "customer" });

  const ref = adminDb().doc(`users/${decoded.uid}`);
  const snap = await ref.get();
  // Don't demote an existing admin to driver.
  if (snap.exists && snap.data()?.role === "admin" && role !== "admin") {
    return NextResponse.json({ role: "admin" });
  }
  await ref.set({ role }, { merge: true });
  return NextResponse.json({ role });
}
