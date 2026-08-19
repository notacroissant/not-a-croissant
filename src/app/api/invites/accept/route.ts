import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { auditLog } from "@/lib/audit";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { normalizeLocale } from "@/lib/i18n";
import {
  INVITE_ERROR,
  MIN_PASSWORD,
  ROLE_ES,
  inviteState,
  type InviteDoc,
} from "@/lib/invites";

export const runtime = "nodejs";

/**
 * Accept a team invitation — PUBLIC by necessity: the whole point is that the
 * invited person has no account yet. Everything that matters is taken from the
 * invitation document, never from the request body: the email is the one that
 * was invited, and the role is the one the owner chose.
 *
 * Rate-limited on both verbs because an unauthenticated endpoint that reveals
 * whether a token exists is exactly the shape you can brute-force.
 */

const READ_LIMIT = 30; // token lookups per IP…
const WRITE_LIMIT = 10; // …and completions per IP
const WINDOW_MS = 10 * 60 * 1000;

function tokenOf(req: Request): string {
  return (new URL(req.url).searchParams.get("token") ?? "").trim().slice(0, 64);
}

async function loadInvite(token: string): Promise<InviteDoc | null> {
  if (!token) return null;
  const snap = await adminDb().doc(`invites/${token}`).get();
  return snap.exists ? (snap.data() as InviteDoc) : null;
}

/** What the invitation page shows before asking for a password. */
export async function GET(req: Request) {
  const gate = await rateLimit(`invite-read:${clientIp(req)}`, READ_LIMIT, WINDOW_MS);
  if (!gate.ok) return tooManyRequests(gate.retryAfterSec);

  const token = tokenOf(req);
  const invite = await loadInvite(token);
  const state = inviteState(invite, Date.now());
  if (state !== "ok" || !invite) {
    return NextResponse.json({ valid: false, reason: INVITE_ERROR[state as "missing"] }, { status: 200 });
  }
  return NextResponse.json({
    valid: true,
    email: invite.email,
    role: invite.role,
    // El nombre es lo que se enseña; el email queda de reserva sólo para
    // invitaciones viejas, anteriores a que se guardara el nombre.
    invitedByName: invite.invitedByName ?? "",
    invitedByEmail: invite.invitedByEmail,
  });
}

/** Create the account (or just grant the role, if it already exists) and sign them in. */
export async function POST(req: Request) {
  const gate = await rateLimit(`invite-accept:${clientIp(req)}`, WRITE_LIMIT, WINDOW_MS);
  if (!gate.ok) return tooManyRequests(gate.retryAfterSec);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const token = String(body.token ?? "").trim().slice(0, 64);
  const password = typeof body.password === "string" ? body.password : "";
  const name = String(body.name ?? "").trim().slice(0, 120);
  const locale = normalizeLocale(typeof body.locale === "string" ? body.locale : null) ?? "es";

  if (password.length < MIN_PASSWORD) {
    return NextResponse.json({ error: `La contraseña necesita al menos ${MIN_PASSWORD} caracteres.` }, { status: 400 });
  }

  const db = adminDb();
  const ref = db.doc(`invites/${token}`);
  const invite = await loadInvite(token);
  const state = inviteState(invite, Date.now());
  if (state !== "ok" || !invite) {
    return NextResponse.json({ error: INVITE_ERROR[state as "missing"] }, { status: 400 });
  }

  // ORDEN IMPORTANTE: primero se quema la invitación, después se crea la cuenta.
  //
  // Al revés (que es como estaba), cualquier fallo entre los dos pasos dejaba
  // una cuenta de Firebase Auth ya verificada, con la contraseña que mandó quien
  // llamó, para una dirección que esa persona no controla. Y como el correo
  // queda "verificado", esa cuenta pasa después por buena.
  //
  // Reclamar primero invierte el sentido del fallo: lo peor que puede pasar es
  // que una invitación se gaste sin cuenta creada, y eso se arregla invitando de
  // nuevo. Nunca queda una cuenta de más.
  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    if ((snap.data() as InviteDoc).acceptedAt) return false;
    tx.update(ref, { acceptedAt: Date.now() });
    return true;
  });
  if (!claimed) {
    return NextResponse.json({ error: INVITE_ERROR.used }, { status: 400 });
  }

  // If the address gained an account between the invitation and this click, do
  // NOT set a password on it: a forwarded invitation would become a takeover.
  // Grant the role and send them through the normal sign-in.
  const existing = await adminAuth()
    .getUserByEmail(invite.email)
    .catch(() => null);

  let uid: string;
  let created = false;
  try {
    if (existing) {
      uid = existing.uid;
    } else {
      const user = await adminAuth().createUser({
        email: invite.email,
        password,
        displayName: name || undefined,
        // They proved they control the inbox by opening the link, and
        // /api/ensure-admin refuses to promote an unverified address.
        emailVerified: true,
      });
      uid = user.uid;
      created = true;
    }
  } catch (e) {
    // Devolver la invitación si la cuenta no se llegó a crear: reservar y
    // liberar, igual que el stock en /api/orders. Sin esto, un error pasajero
    // de Firebase quemaba la invitación para siempre y había que invitar de
    // nuevo a mano.
    await ref.update({ acceptedAt: null }).catch(() => {});
    throw e;
  }

  // El uid recién se conoce aquí, así que se estampa ahora (la invitación ya
  // estaba reclamada, que es lo único que hacía falta para el uso único).
  await ref.update({ acceptedUid: uid });

  await db.doc(`users/${uid}`).set(
    {
      uid,
      email: invite.email,
      name: name || existing?.displayName || "",
      role: invite.role,
      locale,
      roleUpdatedAt: Date.now(),
      roleUpdatedBy: invite.invitedByUid,
      ...(created
        ? { phone: null, defaultPickup: null, address: null, notifyBatches: true, createdAt: Date.now() }
        : {}),
    },
    { merge: true }
  );

  await auditLog({
    action: "invite.accept",
    actor: { uid, email: invite.email },
    summary: `${invite.email} aceptó la invitación y quedó como ${ROLE_ES[invite.role]}`,
    meta: { email: invite.email, role: invite.role, token, invitedByUid: invite.invitedByUid, accountCreated: created },
    flagged: true,
  });

  // A brand-new account gets signed in on the spot; an existing one has its own
  // password, which we must not bypass.
  const customToken = created ? await adminAuth().createCustomToken(uid) : null;
  return NextResponse.json({ ok: true, role: invite.role, email: invite.email, customToken, created });
}
