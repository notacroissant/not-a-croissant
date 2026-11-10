/**
 * Zelle payment config — the recipient details shown to the customer at checkout.
 * These are public (NEXT_PUBLIC_*) because they're displayed in the UI; fill them
 * in `.env.local` and in Vercel. Safe defaults keep the UI coherent before setup.
 */
export const ZELLE = {
  /** Email OR phone registered with Zelle where the customer sends the money. */
  recipient: process.env.NEXT_PUBLIC_ZELLE_RECIPIENT || "hi.notacroissant@gmail.com",
  /** Account holder name the customer will see as the Zelle recipient. */
  name: process.env.NEXT_PUBLIC_ZELLE_NAME || "Wilfred Del Pozo",
} as const;
