import { NextResponse } from "next/server";
import type { Firestore } from "firebase-admin/firestore";
import { adminAuth, adminDb, isAdminEmail, isDriverEmail, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { isEmail, ROLE_ES } from "@/lib/invites";
import {
  DELETE_BLOCK,
  blockMessage,
  blockReason,
  isAccountId,
  openOrdersOf,
  type DeleteBlock,
} from "@/lib/userDelete";
import type { UserRole } from "@/lib/types";

/** For the messages that don't interpolate anything (the "not a user" one). */
const EMPTY_CTX = { email: "", name: "", n: 0, pinnedAs: "admin" as const };

export const runtime = "nodejs";

/**
 * Team management. Roles live in users/{uid}.role and are ONLY ever written here
 * (Admin SDK) — the Firestore rules make the field immutable client-side.
 */

type Role = UserRole;

function isRole(v: string): v is Role {
  return v === "customer" || v === "driver" || v === "editor" || v === "admin" || v === "kitchen";
}

/** How many search hits we return, and how many team members we list. */
const SEARCH_LIMIT = 20;
const TEAM_LIMIT = 100;

export interface TeamMember {
  uid: string;
  email: string;
  name: string;
  role: Role;
  createdAt: number | null;
  /**
   * true = this email is in ADMIN_EMAILS / DRIVER_EMAILS, so /api/ensure-admin
   * re-applies that role on every sign-in and the panel can't take it away.
   */
  envLocked: boolean;
}

/** users/{uid}.createdAt is a serverTimestamp; normalize it to millis for JSON. */
function toMillis(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const ts = v as { toMillis?: () => number } | null;
  if (ts && typeof ts.toMillis === "function") return ts.toMillis();
  return null;
}

function roleOf(data: Record<string, unknown> | undefined): Role {
  const r = String(data?.role ?? "customer");
  return isRole(r) ? r : "customer";
}

/**
 * `authEmail` is the address Firebase Auth holds for the account — the ONLY
 * trustworthy one. users/{uid}.email is a display cache the client used to be
 * able to write, so it must never drive an access decision (nor be shown while
 * granting admin). Falls back to the cached value only when Auth has none.
 */
function toMember(uid: string, data: Record<string, unknown>, authEmail?: string): TeamMember {
  const email = authEmail ?? String(data.email ?? "");
  return {
    uid,
    email,
    name: String(data.name ?? ""),
    role: roleOf(data),
    createdAt: toMillis(data.createdAt),
    envLocked: isAdminEmail(email) || isDriverEmail(email),
  };
}

/** Code point above any character we'd see in an email — closes a prefix range. */
const HIGH = "\uf8ff";

/**
 * Look up users by email. Firestore has no "contains" search, so we use a prefix
 * range (email >= q, email <= q + HIGH) plus an exact match. The range is
 * case-sensitive, so we run it for the text as typed AND lowercased, then keep
 * only the rows that really match.
 */
async function searchUsers(db: Firestore, q: string): Promise<TeamMember[]> {
  const lower = q.toLowerCase();
  const terms = Array.from(new Set([q, lower]));
  const col = db.collection("users");

  const snaps = await Promise.all([
    ...terms.map((t) => col.where("email", ">=", t).where("email", "<=", `${t}${HIGH}`).limit(SEARCH_LIMIT).get()),
    ...terms.map((t) => col.where("email", "==", t).limit(5).get()),
  ]);

  // Candidates come from the (client-writable) cached email, so re-check every
  // hit against the real Auth address before returning or displaying it.
  const candidates = new Map<string, Record<string, unknown>>();
  for (const snap of snaps) {
    for (const d of snap.docs) candidates.set(d.id, d.data() as Record<string, unknown>);
  }
  const emails = await authEmails([...candidates.keys()]);
  const byUid = new Map<string, TeamMember>();
  for (const [uid, data] of candidates) {
    const member = toMember(uid, data, emails.get(uid));
    if (member.email.toLowerCase().startsWith(lower)) byUid.set(uid, member);
  }
  // Exact lookup uses the same source as invitations, even without a profile.
  if (isEmail(lower)) {
    const account = await adminAuth().getUserByEmail(lower).catch((e: { code?: string }) => {
      if (e.code === "auth/user-not-found") return null;
      throw e;
    });
    if (account && !account.disabled) {
      const profile = await db.doc(`users/${account.uid}`).get();
      byUid.set(account.uid, toMember(account.uid, {
        name: account.displayName ?? "",
        ...profile.data(),
      }, account.email ?? ""));
    }
  }
  return Array.from(byUid.values())
    .sort((a, b) => a.email.localeCompare(b.email))
    .slice(0, SEARCH_LIMIT);
}

/**
 * Resolve the real (Firebase Auth) email for a batch of uids. getUsers takes up
 * to 100 identifiers per call; missing accounts simply don't come back.
 */
async function authEmails(uids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (uids.length === 0) return out;
  try {
    for (let i = 0; i < uids.length; i += 100) {
      const { users } = await adminAuth().getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
      for (const u of users) out.set(u.uid, u.email ?? "");
    }
  } catch (e) {
    console.error("[team] could not resolve auth emails", e);
  }
  return out;
}

/** Admins first, then editors, then drivers; alphabetical inside each group. */
const RANK: Record<Role, number> = { admin: 0, editor: 1, kitchen: 2, driver: 3, customer: 4 };

/**
 * Everything the panel needs to show — and to gate — a delete, resolved on the
 * server because none of it can be trusted from the client: the email shown on
 * a customer card is an admin-editable override, and "is this the last admin"
 * and "does she still owe orders" are facts only the server holds.
 */
export interface DeletableUser {
  uid: string;
  /** From Firebase Auth. The one the confirmation must be typed against. */
  email: string;
  name: string;
  role: Role;
  envLocked: boolean;
  existsInAuth: boolean;
  existsInDb: boolean;
  orderCount: number;
  openOrders: number;
  /** Admins other than this person that really exist in Auth. */
  otherAdmins: number;
  /** null = deletable; otherwise the reason and the sentence to show. */
  block: DeleteBlock | null;
  blockMessage: string;
}

/**
 * Count admins OTHER than `uid` that really exist in Firebase Auth.
 *
 * Counting Firestore docs alone is not enough: a users doc whose Auth account
 * was deleted straight from the Firebase console still says role "admin", and
 * would let the last REAL admin be deleted — locking everyone out of the panel
 * with no way back except the ADMIN_EMAILS variable.
 */
async function countOtherAdmins(db: Firestore, uid: string): Promise<number> {
  const snap = await db.collection("users").where("role", "==", "admin").limit(10).get();
  const others = snap.docs.map((d) => d.id).filter((id) => id !== uid);
  if (others.length === 0) return 0;
  try {
    const { users } = await adminAuth().getUsers(others.map((u) => ({ uid: u })));
    return users.length;
  } catch (e) {
    // Fail SAFE: if we can't confirm the others exist, assume they don't and
    // let the last-admin guard refuse. Better a refused delete than a lockout.
    console.error("[team] could not verify other admins", e);
    return 0;
  }
}

/** Orders belonging to a uid: how many, and how many are still owed. */
async function ordersOf(db: Firestore, uid: string): Promise<{ total: number; open: number }> {
  const snap = await db.collection("orders").where("userId", "==", uid).get();
  const rows = snap.docs.map((d) => {
    const o = d.data() as Record<string, unknown>;
    return {
      status: Number(o.status ?? 0),
      paymentStatus: String(o.paymentStatus ?? ""),
      cancelledAt: (o.cancelledAt as number | null) ?? null,
    };
  });
  return { total: rows.length, open: openOrdersOf(rows) };
}

/** Resolve identity + every delete guard for one person. */
async function inspectUser(db: Firestore, uid: string, actorUid: string): Promise<DeletableUser> {
  const authUser = await adminAuth().getUser(uid).catch(() => null);
  const snap = await db.doc(`users/${uid}`).get();
  const data = (snap.data() ?? {}) as Record<string, unknown>;
  const email = authUser?.email ?? String(data.email ?? "");
  const role = roleOf(snap.exists ? data : undefined);
  const name = authUser?.displayName || String(data.name ?? "");

  const [{ total, open }, otherAdmins] = await Promise.all([
    ordersOf(db, uid),
    role === "admin" ? countOtherAdmins(db, uid) : Promise.resolve(1),
  ]);

  const envPinned = isAdminEmail(email) || isDriverEmail(email);
  const block = blockReason({
    targetUid: uid,
    actorUid,
    targetRole: role,
    envPinned,
    otherAdmins,
    openOrders: open,
  });

  return {
    uid,
    email,
    name,
    role,
    envLocked: envPinned,
    existsInAuth: !!authUser,
    existsInDb: snap.exists,
    orderCount: total,
    openOrders: open,
    otherAdmins,
    block,
    blockMessage: block
      ? blockMessage(block, {
          email,
          name: name || email || "Esta persona",
          n: open,
          pinnedAs: isAdminEmail(email) ? "admin" : "driver",
        })
      : "",
  };
}

/** The team (admins + drivers); with ?q=, users matching that email; with ?uid=, one person's delete check. */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const db = adminDb();

  // ?uid= — everything needed to render (and gate) the delete panel.
  const uid = (new URL(req.url).searchParams.get("uid") ?? "").trim();
  if (uid) {
    if (!isAccountId(uid)) {
      return NextResponse.json({ error: DELETE_BLOCK["not-a-user"].message(EMPTY_CTX) }, { status: 400 });
    }
    return NextResponse.json(await inspectUser(db, uid, decoded.uid));
  }

  const snap = await db.collection("users").where("role", "in", ["admin", "editor", "driver", "kitchen"]).limit(TEAM_LIMIT).get();
  const teamEmails = await authEmails(snap.docs.map((d) => d.id));
  const team = snap.docs
    .map((d) => toMember(d.id, d.data() as Record<string, unknown>, teamEmails.get(d.id)))
    .sort((a, b) => RANK[a.role] - RANK[b.role] || a.email.localeCompare(b.email));

  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  const results = q ? await searchUsers(db, q) : [];
  return NextResponse.json({ team, results });
}

/** One line for the audit log, written for the owner and not for a programmer. */
function describeChange(who: string, from: Role, to: Role): string {
  if (from === to) return `Dejó a ${who} como ${ROLE_ES[to]} (sin cambios)`;
  if (to === "admin") return `Hizo admin a ${who} (antes ${ROLE_ES[from]})`;
  if (from === "admin") return `Sacó como admin a ${who} (ahora ${ROLE_ES[to]})`;
  if (to === "driver") return `Hizo repartidor a ${who} (antes ${ROLE_ES[from]})`;
  if (to === "editor") return `Hizo editor a ${who} (antes ${ROLE_ES[from]})`;
  return `Pasó a ${who} a ${ROLE_ES[to]} (antes ${ROLE_ES[from]})`;
}

/** Change someone's role (admin only). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const uid = String(body.uid ?? "").trim();
  const role = String(body.role ?? "");
  if (!uid) return NextResponse.json({ error: "Falta el uid de la persona" }, { status: 400 });
  if (!isRole(role)) {
    return NextResponse.json({ error: "Rol inválido: usa cliente, repartidor, obrador, editor o admin" }, { status: 400 });
  }

  // (a) Nobody changes their own role — that's how you accidentally lock yourself out.
  if (uid === decoded.uid) {
    return NextResponse.json({ error: "No puedes cambiar tu propio rol. Pídeselo a otra admin." }, { status: 400 });
  }

  const db = adminDb();
  const ref = db.doc(`users/${uid}`);
  const snap = await ref.get();
  // Auth is authoritative; an interrupted first login may leave no profile.
  const target = await adminAuth().getUser(uid).catch((e: { code?: string }) => {
    if (e.code === "auth/user-not-found") return null;
    throw e;
  });
  if (!target || target.disabled) {
    return NextResponse.json({ error: "La cuenta no existe o está deshabilitada." }, { status: 400 });
  }
  const targetEmail = target.email ?? "";
  if (snap.data()?.guest === true) return NextResponse.json({ error: "Esta es una sesión de compra como invitado. Para sumarse al equipo debe crear una cuenta e iniciar sesión con ella." }, { status: 409 });
  let fromRole = roleOf(snap.data());

  // (c) Emails pinned in the server config always win: /api/ensure-admin re-applies
  // that role on every sign-in, so allowing the change here would be a lie — it
  // would silently revert. Note a DRIVER_EMAILS address CAN be promoted to admin:
  // ensure-admin never downgrades an existing admin, so that change does stick.
  if (isAdminEmail(targetEmail) && role !== "admin") {
    return NextResponse.json(
      {
        error: `El email ${targetEmail} está fijado como admin en la configuración del servidor (variable ADMIN_EMAILS en Vercel). Quítalo de ahí primero: si no, vuelve a ser admin la próxima vez que inicie sesión.`,
      },
      { status: 409 }
    );
  }
  if (isDriverEmail(targetEmail) && role === "customer") {
    return NextResponse.json(
      {
        error: `El email ${targetEmail} está fijado como repartidor en la configuración del servidor (variable DRIVER_EMAILS en Vercel). Quítalo de ahí primero: si no, vuelve a ser repartidor la próxima vez que inicie sesión.`,
      },
      { status: 409 }
    );
  }

  // (b) Never leave the business without admins. Counting and writing happen in
  // ONE transaction: with a plain read-then-write, two admins demoting each
  // other at the same time would both see "there are 2" and both commit,
  // leaving zero admins and nobody able to get back into the panel.
  try {
    await db.runTransaction(async (tx) => {
      const current = await tx.get(ref);
      fromRole = roleOf(current.data());
      if (fromRole === "admin" && role !== "admin") {
        const admins = await tx.get(db.collection("users").where("role", "==", "admin").limit(2));
        if (admins.size <= 1) throw new Error("LAST_ADMIN");
      }
      tx.set(
        ref,
        {
          // Only seed missing profiles; preserve existing customer preferences.
          ...(!current.exists ? {
            uid,
            name: target.displayName ?? "",
            email: targetEmail,
            phone: target.phoneNumber ?? null,
            createdAt: Date.parse(target.metadata.creationTime) || Date.now(),
          } : {}),
          role,
          // Provenance only (who touched the role by hand, and when). Nothing reads
          // these for access decisions — the role field itself is the source of truth.
          roleUpdatedAt: Date.now(),
          roleUpdatedBy: decoded.uid,
        },
        { merge: true }
      );
    });
  } catch (e) {
    if ((e as Error).message === "LAST_ADMIN") {
      return NextResponse.json({ error: "Tiene que quedar al menos una admin." }, { status: 409 });
    }
    throw e;
  }

  await auditLog({
    action: "role.change",
    actor: actorFrom(decoded),
    summary: describeChange(targetEmail || uid, fromRole, role),
    meta: { targetUid: uid, targetEmail, fromRole, toRole: role },
    flagged: true,
  });

  return NextResponse.json({ ok: true, uid, role });
}

/**
 * Delete an account for good (admin only).
 *
 * The order below is deliberate, and each step is chosen for what it leaves
 * behind when the NEXT one fails:
 *
 *  1. disable + revoke  — idempotent and reversible. The person is locked out
 *     from this moment on, so every later failure still leaves them out.
 *  2. delete users/{uid} in a transaction — this is what actually gates access
 *     (roleOfUid returns "customer" when the doc is missing, and the Storage
 *     isStaff() rule fails closed on it). Doing it BEFORE the Auth account
 *     means a failure at step 4 leaves someone with a login and no powers,
 *     rather than an orphan doc granting admin to nobody — which would also
 *     inflate the admin count and fool the last-admin guard.
 *  3. satellites — only after the transaction has committed, so a refused
 *     delete (LAST_ADMIN) never destroys a subscription or a customer note.
 *  4. delete the Auth account.
 *
 * Orders are deliberately NOT touched: the sale already happened and the books
 * have to keep adding up. That means this deletes the ACCOUNT, not the person —
 * their name, phone and address stay denormalized on every past order.
 */
export async function DELETE(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const uid = (new URL(req.url).searchParams.get("uid") ?? "").trim();
  if (!uid) return NextResponse.json({ error: "Falta el uid de la persona" }, { status: 400 });

  const db = adminDb();
  const info = await inspectUser(db, uid, decoded.uid);

  // Neither half exists — nothing to do. Note this is NOT "the doc must exist":
  // a half-finished delete (doc gone, account left) has to stay retriable, and
  // an account whose profile never got written has to stay cleanable.
  if (!info.existsInAuth && !info.existsInDb) {
    return NextResponse.json({ error: "Esa cuenta ya no existe." }, { status: 404 });
  }

  if (info.block) {
    return NextResponse.json({ error: info.blockMessage }, { status: DELETE_BLOCK[info.block].status });
  }

  const steps: Record<string, boolean> = {};

  // 1. Lock them out first, reversibly, before anything is destroyed.
  if (info.existsInAuth) {
    try {
      await adminAuth().updateUser(uid, { disabled: true });
      await adminAuth().revokeRefreshTokens(uid);
      steps.lockedOut = true;
    } catch (e) {
      console.error("[team] could not lock the account before deleting", e);
    }
  }

  // 2. The role doc, guarded against leaving the business with zero admins.
  // Counting and deleting share ONE transaction so two admins deleting each
  // other at the same time can't both read "there are 2" and both commit.
  try {
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(db.doc(`users/${uid}`));
      if (!cur.exists) return; // already gone; we're here to finish the Auth half
      if (roleOf(cur.data() as Record<string, unknown>) === "admin") {
        const admins = await tx.get(db.collection("users").where("role", "==", "admin").limit(2));
        if (admins.size <= 1) throw new Error("LAST_ADMIN");
      }
      tx.delete(db.doc(`users/${uid}`));
    });
    steps.profileDeleted = true;
  } catch (e) {
    if ((e as Error).message === "LAST_ADMIN") {
      return NextResponse.json({ error: "Tiene que quedar al menos una admin." }, { status: 409 });
    }
    throw e;
  }

  // 3. The leftovers. Best-effort: none of them is worth failing the delete for,
  // and step 1 already means the person is out either way.
  await Promise.allSettled([
    // An orphaned subscription would sit active forever and be silently skipped
    // by the weekly cron every Monday.
    db.doc(`subscriptions/${uid}`).delete().then(() => { steps.subscriptionDeleted = true; }),
    // A tombstone, NOT a delete: the customer card is built from orders, which
    // survive, so the card stays on screen. Without this marker the owner would
    // press "borrar" again and get a confusing 404. Overwrites (no merge) so the
    // hand-typed note and overrides really go.
    db.doc(`customerMeta/${encodeURIComponent(uid)}`).set({
      key: uid,
      deletedAt: Date.now(),
      note: null,
      badges: [],
      nameOverride: null,
      phoneOverride: null,
      emailOverride: null,
      updatedAt: Date.now(),
    }).then(() => { steps.metaTombstoned = true; }),
    // Their referral code is a live discount anyone could still redeem, and it
    // would let them redeem their own code if they ever registered again (the
    // self-referral check compares referrerUid to the CURRENT uid). Orders keep
    // couponCode/discountCents denormalized, so the books don't move.
    db.collection("coupons").where("referrerUid", "==", uid).get().then(async (snap) => {
      await Promise.all(snap.docs.map((d) => d.ref.delete()));
      steps.couponsDeleted = true;
    }),
    db.collection("adminPushTokens").where("uid", "==", uid).get().then(async (snap) => {
      await Promise.all(snap.docs.map((d) => d.ref.delete()));
      steps.pushTokensDeleted = true;
    }),
    ...(info.email
      ? [db.doc(`subscribers/${encodeURIComponent(info.email)}`).delete().then(() => { steps.newsletterDeleted = true; })]
      : []),
  ]);

  // 4. The account itself.
  if (info.existsInAuth) {
    try {
      await adminAuth().deleteUser(uid);
      steps.authDeleted = true;
    } catch (e) {
      // Two admins pressing the button at once: the loser sees "already gone",
      // which is the outcome they wanted.
      if ((e as { code?: string })?.code === "auth/user-not-found") steps.authDeleted = true;
      else console.error("[team] could not delete the auth account", e);
    }
  }

  // Written whatever happened: a HALF-done irreversible delete is exactly the
  // thing you want a record of, and after this there's nothing left to query.
  await auditLog({
    action: "user.delete",
    actor: actorFrom(decoded),
    summary:
      info.orderCount > 0
        ? `Borró la cuenta de ${info.email || uid} (${ROLE_ES[info.role]}) — sus ${info.orderCount} pedidos quedan`
        : `Borró la cuenta de ${info.email || uid} (${ROLE_ES[info.role]})`,
    meta: {
      targetUid: uid,
      targetEmail: info.email,
      targetName: info.name,
      role: info.role,
      orderCount: info.orderCount,
      steps,
    },
    flagged: true,
  });

  const complete = steps.profileDeleted && (!info.existsInAuth || steps.authDeleted);
  return NextResponse.json({ ok: true, complete, steps });
}
