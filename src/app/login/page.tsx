"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import { safeNext } from "@/lib/nav";
import { useI18n } from "@/context/I18nContext";
import type { MessageKey } from "@/lib/i18n";
import { GoogleGlyph } from "@/components/ui/BrandGlyphs";

function friendlyError(code: string, t: (key: MessageKey) => string): string {
  if (code.includes("invalid-credential") || code.includes("wrong-password"))
    return t("login.errInvalidCred");
  if (code.includes("email-already-in-use")) return t("login.errEmailInUse");
  if (code.includes("weak-password")) return t("login.errWeakPassword");
  if (code.includes("invalid-email")) return t("login.errInvalidEmail");
  if (code.includes("popup-closed")) return t("login.errPopupClosed");
  if (code.includes("unauthorized-domain")) return t("login.errUnauthorizedDomain");
  if (code.includes("operation-not-allowed")) return t("login.errOperationNotAllowed");
  if (code.includes("network-request-failed")) return t("login.errNetwork");
  if (code.includes("too-many-requests")) return t("login.errTooManyRequests");
  return t("login.errGeneric");
}

function LoginInner() {
  const { user, isGuest, loading, signInEmail, signUpEmail, signInGoogle } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && user && !isGuest) router.replace(next);
  }, [loading, user, isGuest, router, next]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      // Redirect handled by the effect once `user` updates.
    } catch (e) {
      const code = (e as { code?: string })?.code ?? String(e);
      setError(friendlyError(code, t));
      setBusy(false);
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(() =>
      mode === "login" ? signInEmail(email, password) : signUpEmail(name, email, password)
    );
  };

  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "var(--surface)", padding: 20 }}>
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "var(--cream)",
          borderRadius: 28,
          padding: "36px 28px",
          boxShadow: "0 10px 40px rgb(var(--ink-rgb) / .1)",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        {/* The trimmed wordmark: the square logo.png is 80% empty, so a 64px
            box only ever showed a 13px mark. */}
        <Image src="/logo-wordmark.png" alt="Not a Croissant" width={137} height={46} priority style={{ alignSelf: "center", marginBottom: 6 }} />
        <div className="display" style={{ fontSize: 26, textAlign: "center", lineHeight: 1.05 }}>
          {mode === "login" ? (
            <>{t("login.welcomeBack1")}<br />{t("login.welcomeBack2")}</>
          ) : (
            <>{t("login.createTitle1")}<br />{t("login.createTitle2")}</>
          )}
        </div>
        <div style={{ fontSize: 13.5, color: "rgb(var(--ink-rgb) / .65)", textAlign: "center", marginBottom: 10 }}>
          {mode === "login" ? t("login.subtitleLogin") : t("login.subtitleSignup")}
        </div>

        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {mode === "signup" && (
            <input
              className="field"
              type="text"
              placeholder={t("login.namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          )}
          <input
            className="field"
            type="email"
            placeholder={t("common.emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            className="field"
            type="password"
            placeholder={t("login.passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <div style={{ color: "var(--terracotta)", fontSize: 13, textAlign: "center" }}>{error}</div>}
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ padding: 16, fontSize: 15 }}>
            {busy ? "..." : mode === "login" ? t("login.signIn") : t("login.createAccount")}
          </button>
        </form>

        <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "4px 0" }}>
          <div style={{ flex: 1, height: 1, background: "rgb(var(--ink-rgb) / .15)" }} />
          <span style={{ fontSize: 12, color: "var(--text-faint)" }}>{t("login.or")}</span>
          <div style={{ flex: 1, height: 1, background: "rgb(var(--ink-rgb) / .15)" }} />
        </div>

        {/* "Sign in with Apple" is intentionally not offered: on the web it needs a
            paid Apple Developer account (Services ID + key). Email and Google cover
            everyone, iPhone included. `signInApple` stays in AuthContext so the
            button can come back by re-adding it here once Apple is configured. */}
        <button
          onClick={() => run(signInGoogle)}
          disabled={busy}
          className="btn"
          style={{ background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", padding: 15, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 9 }}
        >
          <GoogleGlyph />
          {t("login.continueGoogle")}
        </button>

        <div style={{ textAlign: "center", fontSize: 12.5, color: "var(--text-faint)", marginTop: 6 }}>
          {mode === "login" ? (
            <>
              {t("login.firstTime")}{" "}
              <span onClick={() => { setMode("signup"); setError(""); }} style={{ color: "var(--terracotta)", fontWeight: 700, cursor: "pointer" }}>
                {t("login.createAccount")}
              </span>
            </>
          ) : (
            <>
              {t("login.haveAccount")}{" "}
              <span onClick={() => { setMode("login"); setError(""); }} style={{ color: "var(--terracotta)", fontWeight: 700, cursor: "pointer" }}>
                {t("login.signIn")}
              </span>
            </>
          )}
        </div>
        <Link href="/" style={{ textAlign: "center", fontSize: 12.5, color: "var(--text-faint)", marginTop: 2, padding: "10px 0" }}>
          {t("login.backToSite")}
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", display: "grid", placeItems: "center" }}><div className="spinner" /></div>}>
      <LoginInner />
    </Suspense>
  );
}

