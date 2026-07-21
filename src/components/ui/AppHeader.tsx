import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";

/**
 * Slim, consistent brand bar for the portal: logo (→ shop) on the left,
 * an optional action slot on the right, hairline divider below.
 */
export default function AppHeader({ right, border = true }: { right?: ReactNode; border?: boolean }) {
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "12px 20px",
        borderBottom: border ? "1px solid var(--line)" : "none",
        background: "var(--cream)",
        flex: "none",
      }}
    >
      <Link href="/app" aria-label="Not a Croissant · Tienda" style={{ display: "flex", alignItems: "center" }}>
        <Image src="/logo.png" alt="Not a Croissant" width={34} height={34} priority style={{ display: "block" }} />
      </Link>
      {right}
    </header>
  );
}
