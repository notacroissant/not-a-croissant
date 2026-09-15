import type { UserRole } from "./types";

/**
 * Team invitations. The owner types an email, we mint a single-use token and
 * email a link; clicking it just asks for a name and a password. This is the
 * only way to onboard someone who has never signed in — role changes still
 * require an existing account.
 *
 * The pure parts live here so they can be unit-tested without Firestore.
 */

/** Roles the owner can hand out by invitation (never "customer" — that's the default). */
export const INVITABLE_ROLES: UserRole[] = ["admin", "editor", "driver", "kitchen"];

export function isInvitableRole(v: string): v is UserRole {
  return (INVITABLE_ROLES as string[]).includes(v);
}

/** Role in plain Spanish, for the invitation email and the audit lines. */
export const ROLE_ES: Record<UserRole, string> = {
  kitchen: "obrador",
  customer: "cliente",
  driver: "repartidor",
  editor: "editor",
  admin: "administrador",
};

export const ROLE_EN: Record<UserRole, string> = {
  kitchen: "kitchen",
  customer: "customer",
  driver: "driver",
  editor: "editor",
  admin: "administrator",
};

/**
 * What the role actually lets you do, in plain language. Shown in the invitation
 * email AND on the page it links to — from here, so the two can't drift and say
 * different things. Written from the permissions that really exist: an editor is
 * genuinely locked out of orders, customers and money.
 */
export const ROLE_BLURB_ES: Record<UserRole, string> = {
  kitchen: "Puedes ver las cantidades de producción y avanzar pedidos confirmados desde el hub. Las direcciones, pagos, precios y ajustes quedan con administración.",
  customer: "Puedes hacer pedidos como cualquier cliente.",
  driver: "Vas a ver las entregas del día con la dirección y el teléfono de cada cliente, y las vas marcando a medida que las haces.",
  editor: "Vas a cuidar cómo se ve la tienda: fotos, nombres, stock y los anuncios. Los pedidos, los clientes y el dinero no los ves.",
  admin: "Vas a manejar todo: pedidos, pagos, precios, clientes y cupones.",
};

export const ROLE_BLURB_EN: Record<UserRole, string> = {
  kitchen: "You can view production quantities and advance confirmed orders in the kitchen hub. Addresses, payments, prices and settings stay with administrators.",
  customer: "You can order like any customer.",
  driver: "You'll see the day's deliveries with each customer's address and phone, and tick them off as you go.",
  editor: "You'll look after how the shop looks: photos, names, stock and announcements. Orders, customers and money stay out of your view.",
  admin: "You'll run everything: orders, payments, prices, customers and coupons.",
};

/** How long an invitation stays valid. Long enough to sit in an inbox over a weekend. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface InviteDoc {
  email: string;
  role: UserRole;
  invitedByUid: string;
  invitedByEmail: string;
  /**
   * Cómo se llama quien invita, para que ni el asunto ni la carta tengan que
   * enseñar su casilla. Puede faltar en invitaciones viejas, así que quien lo
   * lea tiene que aguantar el hueco.
   */
  invitedByName?: string;
  /**
   * En qué idioma se escribió la invitación.
   *
   * Es el único correo de toda la aplicación que no puede saber el idioma de
   * quien lo recibe: la persona todavía no tiene cuenta ni ha abierto la
   * página, así que no hay nada que consultar. Lo elige quien invita, que es
   * justamente quien la conoce. A partir de que acepta, su propio perfil manda.
   *
   * Puede faltar en invitaciones anteriores a esto: entonces, español.
   */
  locale?: "es" | "en";
  createdAt: number;
  expiresAt: number;
  /** Set once someone completes it — an invitation is single-use. */
  acceptedAt: number | null;
  acceptedUid: string | null;
}

export type InviteState = "ok" | "missing" | "expired" | "used";

/** Why a token can't be used, said the way the invited person will read it. */
export const INVITE_ERROR: Record<Exclude<InviteState, "ok">, string> = {
  missing: "Esta invitación no existe. Pídele a quien te invitó que te mande una nueva.",
  expired: "Esta invitación venció. Pídele a quien te invitó que te mande una nueva.",
  used: "Esta invitación ya se usó. Si la cuenta es tuya, entra con tu email y contraseña.",
};

/** Whether a token is still good, checked server-side on both read and accept. */
export function inviteState(invite: InviteDoc | null, now: number): InviteState {
  if (!invite) return "missing";
  if (invite.acceptedAt) return "used";
  if (now >= invite.expiresAt) return "expired";
  return "ok";
}

/** Normalize an email the same way everywhere (lookup, storage, comparison). */
export function normalizeEmail(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase().slice(0, 200) : "";
}

// Deliberately loose: real-world addresses are stranger than any regex, and the
// invitation only works if the person actually receives it.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(v: string): boolean {
  return EMAIL_RE.test(v);
}

/** Firebase's own minimum. Enforced here so the client can say it before the round trip. */
export const MIN_PASSWORD = 6;

/**
 * Cómo nombrar a quien invita, sin enseñar su casilla.
 *
 * El asunto decía "luna@notacroissant.com te invitó a…" y la carta repetía la
 * dirección: la dueña no quiere que su correo personal viaje en cada
 * invitación. Si hay nombre se usa el nombre; si no, se prefiere no decir nada
 * antes que caer otra vez en la dirección.
 */
export function inviterLabel(name?: string | null): string {
  const limpio = String(name ?? "").trim().replace(/\s+/g, " ");
  // Un nombre que en realidad es una dirección no sirve: sería el mismo
  // problema con otro envoltorio.
  if (!limpio || limpio.includes("@")) return "";
  return limpio.slice(0, 60);
}
