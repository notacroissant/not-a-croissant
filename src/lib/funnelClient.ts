"use client";
import { campaignIdFromUrl, funnelSource, validFunnelId, type FunnelDevice, type FunnelSource } from "./funnel";

import { analyticsConsent, choosePrivacy } from "./privacyClient";

const KEY = "nac_funnel_v1", INTERNAL = "nac_funnel_internal";
const IDLE = 30 * 60_000, MAX_AGE = 24 * 60 * 60_000;
type Session = { id: string; consentId: string; createdAt: number; activeAt: number; source: FunnelSource; device: FunnelDevice; delivered: number; campaignId?: string };
let active: Session | null = null;
const pending = new Set<string>();
export function funnelOptedOut() { return !analyticsConsent(); }
export function setFunnelOptOut(value: boolean) { choosePrivacy(!value); clearFunnelSession(); }
export function clearFunnelSession() {
  active = null;
  try { sessionStorage.removeItem(KEY); } catch { /* disabled storage */ }
}
export function pauseFunnel(internal = false) {
  active = null;
  if (internal) try { sessionStorage.setItem(INTERNAL, "1"); sessionStorage.removeItem(KEY); } catch { /* unavailable storage */ }
}
function session(): Session | null {
  const consent = analyticsConsent();
  if (!consent) { clearFunnelSession(); return null; }
  try {
    if (sessionStorage.getItem(INTERNAL)) return null;
    const now = Date.now(), raw = sessionStorage.getItem(KEY);
    let saved: Session | null = raw ? JSON.parse(raw) : null;
    if (!saved || saved.consentId !== consent.id || !validFunnelId(saved.id) || now - saved.activeAt >= IDLE || now - saved.createdAt >= MAX_AGE || now < saved.createdAt) {
      saved = { id: crypto.randomUUID(), consentId: consent.id, createdAt: now, activeAt: now, source: funnelSource(location.href, document.referrer), device: matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop", delivered: -1 };
      const campaignId = campaignIdFromUrl(location.href);
      if (campaignId) saved.campaignId = campaignId;
    }
    saved.activeAt = now;
    sessionStorage.setItem(KEY, JSON.stringify(saved)); return saved;
  } catch { return null; }
}
/** Auth is resolved by the tracker before this runs; checkout never awaits analytics. */
export async function trackFunnel(stage: "visit" | "cart" | "checkout", token: string | null) {
  const current = session(), consent = analyticsConsent(); active = current;
  if (!current || !consent) return;
  const index = ["visit", "cart", "checkout"].indexOf(stage), key = `${current.id}:${index}`;
  if (current.delivered >= index || pending.has(key)) return;
  pending.add(key);
  try {
    const response = await fetch("/api/analytics/funnel", {
      method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ id: current.id, stage, source: current.source, device: current.device, consent,
        ...(validFunnelId(current.campaignId) ? { campaignId: current.campaignId } : {}) }), keepalive: true,
    });
    if (response.ok && !funnelOptedOut()) {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || "null") as Session | null;
      if (saved?.id === current.id) sessionStorage.setItem(KEY, JSON.stringify({ ...saved, delivered: Math.max(saved.delivered, index) }));
    }
  } catch { /* Best effort: a blocked tracker must not prevent a purchase. */ }
  finally { pending.delete(key); }
}
// Short-lived, consented, anonymous indication that the checkout is being used.
let lastCheckoutPulse: { id: string; at: number } | null = null;
export async function pulseCheckoutPresence(token: string | null) {
  const current = session(), consent = analyticsConsent();
  if (!current || !consent) return;
  const now = Date.now();
  if (lastCheckoutPulse?.id === current.id && now - lastCheckoutPulse.at < 30_000) return;
  lastCheckoutPulse = { id: current.id, at: now };
  try {
    await fetch("/api/analytics/funnel", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: "checkout_presence", id: current.id, consent }),
      keepalive: true,
    });
  } catch { /* A failed activity signal must never prevent checkout. */ }
}
export function funnelHeaders(): Record<string, string> {
  const consent = analyticsConsent();
  if (!consent) { clearFunnelSession(); return {}; }
  try {
    if (sessionStorage.getItem(INTERNAL)) return {};
    // Guest sign-in pauses the tracker while its new profile loads. Preserve
    // the existing visit through that transition; never create one here.
    // The order API independently verifies the customer's role before attaching it.
    const saved = active || JSON.parse(sessionStorage.getItem(KEY) || "null") as Session | null;
    if (!saved || saved.consentId !== consent.id || !validFunnelId(saved.id) || !Number.isFinite(saved.activeAt) || !Number.isFinite(saved.createdAt)) return {};
    if (Date.now() - saved.activeAt >= IDLE || Date.now() - saved.createdAt >= MAX_AGE || Date.now() < saved.createdAt) return {};
    return { "X-NAC-Visit": saved.id };
  } catch { return {}; }
}
