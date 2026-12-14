import "server-only";
import { adminDb } from "./firebase/admin";

/**
 * Audit log — an append-only record of every sensitive action taken from the
 * admin panel: who did it, when, on what, and whether it was risky.
 *
 * Written server-side only (Admin SDK) so it can't be forged or edited from the
 * client, and read back through /api/admin/audit. Logging is best-effort: a
 * logging failure must never break the action the owner just took.
 */

export type AuditAction =
  | "whatsapp.manage"
  | "whatsapp.reply"
  | "accounting.sync"
  | "accounting.change"
  | "kitchen.change"
  | "kitchen.config"
  // Payments / money
  | "payment.verify"
  | "payment.unverify"
  | "order.refund"
  | "order.cancel"
  // Order flow
  | "order.advance"
  | "driver.assign"
  | "order.confirm-date"
  | "order.note"
  | "order.manual-create"
  | "order.prepaid-create"
  | "preorder.status"
  // Editar un pedido ya creado: cambia productos, cantidades o descuento, y
  // con eso el total. Va siempre marcada — es dinero.
  | "order.edit"
  // Mandarle la factura de Stripe a un cliente: es pedirle dinero, con su
  // nombre y su importe, así que va marcada.
  | "order.invoice"
  | "order.invoice.sync"
  // Corregir a mano si un pedido está pagado y por qué medio. Va marcada
  // cuando declara dinero cobrado que la aplicación no cobró.
  | "order.payment"
  // Fijar el estado del pedido a mano, incluido hacia atrás.
  | "order.set-status"
  // Adjuntar (o quitar) el comprobante de un Zelle. Va marcada: es la prueba
  // de un cobro, y tiene que poder mirarse quién la puso y cuándo.
  | "order.zelle-confirmed"
  | "order.zelle-proof"
  | "order.zelle-proof.revisar"
  | "order.zelle-proof.tip"
  // Catalog & business config
  | "config.save"
  // Los textos de la página, editados desde el panel. Van marcados: cambian lo
  // que el sitio le dice en público a quien todavía no compró.
  | "texts.save"
  // Encender o apagar un correo automático, y a quién le llegan los avisos
  // internos. Va marcada: apagar el correo de un pedido pagado no deja rastro
  // en ningún otro sitio, y se descubre semanas después.
  | "emails.config"
  | "email.retry"
  | "email.campaign"
  | "newsletter.unsubscribe"
  | "texts.reset"
  | "product.save"
  | "product.delete"
  | "member.manage"
  | "member.invite"
  | "coupon.save"
  | "coupon.delete"
  | "expense.save"
  | "expense.delete"
  // Customers
  | "badge.save"
  | "badge.delete"
  | "customer.meta-save"
  | "broadcast.send"
  // Team
  | "role.change"
  | "invite.send"
  | "invite.accept"
  | "invite.revoke"
  // Accounts. Covers customers too, not just staff — it's the only irreversible
  // action in the panel, so it is always flagged.
  | "user.delete";

export interface AuditActor {
  uid: string;
  email: string;
}

export interface AuditEntry {
  action: AuditAction;
  actor: AuditActor;
  /** One-line Spanish summary shown in the panel's Registro tab. */
  summary: string;
  /** Structured detail (order number, amounts, before → after). */
  meta?: Record<string, unknown>;
  /**
   * Marks an action that deserves a second look — e.g. a Zelle order marked
   * paid with NO receipt uploaded, or a role change. Highlighted in the UI.
   */
  flagged?: boolean;
}

/**
 * Strip undefined values RECURSIVELY — Firestore rejects them anywhere in the
 * document, and meta already carries nested objects (e.g. config.save's
 * { changed, values }). A nested undefined would make the write fail silently
 * (auditLog is fail-open), losing the record of a sensitive action.
 */
function stripUndefined(v: unknown): unknown {
  if (Array.isArray(v)) return v.filter((x) => x !== undefined).map(stripUndefined);
  if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (x !== undefined) out[k] = stripUndefined(x);
    }
    return out;
  }
  return v;
}

function clean(meta: Record<string, unknown> | undefined): Record<string, unknown> {
  return stripUndefined(meta ?? {}) as Record<string, unknown>;
}

/**
 * Append an entry to the `auditLog` collection. Never throws — a failure to log
 * is reported to the console but does not propagate to the caller.
 */
export async function auditLog(entry: AuditEntry): Promise<void> {
  try {
    await adminDb().collection("auditLog").add({
      action: entry.action,
      actorUid: entry.actor.uid,
      actorEmail: entry.actor.email,
      summary: entry.summary.slice(0, 300),
      meta: clean(entry.meta),
      flagged: entry.flagged === true,
      createdAt: Date.now(),
    });
  } catch (e) {
    console.error("[audit] failed to record", entry.action, e);
  }
}

/** Build an actor from a decoded Firebase token. */
export function actorFrom(decoded: { uid: string; email?: string | null; name?: string | null }): AuditActor {
  return { uid: decoded.uid, email: decoded.email || decoded.name || decoded.uid };
}
