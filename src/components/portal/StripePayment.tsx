"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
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
  const submitting = useRef(false);
  const [walletAvailable, setWalletAvailable] = useState(false);
  const [otherPaymentOpen, setOtherPaymentOpen] = useState(false);
  const otherPaymentId = useId();
  const [error, setError] = useState<{ message?: string; kind: "submit" | "confirm" } | null>(null);

  async function pay() {
    if (!stripe || !elements || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const { error: submitErr } = await elements.submit();
      if (submitErr) {
        setError({ message: submitErr.message, kind: "submit" });
        setBusy(false);
        submitting.current = false;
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
        submitting.current = false;
        return;
      }
      onSuccess();
    } catch {
      setError({ kind: "confirm" });
      setBusy(false);
      submitting.current = false;
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void pay(); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, paddingBottom: 14, borderBottom: "1px solid var(--line)" }}>
        <span style={{ fontSize: 14, color: "var(--text-faint)" }}>{t("pay.totalDue")}</span>
        <strong style={{ fontSize: 26, whiteSpace: "nowrap" }}>{fmtCents(totalCents)}</strong>
      </div>
      <div style={{ height: walletAvailable ? undefined : 0, overflow: "hidden", pointerEvents: busy ? "none" : undefined }} aria-busy={busy}>
        <ExpressCheckoutElement
          options={{
            buttonHeight: 48,
            buttonType: { applePay: "plain", googlePay: "pay" },
            layout: { maxColumns: 1, maxRows: 2 },
            paymentMethods: { applePay: "auto", googlePay: "auto", link: "never", paypal: "never", amazonPay: "never", klarna: "never" },
          }}
          onReady={({ availablePaymentMethods }) => setWalletAvailable(Boolean(availablePaymentMethods?.applePay || availablePaymentMethods?.googlePay))}
          onLoadError={() => setWalletAvailable(false)}
          onConfirm={() => { void pay(); }}
        />
      </div>
      {walletAvailable && <button
        type="button"
        aria-expanded={otherPaymentOpen}
        aria-controls={otherPaymentId}
        disabled={busy}
        onClick={() => setOtherPaymentOpen(open => !open)}
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%", minHeight: 48, padding: "12px 14px", background: "transparent", border: "1px solid var(--line)", borderRadius: 10, color: "inherit", font: "inherit", fontSize: 14, cursor: "pointer", textAlign: "left" }}
      >
        {t("pay.otherMethod")}<span aria-hidden="true">{otherPaymentOpen ? "−" : "+"}</span>
      </button>}
      <div id={otherPaymentId} hidden={walletAvailable && !otherPaymentOpen}>
      <PaymentElement options={{ layout: "tabs", wallets: { applePay: "never", googlePay: "never" } }} />
      <button
        type="submit"
        className="btn btn-terracotta"
        disabled={!stripe || busy}
        style={{ width: "100%", marginTop: 16, minHeight: 48, padding: 14, fontSize: 15 }}
      >
        {busy ? t("pay.processing") : t("pay.submit", { total: fmtCents(totalCents) })}
      </button>
      </div>
      {error && <div role="alert" style={{ color: "var(--terracotta)", fontSize: 13 }}>{error.message || t(error.kind === "submit" ? "pay.reviewDetails" : "pay.failed")}</div>}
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
