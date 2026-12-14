"use client";

import { useSyncExternalStore } from "react";
import { publicStoreConfig, type PublicStoreConfig } from "@/lib/storeConfig";
export { DEFAULT_CLOSED_MESSAGE } from "@/lib/storeConfig";

export interface StoreConfig extends PublicStoreConfig {
  loading: boolean;
  error: boolean;
}

const initial: StoreConfig = {
  ...publicStoreConfig(), preordersOpen: false, loading: true, error: false,
};
let current = initial;
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
function publish(next: StoreConfig) {
  // Metadata/reconnect snapshots with identical values should not rerender forms.
  if (JSON.stringify(current) === JSON.stringify(next)) return;
  current = next;
  listeners.forEach(notify => notify());
}

function start() {
  let alive = true;
  let fetching = false;
  const controller = new AbortController();
  async function refresh() {
    if (!alive || fetching) return;
    fetching = true;
    try {
      const res = await fetch("/api/store", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Store unavailable");
      const data = await res.json();
      if (alive) publish({ ...publicStoreConfig(data), loading: false, error: false });
    } catch {
      if (alive) publish({ ...current, preordersOpen: false, loading: false, error: true });
    } finally { fetching = false; }
  }
  void refresh();
  const interval = window.setInterval(() => {
    if (document.visibilityState === "visible") void refresh();
  }, 30_000);
  const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
  const onOnline = () => { void refresh(); };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  return () => {
    alive = false;
    controller.abort();
    window.clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
  };
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) stop = start();
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      stop?.();
      stop = undefined;
      // A later visit must verify availability again, never reuse an old open state.
      current = initial;
    }
  };
}
const snapshot = () => current;
const serverSnapshot = () => initial;

/** One live public configuration per mounted tree, with fail-closed recovery. */
export function useStoreConfig(): StoreConfig {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
