// ── Customer badges (CRM tags) ───────────────────────────────────────
// Used by the admin Clientes screen to label customers. A small preset set
// ships in code (builtin); the owner can add their own (stored in config/badges).

export interface Badge {
  id: string;
  label: string;
  color: string; // hex
  emoji?: string;
  builtin?: boolean;
}

/** Ready-made badges. `vip` is special-cased for sorting (VIP customers first). */
export const BUILTIN_BADGES: Badge[] = [
  { id: "vip", label: "VIP", color: "#e0a458", emoji: "⭐", builtin: true },
  { id: "frecuente", label: "Frecuente", color: "#4a7c59", emoji: "🔁", builtin: true },
  { id: "nuevo", label: "Nuevo", color: "#3b82f6", emoji: "🌱", builtin: true },
  { id: "debe", label: "Debe", color: "#c0392b", emoji: "⚠️", builtin: true },
  { id: "mayorista", label: "Mayorista", color: "#7c3aed", emoji: "📦", builtin: true },
];

/** Slugify a label into a stable id (used as the badge id for custom badges). */
export function slugifyBadge(label: string): string {
  return String(label ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Coerce a raw record into a Badge (with safe defaults). */
export function badgeFromData(d: Record<string, unknown>): Badge | null {
  const id = slugifyBadge(String(d.id ?? d.label ?? ""));
  const label = String(d.label ?? "").trim().slice(0, 24);
  if (!id || !label) return null;
  const color = /^#[0-9a-fA-F]{6}$/.test(String(d.color)) ? String(d.color) : "#8a6a52";
  const emoji = typeof d.emoji === "string" ? d.emoji.slice(0, 4) : undefined;
  return { id, label, color, emoji, builtin: false };
}

/** Merge builtin + custom badges, custom after builtin, de-duped by id. */
export function mergeBadges(custom: Badge[]): Badge[] {
  const seen = new Set(BUILTIN_BADGES.map((b) => b.id));
  return [...BUILTIN_BADGES, ...custom.filter((b) => b && !seen.has(b.id))];
}
