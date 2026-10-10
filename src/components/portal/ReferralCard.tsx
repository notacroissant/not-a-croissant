"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { IconLabel } from "@/components/ui/Icon";
import type { MessageKey } from "@/lib/i18n";
import type { ReferralOffer, ReferralStatus } from "@/lib/referralOffer";

const UNAVAILABLE_MESSAGE: Record<Exclude<ReferralStatus, "active">, MessageKey> = {
  expired: "account.refExpired",
  exhausted: "account.refExhausted",
  paused: "account.refPaused",
  scheduled: "account.refScheduled",
  unavailable: "account.refUnavailable",
};

type PreparedShare = { code: string; validUntil: number; action: "share" | "copy" };
const SHARE_CHECK_LIFETIME_MS = 30_000;

/**
 * "Invite a friend" card (Mi cuenta): shows the customer's personal 10%-off
 * referral code (lazily created by /api/referral), a share/copy button and how
 * many times it's been redeemed.
 */
export default function ReferralCard() {
  const { getToken } = useAuth();
  const { locale, t } = useI18n();
  const [offer, setOffer] = useState<ReferralOffer | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preparedShare, setPreparedShare] = useState<PreparedShare | null>(null);

  async function readOffer(): Promise<ReferralOffer> {
    const token = await getToken();
    if (!token) throw new Error("No session");
    const res = await fetch("/api/referral", { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.code || !data.status) throw new Error("Referral unavailable");
    return data as ReferralOffer;
  }

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const data = await readOffer();
        if (live) setOffer(data);
      } catch {
        /* card just stays hidden */
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!preparedShare) return;
    const timer = setTimeout(() => setPreparedShare(null), Math.max(0, preparedShare.validUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [preparedShare]);

  async function share() {
    if (busy || !offer?.canShare) return;
    setBusy(true);
    setCopied(false);
    setError("");
    let checked = false;
    const fromPrepared = preparedShare?.code === offer.code && preparedShare.validUntil > Date.now();
    let prepared = fromPrepared ? preparedShare : null;
    try {
      let current = offer;
      if (!prepared) {
        setPreparedShare(null);
        // Another redemption or an admin pause can happen while this card is
        // open. Recheck before promising a discount in a shared message.
        current = await readOffer();
        setOffer(current);
        checked = true;
        if (!current.canShare) return;
        if (current.expiresAt !== null && current.expiresAt <= Date.now()) {
          setOffer({ ...current, status: "expired", canShare: false });
          return;
        }
        prepared = {
          code: current.code,
          validUntil: Math.min(Date.now() + SHARE_CHECK_LIFETIME_MS, current.expiresAt ?? Infinity),
          action: typeof navigator.share === "function" ? "share" : "copy",
        };
        // The network wait can outlive transient activation. A new click must
        // call share/writeText directly, without another await or fetch first.
        if (!navigator.userActivation?.isActive) {
          setPreparedShare(prepared);
          return;
        }
      }
      checked = true;
      setPreparedShare(null);
      const message = t("account.refShareMsg", { code: current.code, url: window.location.origin });
      if (prepared.action === "share") {
        try {
          await navigator.share({ text: message });
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
          // share() consumes activation, including before some failures. Let
          // the fallback copy run from a fresh user gesture as well.
          if (typeof navigator.clipboard?.writeText === "function") {
            setPreparedShare({ ...prepared, action: "copy" });
            return;
          }
          throw e;
        }
      }
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch (e) {
      // Older clipboard implementations may reject after an await even when
      // the activation API reported true. Retry once from a direct click.
      if (!fromPrepared && prepared?.action === "copy" && (e as Error).name === "NotAllowedError") {
        setPreparedShare({ ...prepared, action: "copy" });
        return;
      }
      setError(t(checked ? "account.refShareError" : "account.refCheckError"));
    } finally {
      setBusy(false);
    }
  }

  if (!offer) return null;
  const unavailableMessage = UNAVAILABLE_MESSAGE[offer.status === "active" ? "unavailable" : offer.status];
  const expiry = offer.expiresAt ? new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", {
    timeZone: "America/New_York", year: "numeric", month: "short", day: "numeric",
  }).format(offer.expiresAt) : null;

  return (
    <div className="card" style={{ padding: 18, flex: "none" }}>
      <div style={{ fontWeight: 700, fontSize: 14.5 }}><IconLabel name="gift" size={14}>{t("account.refTitle")}</IconLabel></div>
      <div role="status" style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", marginTop: 4, lineHeight: 1.5 }}>{t(offer.canShare ? "account.refBody" : unavailableMessage)}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
        <span
          style={{
            flex: 1,
            textAlign: "center",
            background: "var(--cream-alt)",
            border: "1px dashed rgb(var(--ink-rgb) / .3)",
            borderRadius: 12,
            padding: "10px 12px",
            fontWeight: 800,
            fontSize: 16,
            letterSpacing: ".06em",
          }}
        >
          {offer.code}
        </span>
        {offer.canShare && <button onClick={share} disabled={busy} className="btn btn-terracotta" style={{ padding: "11px 16px", fontSize: 13, flex: "none" }}>
          {busy ? t("account.refChecking") : copied ? t("account.refCopied") : t(preparedShare?.action === "copy" ? "account.refCopy" : "account.refShare")}
        </button>}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 8 }}>
        {offer.uses === 0 && offer.canShare ? t("account.refUsesZero") : offer.uses === 1 ? t("account.refUsesOne") : t("account.refUsesMany", { n: offer.uses })}
      </div>
      {offer.canShare && offer.remainingUses !== null && <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 4 }}>{t("account.refRemaining", { n: offer.remainingUses })}</div>}
      {expiry && <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 4 }}>{t("account.refExpires", { date: expiry })}</div>}
      {preparedShare && <div role="status" style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 8 }}>{t(preparedShare.action === "share" ? "account.refShareReady" : "account.refCopyReady")}</div>}
      {error && <div role="alert" style={{ fontSize: 12, color: "var(--terracotta)", marginTop: 8 }}>{error}</div>}
    </div>
  );
}
