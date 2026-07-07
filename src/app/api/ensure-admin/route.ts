import { NextResponse } from "next/server";
import { adminDb, isAdminEmail, verifyBearer } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/**
 * Bootstrap the obrador (admin) role. Called after sign-in; if the caller's email
 * is in ADMIN_EMAILS, promote their user doc to role=admin. No-op otherwise.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const shouldBeAdmin = isAdminEmail(decoded.email);
  if (!shouldBeAdmin) {
    return NextResponse.json({ admin: false });
  }

  await adminDb().doc(`users/${decoded.uid}`).set({ role: "admin" }, { merge: true });
  return NextResponse.json({ admin: true });
}
