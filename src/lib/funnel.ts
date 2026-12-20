/** Shared, fixed vocabulary: never send a full URL, referrer, or campaign text. */
export const FUNNEL_STAGES = ["visit", "cart", "checkout", "order", "paid"] as const;
export type FunnelStage = typeof FUNNEL_STAGES[number];
export const AI_SOURCES = ["chatgpt", "perplexity", "gemini", "claude", "copilot"] as const;
export const FUNNEL_SOURCES = ["direct", "instagram", "google", "facebook", "tiktok", "email", "qr", "partner", ...AI_SOURCES, "other"] as const;
// Match only dedicated assistant sites. Generic Google and Bing search links
// cannot tell us whether a visitor clicked an AI answer.
const assistantHosts = new Map<string, typeof AI_SOURCES[number]>([
  ["chatgpt.com", "chatgpt"], ["chat.openai.com", "chatgpt"], ["perplexity.ai", "perplexity"],
  ["gemini.google.com", "gemini"], ["claude.ai", "claude"], ["copilot.microsoft.com", "copilot"],
]);
export type FunnelSource = typeof FUNNEL_SOURCES[number];
export type FunnelDevice = "mobile" | "desktop";
export type FunnelWindow = 1 | 7 | 30 | 90;
export type FunnelCounts = Record<FunnelStage, number>;
export const emptyFunnel = (): FunnelCounts => ({ visit: 0, cart: 0, checkout: 0, order: 0, paid: 0 });
export const validFunnelId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export function funnelSource(url: string, referrer: string): FunnelSource {
  try {
    const page = new URL(url), source = page.searchParams.get("utm_source")?.toLowerCase();
    if (source) {
      if (FUNNEL_SOURCES.includes(source as FunnelSource)) return source as FunnelSource;
      const assistant = assistantHosts.get(source.replace(/^www\./, ""));
      if (assistant) return assistant;
      const aliases: Record<string, FunnelSource> = { ig: "instagram", fb: "facebook", newsletter: "email", socio: "partner" };
      return Object.hasOwn(aliases, source) ? aliases[source] : "other";
    }
    if (!referrer) return "direct";
    const ref = new URL(referrer);
    if (!["https:", "http:"].includes(ref.protocol)) return "other";
    const host = ref.hostname;
    const assistant = assistantHosts.get(host.replace(/^www\./, ""));
    if (assistant) return assistant;
    if (host === page.hostname || host.replace(/^www\./, "") === page.hostname.replace(/^www\./, "")) return "direct";
    for (const source of ["instagram", "google", "facebook", "tiktok"] as const) {
      if (host === `${source}.com` || host.endsWith(`.${source}.com`)) return source;
    }
  } catch { /* malformed referrers never become stored text */ }
  return "other";
}
export const FUNNEL_SOURCE_LABELS: Record<FunnelSource, string> = {
  direct: "Directo / sin referencia", instagram: "Instagram", google: "Google", facebook: "Facebook", tiktok: "TikTok",
  email: "Email", qr: "QR", partner: "Socios", other: "Otros",
  chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", claude: "Claude", copilot: "Copilot",
};
export const CAMPAIGN_SOURCES = ["instagram", "google", "facebook", "tiktok", "email", "qr", "partner", "other"] as const;
export type CampaignSource = typeof CAMPAIGN_SOURCES[number];
export type FunnelCampaign = { id: string; name: string; source: CampaignSource; landing: "/" | "/app"; createdAt: number };
export const MAX_CAMPAIGNS = 100;
export function campaignIdFromUrl(url: string): string | undefined {
  try { const id = new URL(url).searchParams.get("utm_campaign"); return validFunnelId(id) ? id!.toLowerCase() : undefined; }
  catch { return undefined; }
}
export function campaignLink(campaign: Pick<FunnelCampaign, "id" | "source" | "landing">) {
  const url = new URL(campaign.landing, "https://www.notacroissant.com");
  url.searchParams.set("utm_source", campaign.source);
  url.searchParams.set("utm_campaign", campaign.id);
  return url.toString();
}
export function campaignInput(value: unknown): Pick<FunnelCampaign, "name" | "source" | "landing"> | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.name !== "string" || !CAMPAIGN_SOURCES.includes(v.source as CampaignSource) || typeof v.landing !== "string" || !["/", "/app"].includes(v.landing)) return null;
  const name = v.name.trim();
  // eslint-disable-next-line no-control-regex -- Reject control characters in untrusted input.
  if (name.length < 2 || name.length > 64 || /[\x00-\x1f\x7f<>@]|https?:\/\//i.test(name)) return null;
  return { name, source: v.source as CampaignSource, landing: v.landing as "/" | "/app" };
}
export interface FunnelPeriod {
  from: string; to: string;
  totals: FunnelCounts;
  sources: { source: FunnelSource; counts: FunnelCounts }[];
  devices: { device: FunnelDevice; counts: FunnelCounts }[];
  timeline: { date: string; measured: boolean; counts: FunnelCounts }[];
}
export interface FunnelReport extends FunnelPeriod {
  days: FunnelWindow; trackingSince: string | null; generatedAt: number;
  previous: FunnelPeriod; comparisonReady: boolean;
  campaigns: (FunnelCampaign & { counts: FunnelCounts; previousCounts: FunnelCounts })[];
}

export const SHOPPING_STEPS = ["visit", "cart", "details", "payment"] as const;
export type ShoppingStep = typeof SHOPPING_STEPS[number];
export const SHOPPING_LABELS: Record<ShoppingStep, string> = {
  visit: "Viendo la tienda", cart: "Eligiendo productos", details: "Datos y entrega", payment: "Pantalla de pago",
};
export const ACTIVITY_WINDOW = 5 * 60_000;
export interface ShoppingActivityReport {
  generatedAt: number;
  limited: boolean;
  sessions: { id: string; step: ShoppingStep; seenAt: number; source: FunnelSource; device: FunnelDevice }[];
}
