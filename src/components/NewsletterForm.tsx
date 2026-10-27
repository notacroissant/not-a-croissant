"use client";

import { useState } from "react";
import { bindText, type SiteTextData } from "@/lib/i18n/siteText";
import { NEWSLETTER_CONSENT_VERSION } from "@/lib/newsletter";

export default function NewsletterForm({ text }: { text: SiteTextData }) {
  // Viene ya resuelto desde el servidor, con los textos que el obrador cambió
  // en el panel. El porqué de que sea dato y no traductor: lib/i18n/siteText.ts.
  const { t } = bindText(text);

  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email) return;
    setState("loading");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, locale: text.locale, consentVersion: NEWSLETTER_CONSENT_VERSION }),
      });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <div role="status" style={{ maxWidth: 560, margin: "0 auto", fontSize: 16, lineHeight: 1.55, fontWeight: 700, color: "var(--terracotta)" }}>
        {text.locale === "en" ? "Request received. If your subscription needs confirmation, check your inbox in a few minutes and use the email link. Already subscribed? You do not need to do anything else." : "Solicitud recibida. Si tu suscripción necesita confirmación, revisa tu correo en unos minutos y utiliza el enlace. Si ya estabas en la lista, no necesitas hacer nada más."}
      </div>
    );
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
      <input
        className="field"
        aria-label={t("common.emailPlaceholder")}
        autoComplete="email"
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder={t("common.emailPlaceholder")}
        style={{
          width: 320,
          maxWidth: "100%",
          background: "var(--white)",
          border: "1px solid rgb(var(--ink-rgb) / .25)",
          borderRadius: "var(--radius-control)",
          padding: "15px 22px",
          fontSize: 14,
          fontFamily: "inherit",
          color: "var(--ink)",
        }}
      />
      <button
        type="submit"
        className="btn btn-primary"
        disabled={state === "loading"}
        style={{ padding: "15px 30px", fontSize: 14 }}
      >
        {state === "loading" ? "..." : t("newsletter.submit")}
      </button>
      {state === "error" && (
        <div role="alert" style={{ width: "100%", fontSize: 13, color: "var(--terracotta)" }}>
          {t("common.genericError")}
        </div>
      )}
    </form>
  );
}
