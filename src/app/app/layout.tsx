"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import TabBar from "@/components/portal/TabBar";

// Screens where the bottom tab bar is hidden (matches the prototype).
const NO_TABS = ["/app/checkout", "/app/confirm", "/app/pay"];

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      const next = encodeURIComponent(pathname);
      router.replace(`/login?next=${next}`);
    }
  }, [loading, user, router, pathname]);

  const showTabs = !NO_TABS.some((p) => pathname.startsWith(p));

  return (
    <div className="portal-shell">
      <div className="portal-frame">
        {loading || !user ? (
          <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            <div className="portal-content">{children}</div>
            {showTabs && <TabBar />}
          </>
        )}
      </div>
    </div>
  );
}
