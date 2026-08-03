import { NextResponse } from "next/server";
import { adminDb, isAdminEmail, isDriverEmail, verifyBearer } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";

export const runtime = "nodejs";

/**
 * Bootstrap roles on sign-in. If the caller's email is in ADMIN_EMAILS → admin;
 * else if in DRIVER_EMAILS → driver. No-op (stays customer) otherwise. Never
 * downgrades an existing admin. Runs server-side via the Admin SDK (bypasses rules).
 *
 * How this coexists with hand-made role changes in the panel (/api/admin/team):
 * ADMIN_EMAILS / DRIVER_EMAILS ALWAYS WIN. They are the owner's emergency list —
 * the way back into the panel if a role change ever locks everyone out — so this
 * route keeps re-applying them on every sign-in and does NOT look for any
 * "was demoted by hand" override flag. To keep that honest, the demotion is
 * blocked at the other end instead: /api/admin/team refuses to take the role away
 * from an email that lives in those variables and tells the owner to remove it
 * from ADMIN_EMAILS in Vercel first. One source of truth, no silent revert.
 * (Promoting a DRIVER_EMAILS address to admin by hand does stick — see the
 * "don't demote an existing admin" guard below.)
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  // The email must be VERIFIED before it can grant a role. Sign-up with
  // email+password is open, so without this check anyone could register a
  // pinned ADMIN_EMAILS address (before its real owner ever signs in) and be
  // promoted to admin. Google/Apple accounts arrive verified, so the normal
  // path is unaffected.
  if (!decoded.email_verified) {
    // NOTE: this only skips PROMOTION. An account already stored as admin keeps
    // its role (nothing here ever demotes), so existing admins are unaffected.
    return NextResponse.json({ role: "customer", reason: "email-not-verified" });
  }

  let role: "admin" | "driver" | null = null;
  if (isAdminEmail(decoded.email)) role = "admin";
  else if (isDriverEmail(decoded.email)) role = "driver";

  if (!role) return NextResponse.json({ role: "customer" });

  const ref = adminDb().doc(`users/${decoded.uid}`);
  const snap = await ref.get();
  const prevRole = snap.exists ? String(snap.data()?.role ?? "customer") : "customer";
  // Don't demote an existing admin to driver.
  if (snap.exists && prevRole === "admin" && role !== "admin") {
    return NextResponse.json({ role: "admin" });
  }
  await ref.set({ role }, { merge: true });

  // Record the promotion only when the role really changed: this runs on every
  // single sign-in, and logging a no-op would bury the events that matter.
  if (prevRole !== role) {
    await auditLog({
      action: "role.change",
      actor: actorFrom(decoded),
      summary:
        role === "admin"
          ? "Se autopromovió a admin por estar en ADMIN_EMAILS (configuración del servidor)"
          : "Se autopromovió a repartidor por estar en DRIVER_EMAILS (configuración del servidor)",
      meta: {
        targetUid: decoded.uid,
        targetEmail: decoded.email ?? "",
        fromRole: prevRole,
        toRole: role,
        source: "ensure-admin",
      },
      flagged: true,
    });
  }
  return NextResponse.json({ role });
}
