import { DEFAULT_DELIVERY_FEE_CENTS } from "./fees";
import { deliverySchedule, type DeliverySchedule } from './serviceSchedule';
import { coverageConfig, type DeliveryBorough } from "./deliveryArea";
import { ZELLE } from "./zelle";

export const DEFAULT_CLOSED_MESSAGE =
  "Estamos cerrados por el momento. Volvemos pronto — gracias por tu paciencia. 🥐";

/** Only customer-facing settings may leave the public store endpoint. */
export interface PublicStoreConfig extends DeliverySchedule {
  deliveryBoroughs: DeliveryBorough[];
  preordersOpen: boolean;
  closedMessage: string;
  zelleRecipient: string;
  zelleName: string;
  pickupPoints: string[];
  deliveryFeeCents: number;
  cardFeePct: number;
}

export function publicStoreConfig(raw: Record<string, unknown> = {}): PublicStoreConfig {
  return {
    ...deliverySchedule(raw),
    ...coverageConfig(raw),
    preordersOpen: raw.preordersOpen !== false,
    closedMessage: typeof raw.closedMessage === "string" && raw.closedMessage.trim()
      ? raw.closedMessage.trim() : DEFAULT_CLOSED_MESSAGE,
    zelleRecipient: typeof raw.zelleRecipient === "string" && raw.zelleRecipient ? raw.zelleRecipient : ZELLE.recipient,
    zelleName: typeof raw.zelleName === "string" && raw.zelleName ? raw.zelleName : ZELLE.name,
    pickupPoints: Array.isArray(raw.pickupPoints)
      ? raw.pickupPoints.filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean) : [],
    deliveryFeeCents: typeof raw.deliveryFeeCents === "number" && Number.isFinite(raw.deliveryFeeCents) && raw.deliveryFeeCents >= 0
      ? Math.floor(raw.deliveryFeeCents) : DEFAULT_DELIVERY_FEE_CENTS,
    cardFeePct: typeof raw.cardFeePct === "number" && Number.isFinite(raw.cardFeePct) && raw.cardFeePct > 0
      ? Math.min(10, raw.cardFeePct) : 0,
  };
}
