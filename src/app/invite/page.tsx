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
        router.replace(HOME_FOR[data.role] ?? "/app");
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

  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "var(--surface)", padding: 20 }}>
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "var(--cream)",
          borderRadius: 28,
          padding: "36px 28px",
          boxShadow: "0 10px 40px rgba(59,10,10,.1)",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ alignSelf: "center", marginBottom: 2 }}>
          <Mascot size={64} />
        </div>

        {info === null ? (
          <div style={{ textAlign: "center", fontSize: 13.5, color: "rgba(59,10,10,.65)", padding: "18px 0" }}>
            {t("invite.loading")}
          </div>
        ) : existing ? (
          <>
            <div className="display" style={{ fontSize: 24, textAlign: "center", lineHeight: 1.08 }}>
              {t("invite.readyTitle")}
            </div>
            <div style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center" }}>
              {t("invite.readyBody", { role: roleLabel })}
            </div>
            <Link href="/login" className="btn btn-primary" style={{ padding: 16, fontSize: 15, textAlign: "center" }}>
              {t("invite.goSignIn")}
            </Link>
          </>
        ) : !info.valid ? (
          <>
            <div className="display" style={{ fontSize: 24, textAlign: "center", lineHeight: 1.08 }}>
              {t("invite.invalidTitle")}
            </div>
            <div style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center" }}>{info.reason}</div>
            <Link href="/" className="btn" style={{ padding: 14, fontSize: 14, textAlign: "center", background: "#fff", border: "1px solid var(--line)" }}>
              {t("invite.backHome")}
            </Link>
          </>
        ) : (
          <>
            <div className="display" style={{ fontSize: 26, textAlign: "center", lineHeight: 1.05 }}>
              {t("invite.title")}
            </div>
            <div style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center", marginBottom: 2 }}>
              {info.invitedByEmail
                ? t("invite.subtitle", { by: info.invitedByEmail })
                : t("invite.subtitleNoBy")}
            </div>

            {/* The same role card as the invitation email, from the same copy —
                so what you were promised is what the screen tells you. */}
            <div style={{ display: "flex", gap: 12, background: "var(--cream-alt)", borderRadius: 14, padding: "13px 15px" }}>
              <div style={{ width: 3, borderRadius: 3, background: "var(--gold)", flex: "none" }} />
              <div>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--terracotta)" }}>
                  {t("invite.yourRole")}
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2, textTransform: "capitalize" }}>{roleLabel}</div>
                <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "rgba(59,10,10,.7)", marginTop: 4 }}>
                  {(locale === "en" ? ROLE_BLURB_EN : ROLE_BLURB_ES)[(info.role ?? "admin") as UserRole]}
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12.5, textAlign: "center", color: "rgba(59,10,10,.6)" }}>{info.email}</div>

            <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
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
            <div style={{ fontSize: 12, color: "rgba(59,10,10,.5)", textAlign: "center" }}>{t("invite.footnote")}</div>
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
