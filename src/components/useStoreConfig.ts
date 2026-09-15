"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { publicStoreConfig, type PublicStoreConfig } from "@/lib/storeConfig";
export { DEFAULT_CLOSED_MESSAGE } from "@/lib/storeConfig";

export interface StoreConfig extends PublicStoreConfig {
  loading: boolean;
  error: boolean;
}

/** Do not advertise open orders or a fee until the configuration is known. */
export function useStoreConfig(): StoreConfig {
  const [cfg, setCfg] = useState<StoreConfig>({
    ...publicStoreConfig(), preordersOpen: false, loading: true, error: false,
  });

  useEffect(() => {
    let alive = true;
    let received = false;
    let fetching = false;
    async function fallback() {
      if (fetching || received) return;
      fetching = true;
      try {
        const res = await fetch("/api/store", { signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error("Store unavailable");
        const data = await res.json();
        if (alive && !received) setCfg({ ...publicStoreConfig(data), loading: false, error: false });
      } catch {
        if (alive && !received) setCfg(c => ({ ...c, preordersOpen: false, loading: false, error: true }));
      } finally { fetching = false; }
    }
    const timer = setTimeout(() => void fallback(), 4000);
    const unsub = onSnapshot(doc(db, "config", "store"), snap => {
      if (!alive) return;
      received = true;
      clearTimeout(timer);
      setCfg({ ...publicStoreConfig(snap.data()), loading: false, error: false });
    }, () => {
      received = false;
      clearTimeout(timer);
      void fallback();
    });
    return () => { alive = false; clearTimeout(timer); unsub(); };
  }, []);

  return cfg;
}
