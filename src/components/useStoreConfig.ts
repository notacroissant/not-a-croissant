"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { ZELLE } from "@/lib/zelle";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";

export interface StoreConfig {
  preordersOpen: boolean;
  /** Message shown to customers when the store is closed (vacations, etc.). */
  closedMessage: string;
  zelleRecipient: string;
  zelleName: string;
  pickupPoints: string[];
  deliveryFeeCents: number;
  /** Optional card-surcharge percent (0 = disabled). Applied to online card payments. */
  cardFeePct: number;
}

/** Default message when the obrador closes the store without writing one. */
export const DEFAULT_CLOSED_MESSAGE =
  "Estamos cerrados por el momento. Volvemos pronto — gracias por tu paciencia. 🥐";

/** Live store config from Firestore `config/store`, with env values as fallback. */
export function useStoreConfig(): StoreConfig {
  const [cfg, setCfg] = useState<StoreConfig>({
    preordersOpen: true,
    closedMessage: DEFAULT_CLOSED_MESSAGE,
    zelleRecipient: ZELLE.recipient,
    zelleName: ZELLE.name,
    pickupPoints: [],
    deliveryFeeCents: DEFAULT_DELIVERY_FEE_CENTS,
    cardFeePct: 0,
  });

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "store"),
      (snap) => {
        const d = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
        setCfg({
          preordersOpen: d.preordersOpen !== false,
          closedMessage:
            typeof d.closedMessage === "string" && d.closedMessage.trim()
              ? d.closedMessage.trim()
              : DEFAULT_CLOSED_MESSAGE,
          zelleRecipient: typeof d.zelleRecipient === "string" && d.zelleRecipient ? d.zelleRecipient : ZELLE.recipient,
          zelleName: typeof d.zelleName === "string" && d.zelleName ? d.zelleName : ZELLE.name,
          pickupPoints: Array.isArray(d.pickupPoints) ? (d.pickupPoints as unknown[]).filter((x): x is string => typeof x === "string") : [],
          deliveryFeeCents: typeof d.deliveryFeeCents === "number" && d.deliveryFeeCents >= 0 ? Math.floor(d.deliveryFeeCents) : DEFAULT_DELIVERY_FEE_CENTS,
          cardFeePct: typeof d.cardFeePct === "number" && d.cardFeePct > 0 ? Math.min(10, d.cardFeePct) : 0,
        });
      },
      () => {}
    );
    return unsub;
  }, []);

  return cfg;
}
