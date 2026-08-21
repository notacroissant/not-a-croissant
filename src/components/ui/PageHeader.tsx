import type { ReactNode } from "react";
import SectionLabel from "./SectionLabel";

/**
 * Consistent screen header for portal tab pages: a small section eyebrow, a
 * display title, and an optional subtitle / right-side action — so the customer
 * always knows where they are.
 */
export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div style={{ padding: "16px 20px 8px", flex: "none" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <SectionLabel>{eyebrow}</SectionLabel>
          <div className="display" style={{ fontSize: 24, lineHeight: 1, marginTop: 3 }}>
            {title}
          </div>
        </div>
        {/* La acción no se parte en dos líneas: es corta y su sitio es el
            borde. Sin esto, en un teléfono «← Al panel» caía en dos renglones
            y parecía un error de maqueta. */}
        {right && <div style={{ flex: "none" }}>{right}</div>}
      </div>
      {subtitle && (
        <div className="serif-italic" style={{ fontSize: 15, color: "var(--terracotta)", marginTop: 5 }}>
          {subtitle}
        </div>
      )}
    </div>
  );
}
