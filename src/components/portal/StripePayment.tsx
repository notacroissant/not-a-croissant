"use client";

import { useMemo, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Appearance } from "@stripe/stripe-js";
import { getStripe } from "@/lib/stripe-client";
import { fmtCents } from "@/lib/format";
import { IconLabel } from "@/components/ui/Icon";
import { useI18n } from "@/context/I18nContext";

const appearance: Appearance = {
  theme: "flat",
  variables: {
    colorPrimary: "#490000",
    colorBackground: "#fffaf3",
    colorText: "#490000",
    fontFamily: "Archivo, sans-serif",
    borderRadius: "6px",
  },
};

function PayForm({
  totalCents,
  returnUrl,
  onSuccess,
}: {
  totalCents: number;
  returnUrl: string;
  onSuccess: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message?: string; kind: "submit" | "confirm" } | null>(null);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);

    const { error: submitErr } = await elements.submit();
    if (submitErr) {
      setError({ message: submitErr.message, kind: "submit" });
      setBusy(false);
      return;
    }

    const { error: confirmErr } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: returnUrl },
      // Stay on-page when no redirect is needed (cards); wallets may redirect.
      redirect: "if_required",
    });

    if (confirmErr) {
      setError({ message: confirmErr.message, kind: "confirm" });
      setBusy(false);
      return;
    }
    onSuccess();
  }

  return (
    <form onSubmit={pay} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <PaymentElement options={{ layout: "tabs" }} />
      {error && <div role="alert" style={{ color: "var(--terracotta)", fontSize: 13 }}>{error.message || t(error.kind === "submit" ? "pay.reviewDetails" : "pay.failed")}</div>}
      <button
        type="submit"
        className="btn btn-terracotta"
        disabled={!stripe || busy}
        style={{ padding: 16, fontSize: 15 }}
      >
        {busy ? t("pay.processing") : t("pay.submit", { total: fmtCents(totalCents) })}
      </button>
      <div style={{ textAlign: "center", fontSize: 11, color: "var(--text-faint)" }}>
        <IconLabel name="lock" size={12}>{t("pay.secure")}</IconLabel>
      </div>
    </form>
  );
}

export default function StripePayment(props: {
  clientSecret: string;
  totalCents: number;
  returnUrl: string;
  onSuccess: () => void;
}) {
  const { locale } = useI18n();
  // Locale is an updatable Elements option; do not remount and discard fields
  // or replace the existing payment when the customer switches language.
  const options = useMemo(() => ({ clientSecret: props.clientSecret, appearance, locale }), [props.clientSecret, locale]);
  return (
    <Elements
      stripe={getStripe()}
      options={options}
    >
      <PayForm totalCents={props.totalCents} returnUrl={props.returnUrl} onSuccess={props.onSuccess} />
    </Elements>
  );
}
