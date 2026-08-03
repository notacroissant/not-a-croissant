"use client";

import { usePreordersOpen } from "./usePreordersOpen";
import { t, type Locale } from "@/lib/i18n";

/** Hero status pill reflecting whether pre-orders are open (live from config). */
export default function PreorderBadge({ locale }: { locale: Locale }) {
  const open = usePreordersOpen();
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        border: "1px solid rgba(246,239,228,.5)",
        borderRadius: 999,
        padding: "8px 18px",
        fontSize: 13,
        fontWeight: 600,
        letterSpacing: ".12em",
        textTransform: "uppercase",
        marginBottom: 28,
      }}
    >
      <span style={{ width: 8, height: 8, borderRadius: "50%", background: open ? "#7FD98A" : "var(--gold)" }} />
      {open ? t(locale, "landing.badge.open") : t(locale, "landing.badge.paused")}
    </div>
  );
}
