/** Shared contracts. No credentials, database clients or email addresses in URLs. */
export type CampaignAudience = "all" | "es" | "en";
export type CampaignStatus = "draft" | "scheduled" | "preparing" | "sending" | "paused" | "completed" | "cancelled" | "attention";
export type CampaignLocale = "es" | "en";
export interface CampaignContent { subject: string; message: string; ctaLabel: string; ctaUrl: string }
export interface CampaignStats {
  total: number; queued: number; sent: number; delivered: number; failed: number;
  unknown: number; suppressed: number; opened: number; clicked: number; unsubscribed: number;
}
export interface EmailCampaign {
  id: string; name: string; audience: CampaignAudience; content: Record<CampaignLocale, CampaignContent>;
  status: CampaignStatus; version: number; createdAt: number; updatedAt: number;
  scheduledAt: number | null; startedAt: number | null; completedAt: number | null;
  buildComplete: boolean; stats: CampaignStats; error: string | null;
}
export interface CampaignRecipient {
  id: string; email: string; locale: CampaignLocale;
  status: "pending" | "queued" | "sending" | "sent" | "delivered" | "failed" | "unknown" | "disabled" | "suppressed";
  attempts: number; error: string | null; providerId: string | null;
  sentAt: number | null; deliveredAt: number | null; openedAt: number | null;
  clickedAt: number | null; bouncedAt: number | null; unsubscribedAt: number | null;
  retryPending?: boolean;
}
export interface EmailHealth {
  providerConfigured: boolean; webhookConfigured: boolean; cronConfigured: boolean;
  lastRunAt: number | null; lastError: string | null; providerReadAccess: boolean | null;
  scheduleIntervalMinutes: number;
}
export interface CampaignOverview { totalCampaigns: number; activeCampaigns: number; stats: CampaignStats; countsComplete: boolean }
export interface CampaignListResponse { campaigns: EmailCampaign[]; nextCursor: string | null; overview: CampaignOverview; health: EmailHealth }
export interface CampaignDetailResponse { campaign: EmailCampaign; recipients: CampaignRecipient[]; nextCursor: string | null; stats: CampaignStats; statsComplete: boolean }
export const emptyCampaignStats = (): CampaignStats => ({ total: 0, queued: 0, sent: 0, delivered: 0, failed: 0, unknown: 0, suppressed: 0, opened: 0, clicked: 0, unsubscribed: 0 });
export const emptyCampaignContent = (): Record<CampaignLocale, CampaignContent> => ({
  es: { subject: "", message: "", ctaLabel: "Ver la tienda", ctaUrl: "https://www.notacroissant.com/app" },
  en: { subject: "", message: "", ctaLabel: "Shop now", ctaUrl: "https://www.notacroissant.com/app" },
});
export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: "Borrador", scheduled: "Programada", preparing: "Preparando destinatarios", sending: "Enviando",
  paused: "En pausa", completed: "Procesada", cancelled: "Cancelada", attention: "Necesita revisión",
};
export function campaignIsActive(status: CampaignStatus): boolean { return ["scheduled", "preparing", "sending"].includes(status); }
export function campaignScheduledTime(value: unknown): number {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value !== "string") throw new Error("Revisa la fecha de envío.");
  const match = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/);
  if (!match) throw new Error("La fecha debe incluir su zona horaria.");
  const day = Date.parse(`${match[1]}T00:00:00Z`), at = Date.parse(value);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1] || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] || 0) > 59 || !Number.isFinite(at)) throw new Error("La fecha u hora de envío no existe.");
  return at;
}
export function validCampaignId(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
export function normalizeCampaignContent(input: unknown): Record<CampaignLocale, CampaignContent> {
  if (!input || typeof input !== "object") throw new Error("Completa el contenido de la campaña.");
  const out = emptyCampaignContent();
  for (const locale of ["es", "en"] as const) {
    const raw = (input as Record<string, unknown>)[locale];
    if (!raw || typeof raw !== "object") continue;
    const data = raw as Record<string, unknown>;
    for (const [key, max] of [["subject", 140], ["message", 12000], ["ctaLabel", 60], ["ctaUrl", 1000]] as const) {
      if (typeof data[key] !== "string" || data[key].length > max) throw new Error("Revisa la longitud y el contenido del correo.");
      out[locale][key] = data[key].trim();
    }
    if (/[\r\n]/.test(out[locale].subject)) throw new Error("El asunto debe estar en una sola línea.");
    const href = out[locale].ctaUrl;
    if (href) {
      let url: URL; try { url = new URL(href, "https://www.notacroissant.com"); } catch { throw new Error("Revisa el enlace del botón."); }
      if (url.protocol !== "https:" || url.username || url.password || !["notacroissant.com", "www.notacroissant.com", "instagram.com", "www.instagram.com"].includes(url.hostname) || url.pathname.startsWith("/api/") || url.hash) throw new Error("El botón debe enlazar a la web de NOT o a Instagram, sin enlaces privados.");
      for (const key of ["token", "t", "e", "key", "secret", "code"]) if (url.searchParams.has(key)) throw new Error("Utiliza un enlace público para el botón.");
      out[locale].ctaUrl = url.toString();
    }
  }
  return out;
}
export function validateCampaignForSend(campaign: Pick<EmailCampaign, "audience" | "content" | "name">): void {
  if (!campaign.name.trim()) throw new Error("Pon un nombre a la campaña.");
  for (const locale of campaign.audience === "all" ? ["es", "en"] as const : [campaign.audience]) {
    const c = campaign.content[locale];
    if (!c.subject.trim() || !c.message.trim()) throw new Error(`Completa el asunto y el mensaje en ${locale === "es" ? "español" : "inglés"}.`);
    if (!!c.ctaLabel !== !!c.ctaUrl) throw new Error("Completa el texto y el enlace del botón, o deja ambos vacíos.");
  }
}
