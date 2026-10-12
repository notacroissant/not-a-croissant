/** Shared, fixed vocabulary: never send a full URL, referrer, or campaign text. */
export const FUNNEL_STAGES = ["visit", "cart", "checkout", "order", "paid"] as const;
export type FunnelStage = typeof FUNNEL_STAGES[number];
export const FUNNEL_SOURCES = ["direct", "instagram", "google", "facebook", "tiktok", "email", "qr", "partner", "other"] as const;
export type FunnelSource = typeof FUNNEL_SOURCES[number];
export type FunnelDevice = "mobile" | "desktop";
export type FunnelCounts = Record<FunnelStage, number>;
export const emptyFunnel = (): FunnelCounts => ({ visit: 0, cart: 0, checkout: 0, order: 0, paid: 0 });
export const validFunnelId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export function funnelSource(url: string, referrer: string): FunnelSource {
  try {
    const page = new URL(url), source = page.searchParams.get("utm_source")?.toLowerCase();
    if (source) {
      if (FUNNEL_SOURCES.includes(source as FunnelSource)) return source as FunnelSource;
      return ({ ig: "instagram", fb: "facebook", newsletter: "email", socio: "partner" } as Record<string, FunnelSource>)[source] || "other";
    }
    if (!referrer) return "direct";
    const host = new URL(referrer).hostname;
    if (host === page.hostname || host.replace(/^www\./, "") === page.hostname.replace(/^www\./, "")) return "direct";
    for (const source of ["instagram", "google", "facebook", "tiktok"] as const) {
      if (host === `${source}.com` || host.endsWith(`.${source}.com`)) return source;
    }
  } catch { /* malformed referrers never become stored text */ }
  return "other";
}
export interface FunnelReport {
  days: number; from: string; to: string; trackingSince: string | null;
  totals: FunnelCounts;
  sources: { source: FunnelSource; counts: FunnelCounts }[];
  devices: { device: FunnelDevice; counts: FunnelCounts }[];
}
