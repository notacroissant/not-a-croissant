"use client";

import { useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Appearance } from "@stripe/stripe-js";
import { getStripe } from "@/lib/stripe-client";
import { fmtCents } from "@/lib/format";
import { IconLabel } from "@/components/ui/Icon";

const appearance: Appearance = {
  theme: "flat",
  variables: {
    colorPrimary: "#9e2c20",
    colorBackground: "#ffffff",
    colorText: "#1c1816",
    fontFamily: "Archivo, sans-serif",
    borderRadius: "14px",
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError("");

    const { error: submitErr } = await elements.submit();
    if (submitErr) {
      setError(submitErr.message ?? "Revisa los datos de pago.");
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
      setError(confirmErr.message ?? "El pago no se pudo completar.");
      setBusy(false);
      return;
    }
    onSuccess();
  }

  return (
    <form onSubmit={pay} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <PaymentElement options={{ layout: "tabs" }} />
      {error && <div style={{ color: "var(--terracotta)", fontSize: 13 }}>{error}</div>}
      <button
        type="submit"
        className="btn btn-terracotta"
        disabled={!stripe || busy}
        style={{ padding: 16, fontSize: 15 }}
      >
        {busy ? "Procesando..." : `Pagar ${fmtCents(totalCents)}`}
      </button>
      <div style={{ textAlign: "center", fontSize: 11, color: "rgb(var(--ink-rgb) / .55)" }}>
        <IconLabel name="lock" size={12}>Pago seguro con Stripe · Apple Pay y Google Pay disponibles</IconLabel>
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
  return (
    <Elements
      stripe={getStripe()}
      options={{ clientSecret: props.clientSecret, appearance }}
    >
      <PayForm totalCents={props.totalCents} returnUrl={props.returnUrl} onSuccess={props.onSuccess} />
    </Elements>
  );
}
