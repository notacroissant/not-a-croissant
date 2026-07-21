"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { ZELLE } from "@/lib/zelle";

export interface StoreConfig {
  preordersOpen: boolean;
  zelleRecipient: string;
  zelleName: string;
  pickupPoints: string[];
}

/** Live store config from Firestore `config/store`, with env values as fallback. */
export function useStoreConfig(): StoreConfig {
  const [cfg, setCfg] = useState<StoreConfig>({
    preordersOpen: true,
    zelleRecipient: ZELLE.recipient,
    zelleName: ZELLE.name,
    pickupPoints: [],
  });

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "store"),
      (snap) => {
        const d = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
        setCfg({
          preordersOpen: d.preordersOpen !== false,
          zelleRecipient: typeof d.zelleRecipient === "string" && d.zelleRecipient ? d.zelleRecipient : ZELLE.recipient,
          zelleName: typeof d.zelleName === "string" && d.zelleName ? d.zelleName : ZELLE.name,
          pickupPoints: Array.isArray(d.pickupPoints) ? (d.pickupPoints as unknown[]).filter((x): x is string => typeof x === "string") : [],
        });
      },
      () => {}
    );
    return unsub;
  }, []);

  return cfg;
}
