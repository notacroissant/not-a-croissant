"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { signInWithCustomToken } from "firebase/auth";
import { auth } from "@/lib/firebase/client";
import { useI18n } from "@/context/I18nContext";
import { MIN_PASSWORD } from "@/lib/invites";
import type { MessageKey } from "@/lib/i18n";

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
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Not a Croissant" style={{ height: 64, alignSelf: "center", marginBottom: 6 }} />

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
            <div style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center", marginBottom: 6 }}>
              {t("invite.subtitle", { role: roleLabel })}
            </div>
            <div
              style={{
                background: "var(--cream-alt)",
                borderRadius: 14,
                padding: "10px 14px",
                fontSize: 13,
                textAlign: "center",
                fontWeight: 700,
              }}
            >
              {info.email}
            </div>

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
