"use client";
import { useSyncExternalStore } from "react";
import { CONSENT_MAX_AGE, CONSENT_VERSION, validAnalyticsConsent, type AnalyticsConsent } from "./analyticsConsent";
import { validFunnelId } from "./funnel";
import { GOOGLE_ANALYTICS_ENABLED } from "./googleAnalytics";

export const PRIVACY_KEY = "nac_privacy_v1";
export const PRIVACY_EVENT = "nac:privacy";
const REVOKE_KEY = "nac_privacy_revocations_v1";
type Preference = AnalyticsConsent & { analytics: boolean; google?: boolean };
let storageUnavailable = false;
export function privacySignal() {
  return typeof navigator !== "undefined" && (navigator.doNotTrack === "1"
    || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true);
}
function storedPreference(): Preference | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PRIVACY_KEY) || "null");
    return raw && validFunnelId(raw.id) && raw.version === CONSENT_VERSION
      && Number.isFinite(raw.chosenAt) && typeof raw.analytics === "boolean" ? raw : null;
  } catch { return null; }
}
export function privacyPreference(): Preference | null {
  const pref = storedPreference();
  return pref && validAnalyticsConsent(pref) ? pref : null;
}
export function analyticsConsent(): AnalyticsConsent | null {
  const pref = privacyPreference();
  if (storageUnavailable || !pref?.analytics || privacySignal()) return null;
  return { id: pref.id, version: pref.version, chosenAt: pref.chosenAt };
}
// Older grants never imply permission to send data to the newly disclosed provider.
export function googleAnalyticsConsent(): boolean {
  return GOOGLE_ANALYTICS_ENABLED && !!analyticsConsent() && storedPreference()?.google === true;
}
// A persistent, minimal queue lets withdrawal reach the server after an offline choice.
const queued = new Set<string>();
let sending = false;
function readQueue() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(REVOKE_KEY) || "[]");
    if (Array.isArray(saved)) for (const id of saved) if (validFunnelId(id)) queued.add(id);
  } catch { /* The in-memory queue still works when storage is blocked. */ }
}
function persistQueue() {
  try {
    if (queued.size) localStorage.setItem(REVOKE_KEY, JSON.stringify([...queued]));
    else localStorage.removeItem(REVOKE_KEY);
  } catch { /* Essential shopping remains available. */ }
}
export async function flushPrivacyRevocations() {
  if (sending) return;
  readQueue(); if (!queued.size) return;
  sending = true;
  try {
    for (const consentId of queued) {
      try {
        const response = await fetch("/api/analytics/funnel", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "revoke", consentId }), keepalive: true,
        });
        if (!response.ok) break;
        queued.delete(consentId);
      } catch { break; }
    }
  } finally { persistQueue(); sending = false; }
}
function revoke(pref: Preference | null) {
  if (!pref?.analytics) return;
  readQueue(); queued.add(pref.id); persistQueue(); void flushPrivacyRevocations();
}
export function choosePrivacy(analytics: boolean, googleDisclosure = false): boolean {
  const previous = storedPreference();
  const allowed = analytics && !privacySignal();
  const next: Preference = {
    id: allowed && analyticsConsent() ? previous!.id : crypto.randomUUID(),
    version: CONSENT_VERSION, chosenAt: allowed && analyticsConsent() ? previous!.chosenAt : Date.now(), analytics: allowed,
    ...(allowed && GOOGLE_ANALYTICS_ENABLED && (googleDisclosure || googleAnalyticsConsent()) ? { google: true } : {}),
  };
  // Opt-out takes effect locally before making any network request.
  try { localStorage.setItem(PRIVACY_KEY, JSON.stringify(next)); storageUnavailable = false; }
  catch {
    storageUnavailable = true;
    try { localStorage.removeItem(PRIVACY_KEY); } catch { /* blocked storage */ }
    revoke(previous); window.dispatchEvent(new Event(PRIVACY_EVENT)); return false;
  }
  if (!allowed || previous?.id !== next.id) revoke(previous);
  window.dispatchEvent(new Event(PRIVACY_EVENT));
  return true;
}
export function openPrivacyPreferences() { window.dispatchEvent(new Event("nac:open-privacy")); }
function snapshot() {
  const pref = privacyPreference();
  return JSON.stringify([pref?.analytics ?? null, analyticsConsent() !== null, privacySignal(), googleAnalyticsConsent()]);
}
const serverSnapshot = () => "";
const subscribers = new Set<() => void>();
let stopMonitoring: (() => void) | undefined;
function monitorPreferences() {
  let previous = storedPreference();
  let timer: ReturnType<typeof setTimeout>;
  function update() {
    let current = storedPreference();
    if (current && !validAnalyticsConsent(current)) {
      revoke(current);
      try { localStorage.removeItem(PRIVACY_KEY); } catch { /* already denied by expiry */ }
      current = null;
    }
    // Once a browser privacy signal withdraws a grant, resuming requires a new
    // explicit choice/UUID, never reuse the server's revoked consent identifier.
    if (current?.analytics && privacySignal()) {
      revoke(current);
      current = { ...current, analytics: false };
      try { localStorage.setItem(PRIVACY_KEY, JSON.stringify(current)); } catch { storageUnavailable = true; }
    }
    if (previous?.analytics && (previous.id !== current?.id || !analyticsConsent())) revoke(previous);
    previous = current;
    for (const callback of subscribers) callback();
    void flushPrivacyRevocations();
    clearTimeout(timer);
    const delay = current ? current.chosenAt + CONSENT_MAX_AGE - Date.now() : 0;
    if (delay > 0) timer = setTimeout(update, Math.min(delay + 1, 86_400_000));
  }
  function storage(event: StorageEvent) { if (!event.key || event.key === PRIVACY_KEY) update(); }
  window.addEventListener(PRIVACY_EVENT, update);
  window.addEventListener("storage", storage);
  window.addEventListener("focus", update);
  window.addEventListener("pageshow", update);
  window.addEventListener("online", flushPrivacyRevocations);
  update(); void flushPrivacyRevocations();
  return () => {
    clearTimeout(timer);
    window.removeEventListener(PRIVACY_EVENT, update);
    window.removeEventListener("storage", storage);
    window.removeEventListener("focus", update);
    window.removeEventListener("pageshow", update);
    window.removeEventListener("online", flushPrivacyRevocations);
  };
}
function subscribe(callback: () => void) {
  subscribers.add(callback);
  if (!stopMonitoring) stopMonitoring = monitorPreferences();
  return () => {
    subscribers.delete(callback);
    if (!subscribers.size) { stopMonitoring?.(); stopMonitoring = undefined; }
  };
}
export function usePrivacy() {
  const value = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [choice, allowed, signal, googleAllowed] = value ? JSON.parse(value) as [boolean | null, boolean, boolean, boolean] : [null, false, false, false];
  return { ready: !!value, choice, allowed, signal, googleAllowed };
}
