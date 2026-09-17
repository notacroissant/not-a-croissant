"use client";

import { useStoreConfig } from "./useStoreConfig";
import { bindText, type SiteTextData } from "@/lib/i18n/siteText";

/** Hero status pill reflecting whether pre-orders are open (live from config). */
export default function PreorderBadge({ text }: { text: SiteTextData }) {
  // Viene ya resuelto desde el servidor, con los textos que el obrador cambió
  // en el panel. El porqué de que sea dato y no traductor: lib/i18n/siteText.ts.
  const { t } = bindText(text);

  const store = useStoreConfig();
  const open = !store.loading && !store.error && store.preordersOpen;
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        border: "1px solid rgb(var(--cream-rgb) / .5)",
        borderRadius: "var(--radius-control)",
        padding: "8px 12px",
        fontSize: 13,
        fontWeight: 600,
        letterSpacing: ".08em",
        textTransform: "uppercase",
        marginBottom: 28,
      }}
    >
      <span style={{ width: 8, height: 8, borderRadius: "50%", background: open ? "#7FD98A" : "var(--gold)" }} />
      {t(store.loading || store.error ? "ordering.badgeUnknown" : open ? "ordering.badgeOpen" : "ordering.badgeClosed")}
    </div>
  );
}

