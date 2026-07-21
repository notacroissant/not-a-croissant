import type { ReactNode } from "react";

/** Small uppercase caption used to open a section (editorial rhythm). */
export default function SectionLabel({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="section-label" style={style}>
      {children}
    </div>
  );
}
