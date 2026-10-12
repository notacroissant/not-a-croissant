"use client";
import { useEffect, useSyncExternalStore } from "react";
import { promotionCode, readPromotionSelection, PROMOTION_STORAGE_KEY, PROMOTION_TTL_MS, type PromotionSelection } from "./promotionLink";

export interface PromotionLinkState { code: string | null; expiresAt: number; ready: boolean; invalid: boolean }
const EMPTY: PromotionLinkState = { code: null, expiresAt: 0, ready: false, invalid: false };
let state: PromotionLinkState = EMPTY;
const listeners = new Set<() => void>();
const COOKIE = "nac_linked_promotion";
function publish(selection: PromotionSelection | null, invalid = false) {
  state = { code: selection?.code ?? null, expiresAt: selection?.expiresAt ?? 0, ready: true, invalid };
  for (const listener of listeners) listener();
}
function persist(selection: PromotionSelection | null) {
  const raw = selection ? JSON.stringify(selection) : "";
  try { if (raw) sessionStorage.setItem(PROMOTION_STORAGE_KEY, raw); else sessionStorage.removeItem(PROMOTION_STORAGE_KEY); } catch { /* the in-memory selection still works */ }
  // Functional, first-party fallback also survives an OAuth round trip.
  try { document.cookie = `${COOKIE}=${encodeURIComponent(raw)}; path=/; max-age=${selection ? Math.max(0, Math.ceil((selection.expiresAt - Date.now()) / 1000)) : 0}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`; } catch { /* storage may be blocked */ }
}
export function hydratePromotionLink() {
  if (typeof window === "undefined" || state.ready) return;
  let selection: PromotionSelection | null = null;
  try { selection = readPromotionSelection(sessionStorage.getItem(PROMOTION_STORAGE_KEY)); } catch { /* unavailable */ }
  if (!selection) {
    try { selection = readPromotionSelection(decodeURIComponent(document.cookie.match(/(?:^|;\s*)nac_linked_promotion=([^;]*)/)?.[1] || "")); } catch { /* unavailable */ }
  }
  persist(selection); publish(selection);
}
export function getPromotionLink(): PromotionLinkState { return state; }
export function selectPromotionLink(raw: unknown) {
  const code = promotionCode(raw);
  const selection = code ? { code, expiresAt: Date.now() + PROMOTION_TTL_MS } : null;
  persist(selection); publish(selection, !code);
}
export function clearPromotionLink(expectedCode?: string | null) {
  // An old order response must not erase a newer, explicitly selected promotion.
  if (expectedCode && state.code !== expectedCode) return;
  persist(null); publish(null);
}
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function usePromotionLink() {
  const value = useSyncExternalStore(subscribe, getPromotionLink, () => EMPTY);
  useEffect(() => { hydratePromotionLink(); }, []);
  useEffect(() => {
    if (!value.code) return;
    const id = setTimeout(() => clearPromotionLink(value.code), Math.max(0, value.expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [value.code, value.expiresAt]);
  return value;
}

/** Capture only an explicit link; ordinary navigation never replaces the selection. */
export function capturePromotionLocation() {
  hydratePromotionLink();
  const url = new URL(window.location.href);
  if (!["/app", "/app/checkout", "/app/order"].includes(url.pathname.replace(/\/+$/, ""))) return;
  const params = url.searchParams;
  const incoming = [...params.getAll("promo"), ...params.getAll("coupon")];
  if (!incoming.length && !params.has("promo_error")) return;
  selectPromotionLink(incoming.length === 1 && !params.has("promo_error") ? incoming[0] : null);
  params.delete("promo"); params.delete("coupon"); params.delete("promo_error");
  // Keep campaign attribution, language, history state and anchors. Removing the
  // consumed parameter prevents a removed code from reappearing on refresh.
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}
