"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { signInWithCustomToken } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { useI18n } from "@/context/I18nContext";
import { MIN_PASSWORD, ROLE_BLURB_EN, ROLE_BLURB_ES } from "@/lib/invites";
import type { MessageKey } from "@/lib/i18n";
import type { UserRole } from "@/lib/types";
import Mascot from "@/components/Mascot";

/** Where each role lands once they're in. */
const HOME_FOR: Record<string, string> = { admin: "/app/admin", editor: "/app/admin", driver: "/app/driver" };

const ROLE_KEY: Record<string, MessageKey> = {
  admin: "invite.roleAdmin",
  editor: "invite.roleEditor",
  driver: "invite.roleDriver",
};

interface InviteInfo {
  valid: boolean;
  reason?: string;
  email?: string;
  role?: string;
  invitedByEmail?: string;
}

function InviteInner() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set when the address already had an account: they sign in as usual. */
  const [existing, setExisting] = useState(false);
  /** The seal stays sealed until the token comes back — the wait IS the reveal. */
  const [opened, setOpened] = useState(false);
  /** Brief "you're in" beat before we drop them into the panel. */
  const [welcome, setWelcome] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/invites/accept?token=${encodeURIComponent(token)}`);
      setInfo((await res.json()) as InviteInfo);
    } catch {
      setInfo({ valid: false, reason: t("invite.errNetwork") });
    }
  }, [token, t]);

  useEffect(() => {
    if (!token) {
      setInfo({ valid: false, reason: t("invite.errNoToken") });
      return;
    }
    void load();
  }, [token, load, t]);

  // Break the seal once we know what the invitation says. The floor keeps the
  // beat readable when the answer comes back in 80ms; the seal never lingers.
  useEffect(() => {
    if (!info) return;
    const t0 = setTimeout(() => setOpened(true), 420);
    return () => clearTimeout(t0);
  }, [info]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, password, locale }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("invite.errGeneric"));

      if (data.customToken) {
        await signInWithCustomToken(auth, data.customToken);
        // A beat to land the moment before the panel takes over.
        setWelcome(true);
        setTimeout(() => router.replace(HOME_FOR[data.role] ?? "/app"), 1400);
        return;
      }
      // The account already existed — we granted the role but never touched
      // their password, so they finish through the normal sign-in.
      setExisting(true);
      setBusy(false);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const roleLabel = info?.role ? t(ROLE_KEY[info.role] ?? "invite.roleAdmin") : "";

  const roleBlurb = (locale === "en" ? ROLE_BLURB_EN : ROLE_BLURB_ES)[(info?.role ?? "admin") as UserRole];
  /** Stagger: each piece of the invitation arrives just after the last. */
  const rise = (i: number) => ({ animationDelay: `${0.42 + i * 0.09}s` });

  return (
    <div className="invite-page">
      {/* The seal sits over everything until the token resolves. */}
      {!welcome && (
        <div
          aria-hidden
          style={{
            position: "fixed",
            inset: 0,
            display: "grid",
            placeItems: "center",
            pointerEvents: "none",
            zIndex: 2,
          }}
        >
          <div className={`invite-seal${opened ? " is-open" : ""}`}>
            <Mascot size={62} />
          </div>
        </div>
      )}

      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "var(--cream)",
          borderRadius: 28,
          padding: "34px 28px 30px",
          boxShadow: "0 18px 50px rgba(59,10,10,.13)",
          display: "flex",
          flexDirection: "column",
          gap: 13,
          // Hidden behind the seal until it breaks, so nothing flashes past it.
          visibility: opened || welcome ? "visible" : "hidden",
        }}
      >
        {welcome ? (
          // The payoff: they're in. A beat, then the panel.
          <div style={{ textAlign: "center", padding: "26px 0" }}>
            <div className="nac-pop" style={{ display: "inline-block" }}>
              <Mascot size={76} />
            </div>
            <div className="display" style={{ fontSize: 27, lineHeight: 1.05, marginTop: 14 }}>
              {t("invite.welcome")}
            </div>
            <div className="serif-italic" style={{ fontSize: 16, color: "var(--terracotta)", marginTop: 6 }}>
              {t("invite.welcomeSub")}
            </div>
          </div>
        ) : existing ? (
          <>
            <div className="display invite-rise" style={{ fontSize: 24, textAlign: "center", lineHeight: 1.08, ...rise(0) }}>
              {t("invite.readyTitle")}
            </div>
            <div className="invite-rise" style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center", ...rise(1) }}>
              {t("invite.readyBody", { role: roleLabel })}
            </div>
            <Link href="/login" className="btn btn-primary invite-rise" style={{ padding: 16, fontSize: 15, textAlign: "center", ...rise(2) }}>
              {t("invite.goSignIn")}
            </Link>
          </>
        ) : !info?.valid ? (
          <>
            <div className="display invite-rise" style={{ fontSize: 24, textAlign: "center", lineHeight: 1.08, ...rise(0) }}>
              {t("invite.invalidTitle")}
            </div>
            <div className="invite-rise" style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center", ...rise(1) }}>
              {info?.reason}
            </div>
            <Link href="/" className="btn invite-rise" style={{ padding: 14, fontSize: 14, textAlign: "center", background: "#fff", border: "1px solid var(--line)", ...rise(2) }}>
              {t("invite.backHome")}
            </Link>
          </>
        ) : (
          <>
            <div className="invite-rise" style={{ textAlign: "center", ...rise(0) }}>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--terracotta)" }}>
                {t("invite.eyebrow")}
              </div>
              <div className="display" style={{ fontSize: 27, lineHeight: 1.04, marginTop: 7 }}>
                {t("invite.title")}
              </div>
            </div>

            <div className="invite-rise" style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center", ...rise(1) }}>
              {info.invitedByEmail ? t("invite.subtitle", { by: info.invitedByEmail }) : t("invite.subtitleNoBy")}
            </div>

            {/* The same role card as the invitation email, from the same copy —
                so what you were promised is what the screen tells you. */}
            <div className="invite-rise" style={{ display: "flex", gap: 12, background: "var(--cream-alt)", borderRadius: 14, padding: "13px 15px", ...rise(2) }}>
              <div style={{ width: 3, borderRadius: 3, background: "var(--gold)", flex: "none" }} />
              <div>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--terracotta)" }}>
                  {t("invite.yourRole")}
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2, textTransform: "capitalize" }}>{roleLabel}</div>
                <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "rgba(59,10,10,.7)", marginTop: 4 }}>{roleBlurb}</div>
              </div>
            </div>

            <div className="invite-rise" style={{ fontSize: 12.5, textAlign: "center", color: "rgba(59,10,10,.6)", ...rise(3) }}>
              {info.email}
            </div>

            <form onSubmit={submit} className="invite-rise" style={{ display: "flex", flexDirection: "column", gap: 13, ...rise(4) }}>
              <input
                className="field"
                type="text"
                placeholder={t("invite.namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <input
                className="field"
                type="password"
                placeholder={t("invite.passwordPlaceholder", { n: MIN_PASSWORD })}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={MIN_PASSWORD}
                required
              />
              {error && <div style={{ color: "var(--terracotta)", fontSize: 13, textAlign: "center" }}>{error}</div>}
              <button type="submit" className="btn btn-primary" disabled={busy} style={{ padding: 16, fontSize: 15 }}>
                {busy ? "…" : t("invite.submit")}
              </button>
            </form>

            <div className="invite-rise" style={{ fontSize: 12, color: "rgba(59,10,10,.5)", textAlign: "center", ...rise(5) }}>
              {t("invite.footnote")}
            </div>

            {/* The line the whole business is built on — it belongs here. */}
            <div
              className="serif-italic invite-rise"
              style={{ fontSize: 13.5, color: "var(--terracotta)", textAlign: "center", marginTop: 4, ...rise(6) }}
            >
              {t("invite.tagline")}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <InviteInner />
    </Suspense>
  );
}
