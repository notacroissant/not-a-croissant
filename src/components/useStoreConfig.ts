"use client";

import { useSyncExternalStore } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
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
  let received = false;
  let fetching = false;
  const controller = new AbortController();
  async function fallback() {
    if (fetching || received || !alive) return;
    fetching = true;
    try {
      const res = await fetch("/api/store", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Store unavailable");
      const data = await res.json();
      if (alive && !received) publish({ ...publicStoreConfig(data), loading: false, error: false });
    } catch {
      if (alive && !received) publish({ ...current, preordersOpen: false, loading: false, error: true });
    } finally { fetching = false; }
  }
  // Race the public endpoint with Firebase: restricted networks need not wait 4s.
  void fallback();
  const unsub = onSnapshot(doc(db, "config", "store"), snap => {
    if (!alive) return;
    received = true;
    publish({ ...publicStoreConfig(snap.data()), loading: false, error: false });
  }, () => {
    if (!alive) return;
    received = false;
    void fallback();
  });
  const online = () => { void fallback(); };
  window.addEventListener("online", online);
  return () => {
    alive = false;
    controller.abort();
    unsub();
    window.removeEventListener("online", online);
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
