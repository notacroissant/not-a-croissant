"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { IconLabel } from "@/components/ui/Icon";

/**
 * "Invite a friend" card (Mi cuenta): shows the customer's personal 10%-off
 * referral code (lazily created by /api/referral), a share/copy button and how
 * many times it's been redeemed.
 */
export default function ReferralCard() {
  const { getToken } = useAuth();
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [uses, setUses] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await fetch("/api/referral", { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.code) {
          setCode(data.code);
          setUses(Number(data.uses) || 0);
        }
      } catch {
        /* card just stays hidden */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!code) return null;

  const url = typeof window !== "undefined" ? window.location.origin : "";
  const message = t("account.refShareMsg", { code, url });

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ text: message });
        return;
      }
    } catch {
      /* fall through to copy */
    }
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="card" style={{ padding: 18, flex: "none" }}>
      <div style={{ fontWeight: 700, fontSize: 14.5 }}><IconLabel name="gift" size={14}>{t("account.refTitle")}</IconLabel></div>
      <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", marginTop: 4, lineHeight: 1.5 }}>{t("account.refBody")}</div>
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
          {code}
        </span>
        <button onClick={share} className="btn btn-terracotta" style={{ padding: "11px 16px", fontSize: 13, flex: "none" }}>
          {copied ? t("account.refCopied") : t("account.refShare")}
        </button>
      </div>
      <div style={{ fontSize: 11.5, color: "rgb(var(--ink-rgb) / .55)", marginTop: 8 }}>
        {uses === 0 ? t("account.refUsesZero") : uses === 1 ? t("account.refUsesOne") : t("account.refUsesMany", { n: uses })}
      </div>
    </div>
  );
}
