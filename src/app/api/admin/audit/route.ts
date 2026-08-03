import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/**
 * Audit log — READ ONLY, on purpose. Entries are appended exclusively by the
 * Admin SDK from src/lib/audit.ts, and the Firestore rules deny every client
 * write, so there is deliberately no POST/PATCH/DELETE here: the record of what
 * happened in the panel can't be edited or cleaned up after the fact.
 */

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 300;
/** Ceiling on how many entries we read when a filter is applied (see below). */
const MAX_SCAN = 900;

export interface AuditRow {
  id: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  summary: string;
  meta: Record<string, unknown>;
  flagged: boolean;
  createdAt: number;
}

/**
 * List entries, newest first.
 *   ?limit=   1..300 (default 100)
 *   ?flagged= "1" / "true" → only the ones marked for review
 *   ?action=  exact AuditAction, e.g. "payment.verify"
 *
 * Filters are pushed into the QUERY (where + orderBy) so old flagged entries
 * never silently fall off the "Solo lo sensible" view. That needs the composite
 * indexes declared in firestore.indexes.json (flagged+createdAt and
 * action+createdAt) — deploy them with `firebase deploy --only firestore:indexes`
 * or create them from the link Firestore prints. Until the index is built, the
 * query throws FAILED_PRECONDITION and we FALL BACK to scanning the most recent
 * window in memory, so the screen keeps working; `truncated: true` in the
 * response tells the UI the list may be incomplete.
 */
export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const params = new URL(req.url).searchParams;
  const rawLimit = Number(params.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.round(rawLimit), MAX_LIMIT) : DEFAULT_LIMIT;

  const flaggedParam = params.get("flagged");
  const onlyFlagged = flaggedParam === "1" || flaggedParam === "true";
  const action = (params.get("action") ?? "").trim();

  const col = adminDb().collection("auditLog");
  const toRow = (d: FirebaseFirestore.QueryDocumentSnapshot): AuditRow => {
    const x = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      action: String(x.action ?? ""),
      actorUid: String(x.actorUid ?? ""),
      actorEmail: String(x.actorEmail ?? ""),
      summary: String(x.summary ?? ""),
      meta: (x.meta as Record<string, unknown>) ?? {},
      flagged: x.flagged === true,
      createdAt: Number(x.createdAt) || 0,
    };
  };

  let entries: AuditRow[];
  let truncated: boolean;
  try {
    // Filter in the query itself — complete results, however old the entries.
    let q: FirebaseFirestore.Query = col;
    if (onlyFlagged) q = q.where("flagged", "==", true);
    if (action) q = q.where("action", "==", action);
    const snap = await q.orderBy("createdAt", "desc").limit(limit).get();
    entries = snap.docs.map(toRow);
    // Exactly `limit` rows back ⇒ there are probably older ones not shown.
    truncated = snap.size === limit;
  } catch (e) {
    // Composite index not deployed yet — degrade to the in-memory scan so the
    // screen never breaks, and say so via `truncated`.
    console.error("[audit] filtered query failed (missing index?), falling back to scan", e);
    const scan = onlyFlagged || action ? Math.min(MAX_SCAN, Math.max(limit * 5, MAX_LIMIT)) : limit;
    const snap = await col.orderBy("createdAt", "desc").limit(scan).get();
    entries = snap.docs
      .map(toRow)
      .filter((e2) => (!onlyFlagged || e2.flagged) && (!action || e2.action === action))
      .slice(0, limit);
    truncated = true;
  }

  return NextResponse.json({ entries, truncated });
}
