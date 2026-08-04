import type { UserRole } from "./types";

/**
 * Deleting an account is the only action in the panel with no way back, so the
 * rules live here as pure functions: the button and the API import the SAME
 * checks and the SAME Spanish sentences. A screen that lets you press a button
 * the server then refuses is worse than no button at all.
 */

/**
 * Every hand-entered order is written with this literal as its userId
 * (`/api/admin/manual-order`). It is NOT a person: because the customer list is
 * grouped by `userId || customerEmail`, this single key holds EVERY walk-in and
 * Instagram customer merged into one card.
 */
export const MANUAL_USER_ID = "manual";

/** The customer list's fallback key when an order has neither userId nor email. */
export const UNKNOWN_CUSTOMER_KEY = "—";

export type DeleteBlock = "not-a-user" | "self" | "env-pinned" | "last-admin" | "open-orders";

export interface DeleteCheckInput {
  targetUid: string;
  actorUid: string;
  targetRole: UserRole;
  /** Email listed in ADMIN_EMAILS / DRIVER_EMAILS on the server. */
  envPinned: boolean;
  /**
   * Admins OTHER than this person that really exist — a count, not an
   * "isLastAdmin" flag, because the caller shouldn't have to draw the
   * conclusion, and because the number is meaningless for a non-admin target.
   */
  otherAdmins: number;
  /** Orders still owed: not delivered, or delivered but not paid. */
  openOrders: number;
}

/** null = allowed. The order of these checks IS the order of the guards. */
export function blockReason(i: DeleteCheckInput): DeleteBlock | null {
  if (!isAccountId(i.targetUid)) return "not-a-user";
  if (i.targetUid === i.actorUid) return "self";
  if (i.envPinned) return "env-pinned";
  if (i.targetRole === "admin" && i.otherAdmins < 1) return "last-admin";
  if (i.openOrders > 0) return "open-orders";
  return null;
}

/**
 * Is this key a real account, or one of the customer list's stand-ins?
 *
 * Deliberately conservative: when in doubt it says no, so the failure mode is
 * "the button doesn't show up" and never "the wrong person got deleted". The
 * `manual` bucket in particular is every hand-entered customer at once.
 */
export function isAccountId(key: string): boolean {
  const k = (key ?? "").trim();
  if (!k) return false;
  if (k === MANUAL_USER_ID || k === UNKNOWN_CUSTOMER_KEY) return false;
  // An email here means the order never carried a userId — we never knew who
  // this was, so there is no account to delete. (The charset test below covers
  // it too; this stays because it's the case that actually happens.)
  if (k.includes("@")) return false;
  return /^[A-Za-z0-9]{20,128}$/.test(k);
}

/** Orders that still owe something: undelivered, or delivered but unpaid. */
export function openOrdersOf(
  orders: { status: number; paymentStatus: string; cancelledAt: number | null }[]
): number {
  return orders.filter(
    (o) => !o.cancelledAt && (o.status < 4 || o.paymentStatus === "pending")
  ).length;
}

export interface BlockContext {
  email: string;
  name: string;
  n: number;
  /** Which list pins the email — changes both the role word and the variable. */
  pinnedAs: "admin" | "driver";
}

/**
 * One sentence per reason, and the HTTP status that goes with it. The API sends
 * these verbatim and the panel shows the same words in the tooltip of the
 * disabled button, so the explanation never depends on which side you're on.
 */
export const DELETE_BLOCK: Record<
  DeleteBlock,
  { status: 400 | 409; message: (c: BlockContext) => string }
> = {
  "not-a-user": {
    status: 400,
    message: () =>
      "Esa ficha no es una cuenta: junta los pedidos que cargaste a mano, sin usuario. No hay nada que borrar.",
  },
  self: {
    status: 400,
    message: () => "No puedes borrar tu propia cuenta. Pídeselo a otra admin.",
  },
  "env-pinned": {
    status: 409,
    // Deleting is worse than demoting here: it frees the address. Whoever
    // registers it next gets promoted by /api/ensure-admin on first sign-in.
    message: (c) =>
      c.pinnedAs === "admin"
        ? `El email ${c.email} está fijado como admin en la configuración del servidor (variable ADMIN_EMAILS en Vercel). Si borras la cuenta, ese email queda libre y quien lo registre después entra como admin. Quítalo de ADMIN_EMAILS primero.`
        : `El email ${c.email} está fijado como repartidor en la configuración del servidor (variable DRIVER_EMAILS en Vercel). Si borras la cuenta, ese email queda libre y quien lo registre después entra como repartidor. Quítalo de DRIVER_EMAILS primero.`,
  },
  "last-admin": {
    // Same words as the role-change guard — the two must never disagree.
    status: 409,
    message: () => "Tiene que quedar al menos una admin.",
  },
  "open-orders": {
    status: 409,
    message: (c) =>
      `${c.name} tiene ${c.n} pedido${c.n === 1 ? "" : "s"} sin cerrar (sin entregar o sin pagar). Si borras la cuenta no va a poder verlos ni pagarlos. Entrégalos, cóbralos o cancélalos primero.`,
  },
};

/** Convenience for callers that just want the sentence. */
export function blockMessage(reason: DeleteBlock, c: BlockContext): string {
  return DELETE_BLOCK[reason].message(c);
}

/** Both sides of the typed confirmation get normalized the same way. */
export function normalizeConfirm(v: string): string {
  return (v ?? "").trim().toLowerCase();
}

/**
 * The typed confirmation. An empty `expected` must never match — otherwise a
 * phone-only account (no email on file) would delete on an empty box.
 */
export function confirmMatches(typed: string, expected: string): boolean {
  const want = normalizeConfirm(expected);
  if (!want) return false;
  return normalizeConfirm(typed) === want;
}
