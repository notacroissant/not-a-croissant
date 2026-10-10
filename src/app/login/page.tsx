"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import { safeNext } from "@/lib/nav";
import { useI18n } from "@/context/I18nContext";
import type { MessageKey } from "@/lib/i18n";
import { GoogleGlyph } from "@/components/ui/BrandGlyphs";

function friendlyError(code: string, t: (key: MessageKey) => string): string {
  if (code.includes("reset-verification-required")) return t("login.errResetVerification");
  if (code.includes("reset-unavailable")) return t("login.errResetUnavailable");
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
  const { user, isGuest, loading, signInEmail, signUpEmail, signInGoogle, resetPassword } = useAuth();
  const { t, locale } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  const [mode, setMode] = useState<"login" | "signup" | "reset">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);

  useEffect(() => { if (mode === "reset") emailInput.current?.focus(); }, [mode]);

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
    if (busy) return;
    if (mode === "reset") {
      setBusy(true);
      setError("");
      void resetPassword(email, locale, next)
        .then(() => setResetSent(true))
        .catch((e) => setError(friendlyError((e as { code?: string })?.code ?? String(e), t)))
        .finally(() => setBusy(false));
      return;
    }
    run(() =>
      mode === "login" ? signInEmail(email, password) : signUpEmail(name, email, password)
    );
  };

  return (
    <main className="auth-page">
      <aside className="auth-brand">
        <Link href="/" aria-label="Not a Croissant"><Image src="/logo-wordmark-cream.png" alt="Not a Croissant" width={180} height={60} priority /></Link>
        <div><span className="brand-eyebrow">NOT A CROISSANT · NEW YORK</span><h2>IT’S A<br />MEDIALUNA.</h2><p>{t("shop.heroTagline")}</p></div>
        <span className="brand-eyebrow">72H · HANDMADE IN NYC</span>
      </aside>
      <div className="auth-content">
      <div className="auth-form">
        <h1>{mode === "reset" ? t("login.resetTitle") : mode === "login" ? <>{t("login.welcomeBack1")}<br />{t("login.welcomeBack2")}</> : <>{t("login.createTitle1")}<br />{t("login.createTitle2")}</>}</h1>
        <p className="auth-subtitle">{mode === "reset" ? t("login.resetBody") : mode === "login" ? t("login.subtitleLogin") : t("login.subtitleSignup")}</p>

        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {mode === "signup" && (
            <label>{t("login.namePlaceholder")}<input
              autoComplete="name"
              className="field"
              type="text"
              placeholder={t("login.namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            /></label>
          )}
          <label>{t("common.emailPlaceholder")}<input
            ref={emailInput}
            autoComplete="email"
            className="field"
            type="email"
            placeholder={t("common.emailPlaceholder")}
            value={email}
            disabled={busy}
            onChange={(e) => { setEmail(e.target.value); setResetSent(false); }}
            required
          /></label>
          {mode !== "reset" && <label>{t("login.passwordPlaceholder")}<input
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            className="field"
            type="password"
            placeholder={t("login.passwordPlaceholder")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          /></label>}
          {mode === "login" && <button type="button" className="btn-link" disabled={busy} style={{ alignSelf: "flex-end" }} onClick={() => { setMode("reset"); setError(""); setResetSent(false); }}>{t("login.forgotPassword")}</button>}
          {error && <div role="alert" style={{ color: "var(--terracotta)", fontSize: 13, textAlign: "center" }}>{error}</div>}
          {mode === "reset" && resetSent && <p role="status" style={{ fontSize: 13, lineHeight: 1.5 }}>{t("login.resetSent")}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy || (mode === "reset" && resetSent)} style={{ padding: 16, fontSize: 15 }}>
            {busy ? "..." : mode === "reset" ? t("login.resetSend") : mode === "login" ? t("login.signIn") : t("login.createAccount")}
          </button>
        </form>

        {mode !== "reset" && <>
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
        </>}

        <div className="auth-switch">
          {mode === "login" ? (
            <>
              {t("login.firstTime")}{" "}
              <button type="button" className="btn-link" onClick={() => { setMode("signup"); setError(""); }}>
                {t("login.createAccount")}
              </button>
            </>
          ) : mode === "reset" ? (
            <button type="button" className="btn-link" disabled={busy} onClick={() => { setMode("login"); setError(""); }}>{t("login.backToSignIn")}</button>
          ) : (
            <>
              {t("login.haveAccount")}{" "}
              <button type="button" className="btn-link" onClick={() => { setMode("login"); setError(""); }}>
                {t("login.signIn")}
              </button>
            </>
          )}
        </div>
        <Link href="/" style={{ textAlign: "center", fontSize: 12.5, color: "var(--text-faint)", marginTop: 2, padding: "10px 0" }}>
          {t("login.backToSite")}
        </Link>
      </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", display: "grid", placeItems: "center" }}><div className="spinner" /></div>}>
      <LoginInner />
    </Suspense>
  );
}

