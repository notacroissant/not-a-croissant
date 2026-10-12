import { validFunnelId } from "./funnel";

export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE = 180 * 86_400_000;
export type AnalyticsConsent = { id: string; version: number; chosenAt: number };
export function validAnalyticsConsent(value: unknown, now = Date.now()): value is AnalyticsConsent {
  if (!value || typeof value !== "object") return false;
  const c = value as AnalyticsConsent;
  return validFunnelId(c.id) && c.version === CONSENT_VERSION && Number.isFinite(c.chosenAt)
    && c.chosenAt <= now + 60_000 && now - c.chosenAt < CONSENT_MAX_AGE;
}
