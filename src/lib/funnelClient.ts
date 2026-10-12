"use client";
import { funnelSource, validFunnelId, type FunnelDevice, type FunnelSource } from "./funnel";

const KEY = "nac_funnel_v1", OPT_OUT = "nac_funnel_opt_out", INTERNAL = "nac_funnel_internal";
const IDLE = 30 * 60_000, MAX_AGE = 24 * 60 * 60_000;
type Session = { id: string; createdAt: number; activeAt: number; source: FunnelSource; device: FunnelDevice; delivered: number };
let active: Session | null = null;
const pending = new Set<string>();
export function funnelOptedOut() {
  if (typeof window === "undefined") return true;
  try { return localStorage.getItem(OPT_OUT) === "1" || navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true; }
  catch { return true; }
}
export function setFunnelOptOut(value: boolean) {
  try { localStorage.setItem(OPT_OUT, value ? "1" : "0"); sessionStorage.removeItem(KEY); } catch { /* privacy/storage settings take priority */ }
  active = null; window.dispatchEvent(new Event("nac:funnel-preference"));
}
export function pauseFunnel(internal = false) {
  active = null;
  if (internal) try { sessionStorage.setItem(INTERNAL, "1"); sessionStorage.removeItem(KEY); } catch { /* unavailable storage */ }
}
function session(): Session | null {
  if (funnelOptedOut()) return null;
  try {
    if (sessionStorage.getItem(INTERNAL)) return null;
    const now = Date.now(), raw = sessionStorage.getItem(KEY);
    let saved: Session | null = raw ? JSON.parse(raw) : null;
    if (!saved || !validFunnelId(saved.id) || now - saved.activeAt >= IDLE || now - saved.createdAt >= MAX_AGE || now < saved.createdAt) {
      saved = { id: crypto.randomUUID(), createdAt: now, activeAt: now, source: funnelSource(location.href, document.referrer), device: matchMedia("(pointer: coarse)").matches ? "mobile" : "desktop", delivered: -1 };
    }
    saved.activeAt = now;
    sessionStorage.setItem(KEY, JSON.stringify(saved)); return saved;
  } catch { return null; }
}
/** Auth is resolved by the tracker before this runs; checkout never awaits analytics. */
export async function trackFunnel(stage: "visit" | "cart" | "checkout", token: string | null) {
  const current = session(); active = current;
  if (!current) return;
  const index = ["visit", "cart", "checkout"].indexOf(stage), key = `${current.id}:${index}`;
  if (current.delivered >= index || pending.has(key)) return;
  pending.add(key);
  try {
    const response = await fetch("/api/analytics/funnel", {
      method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ id: current.id, stage, source: current.source, device: current.device }), keepalive: true,
    });
    if (response.ok && !funnelOptedOut()) {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || "null") as Session | null;
      if (saved?.id === current.id) sessionStorage.setItem(KEY, JSON.stringify({ ...saved, delivered: Math.max(saved.delivered, index) }));
    }
  } catch { /* Best effort: a blocked tracker must not prevent a purchase. */ }
  finally { pending.delete(key); }
}
export function funnelHeaders(): Record<string, string> {
  if (funnelOptedOut()) return {};
  try {
    if (sessionStorage.getItem(INTERNAL)) return {};
    // Guest sign-in pauses the tracker while its new profile loads. Preserve
    // the existing visit through that transition; never create one here.
    // The order API independently verifies the customer's role before attaching it.
    const saved = active || JSON.parse(sessionStorage.getItem(KEY) || "null") as Session | null;
    if (!saved || !validFunnelId(saved.id) || !Number.isFinite(saved.activeAt) || !Number.isFinite(saved.createdAt)) return {};
    if (Date.now() - saved.activeAt >= IDLE || Date.now() - saved.createdAt >= MAX_AGE || Date.now() < saved.createdAt) return {};
    return { "X-NAC-Visit": saved.id };
  } catch { return {}; }
}
