"use client";

import { useState } from "react";
import { t, type Locale } from "@/lib/i18n";

export default function NewsletterForm({ locale }: { locale: Locale }) {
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
        body: JSON.stringify({ email }),
      });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <div style={{ fontSize: 16, fontWeight: 700, color: "var(--terracotta)" }}>
        {t(locale, "newsletter.done")}
      </div>
    );
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
      <input
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder={t(locale, "common.emailPlaceholder")}
        style={{
          width: 320,
          maxWidth: "100%",
          background: "#fff",
          border: "1px solid rgba(59,10,10,.25)",
          borderRadius: 999,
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
        {state === "loading" ? "..." : t(locale, "newsletter.submit")}
      </button>
      {state === "error" && (
        <div style={{ width: "100%", fontSize: 13, color: "var(--terracotta)" }}>
          {t(locale, "common.genericError")}
        </div>
      )}
    </form>
  );
}
