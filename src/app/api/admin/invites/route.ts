import { NextResponse } from "next/server";
import { adminAuth, adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { randomCode } from "@/lib/orderNum";
import { sendEmail, teamInviteEmail } from "@/lib/email";
import { siteBaseUrl } from "@/lib/site";
import { normalizeLocale } from "@/lib/i18n";
import {
  INVITE_TTL_MS,
  ROLE_ES,
  isEmail,
  inviterLabel,
  isInvitableRole,
  normalizeEmail,
  type InviteDoc,
} from "@/lib/invites";

export const runtime = "nodejs";

/**
 * Team invitations (admin only). Roles can only be changed for people who
 * already signed in once; this is how somebody who has never used the app
 * becomes part of the team without the owner having to chase them first.
 */

const LIST_LIMIT = 50;
/** 32 chars from the code alphabet ≈ 158 bits — not guessable. */
const TOKEN_LEN = 32;

export interface InviteRow {
  token: string;
  email: string;
  role: string;
  invitedByEmail: string;
  createdAt: number;
  expiresAt: number;
  acceptedAt: number | null;
}

function toRow(token: string, d: InviteDoc): InviteRow {
  return {
    token,
    email: d.email,
    role: d.role,
    invitedByEmail: d.invitedByEmail,
    createdAt: d.createdAt,
    expiresAt: d.expiresAt,
    acceptedAt: d.acceptedAt,
  };
}

/** Pending (and recently accepted) invitations, newest first. */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const snap = await adminDb().collection("invites").orderBy("createdAt", "desc").limit(LIST_LIMIT).get();
  const invites = snap.docs.map((d) => toRow(d.id, d.data() as InviteDoc));
  return NextResponse.json({ invites });
}

/** Invite someone by email. */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const email = normalizeEmail(body.email);
  const role = String(body.role ?? "");
  // El idioma lo elige quien invita: es el único correo cuyo destinatario aún
  // no existe en ningún lado, así que no hay perfil ni navegador que consultar.
  const locale = normalizeLocale(typeof body.locale === "string" ? body.locale : null) ?? "es";
  if (!isEmail(email)) return NextResponse.json({ error: "Escribe un email válido." }, { status: 400 });
  if (!isInvitableRole(role)) {
    return NextResponse.json({ error: "Elige un rol: administrador, editor o repartidor." }, { status: 400 });
  }

  // Someone who already has an account doesn't need an invitation — and sending
  // one would be a way to hand out a password-set link for an existing account.
  // Point the owner at the search box instead.
  const existing = await adminAuth()
    .getUserByEmail(email)
    .catch(() => null);
  if (existing) {
    return NextResponse.json(
      {
        error: `${email} ya tiene cuenta. Buscala por email aquí abajo y asignale el rol directamente.`,
        alreadyRegistered: true,
      },
      { status: 409 }
    );
  }

  const db = adminDb();
  // One live invitation per address: re-inviting replaces the old token so an
  // earlier email stops working.
  const prior = await db.collection("invites").where("email", "==", email).where("acceptedAt", "==", null).get();
  const batch = db.batch();
  for (const d of prior.docs) batch.delete(d.ref);

  const token = randomCode(TOKEN_LEN);
  const now = Date.now();
  const invite: InviteDoc = {
    email,
    role,
    invitedByUid: decoded.uid,
    invitedByEmail: decoded.email ?? "",
    // El nombre es lo que ve quien recibe; el email se guarda sólo para el
    // registro de quién invitó a quién.
    invitedByName: inviterLabel(decoded.name),
    locale,
    createdAt: now,
    expiresAt: now + INVITE_TTL_MS,
    acceptedAt: null,
    acceptedUid: null,
  };
  batch.set(db.doc(`invites/${token}`), invite);
  await batch.commit();

  const url = `${siteBaseUrl()}/invite?token=${token}`;
  const mail = teamInviteEmail(role, url, invite.invitedByName ?? "", locale);
  const sent = await sendEmail({ to: email, ...mail });

  await auditLog({
    action: "invite.send",
    actor: actorFrom(decoded),
    summary: `Invitó a ${email} como ${ROLE_ES[role]}`,
    meta: { email, role, token, locale, replaced: prior.size },
    // Handing out access is exactly what the owner should be able to review.
    flagged: true,
  });

  return NextResponse.json({ ok: true, token, emailSent: sent !== false, invite: toRow(token, invite) });
}

/** Revoke a pending invitation. */
export async function DELETE(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const token = (new URL(req.url).searchParams.get("token") ?? "").trim();
  if (!token) return NextResponse.json({ error: "Falta el token" }, { status: 400 });

  const ref = adminDb().doc(`invites/${token}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Esa invitación ya no existe" }, { status: 404 });
  const invite = snap.data() as InviteDoc;
  await ref.delete();

  await auditLog({
    action: "invite.revoke",
    actor: actorFrom(decoded),
    summary: `Anuló la invitación de ${invite.email} (${ROLE_ES[invite.role]})`,
    meta: { email: invite.email, role: invite.role, token },
    flagged: false,
  });

  return NextResponse.json({ ok: true });
}
