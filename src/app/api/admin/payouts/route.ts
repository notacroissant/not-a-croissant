import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/**
 * Stripe deposits — READ ONLY. The bank account itself isn't connected to this
 * app; what we can show is the money Stripe is holding and every transfer it
 * has sent to the bank, which is the closest thing to "check the account".
 * Nothing here writes: no payout is created, cancelled or rescheduled.
 */

const MAX_PAYOUTS = 12;

export interface PayoutRow {
  id: string;
  amountCents: number;
  /** Stripe status: paid · in_transit · pending · canceled · failed. */
  status: string;
  /** When the money lands (or landed) in the bank, epoch ms. */
  arrivalAt: number;
  createdAt: number;
  failureMessage: string | null;
}

export interface PayoutsResponse {
  /** false = Stripe isn't set up (or the key can't read payouts) — show a notice, not an error. */
  configured: boolean;
  reason: string | null;
  /** Already settled and waiting for the next payout. */
  availableCents: number;
  /** Charged but still clearing (usually a couple of days). */
  pendingCents: number;
  /** Plain-language payout schedule, e.g. "todos los días" / "los viernes". */
  schedule: string | null;
  payouts: PayoutRow[];
}

/** USD balance across the buckets Stripe returns (other currencies are ignored). */
function usdTotal(entries: { amount: number; currency: string }[]): number {
  return entries.filter((b) => b.currency === "usd").reduce((a, b) => a + b.amount, 0);
}

const WEEKDAY_ES: Record<string, string> = {
  monday: "los lunes",
  tuesday: "los martes",
  wednesday: "los miércoles",
  thursday: "los jueves",
  friday: "los viernes",
  saturday: "los sábados",
  sunday: "los domingos",
};

/** Stripe's payout schedule, said the way the obrador would say it. */
function describeSchedule(s: Stripe.Account.Settings.Payouts.Schedule | undefined): string | null {
  if (!s) return null;
  if (s.interval === "manual") return "a mano (los pedís vos desde Stripe)";
  if (s.interval === "daily") return "todos los días";
  if (s.interval === "weekly") return WEEKDAY_ES[s.weekly_anchor ?? ""] ?? "una vez por semana";
  if (s.interval === "monthly") return s.monthly_anchor ? `el día ${s.monthly_anchor} de cada mes` : "una vez por mes";
  return null;
}

export async function GET(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const empty: PayoutsResponse = {
    configured: false,
    reason: null,
    availableCents: 0,
    pendingCents: 0,
    schedule: null,
    payouts: [],
  };

  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ ...empty, reason: "Stripe todavía no está configurado." });
  }

  try {
    const [balance, list] = await Promise.all([
      stripe.balance.retrieve(),
      stripe.payouts.list({ limit: MAX_PAYOUTS }),
    ]);

    // The schedule is a nicety — a key without account read access shouldn't
    // take the whole screen down with it.
    let schedule: string | null = null;
    try {
      const account = await stripe.accounts.retrieve();
      schedule = describeSchedule(account.settings?.payouts?.schedule);
    } catch {
      schedule = null;
    }

    const payouts: PayoutRow[] = list.data.map((p) => ({
      id: p.id,
      amountCents: p.amount,
      status: p.status,
      arrivalAt: p.arrival_date * 1000,
      createdAt: p.created * 1000,
      failureMessage: p.failure_message ?? null,
    }));

    return NextResponse.json({
      configured: true,
      reason: null,
      availableCents: usdTotal(balance.available),
      pendingCents: usdTotal(balance.pending),
      schedule,
      payouts,
    } satisfies PayoutsResponse);
  } catch (e) {
    console.error("[payouts] Stripe read failed", e);
    const msg = (e as { message?: string }).message ?? null;
    return NextResponse.json({ ...empty, reason: msg });
  }
}
