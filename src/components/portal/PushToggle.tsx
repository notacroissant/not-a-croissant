"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { enablePush, pushConfigured } from "@/lib/firebase/messaging";
import { IconLabel } from "@/components/ui/Icon";

/** Admin button to enable order push notifications on this device. */
export default function PushToggle() {
  const { getToken } = useAuth();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [done, setDone] = useState(false);

  if (!pushConfigured()) return null; // no VAPID key configured → hide

  async function enable() {
    setBusy(true);
    setMsg("");
    try {
      const fcmToken = await enablePush();
      const token = await getToken();
      if (!token) throw new Error(t("common.sessionExpired"));
      const res = await fetch("/api/admin/push-register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ token: fcmToken }),
      });
      if (!res.ok) throw new Error(t("push.registerError"));
      setDone(true);
      setMsg(t("push.activated"));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: "12px 16px", flex: "none" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}><IconLabel name="bell" size={13}>{t("push.title")}</IconLabel></div>
          <div style={{ fontSize: 11.5, color: "rgb(var(--ink-rgb) / .55)" }}>{t("push.subtitle")}</div>
        </div>
        <button
          onClick={enable}
          disabled={busy || done}
          className="btn"
          style={{ background: done ? "rgb(var(--ink-rgb) / .12)" : "var(--terracotta)", color: done ? "rgb(var(--ink-rgb) / .6)" : "#fff", padding: "8px 14px", fontSize: 12.5, fontWeight: 700 }}
        >
          {busy ? t("push.activating") : done ? t("push.enabled") : t("push.enable")}
        </button>
      </div>
      {msg && <div style={{ fontSize: 11.5, marginTop: 8, color: done ? "var(--terracotta)" : "var(--maroon)" }}>{msg}</div>}
      <div style={{ fontSize: 11, color: "rgb(var(--ink-rgb) / .5)", marginTop: 6 }}>
        <IconLabel name="mobile" size={12}>{t("push.iphoneHint")}</IconLabel>
      </div>
    </div>
  );
}
