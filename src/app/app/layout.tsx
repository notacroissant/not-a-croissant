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
    <div
      style={{
        height: "100dvh",
        display: "flex",
        justifyContent: "center",
        background: "var(--surface)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 440,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "var(--cream)",
          boxShadow: "0 0 40px rgba(59,10,10,.06)",
          overflow: "hidden",
          overscrollBehavior: "none",
        }}
      >
        {loading || !user ? (
          <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
            <div className="spinner" />
          </div>
        ) : (
          <>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {children}
            </div>
            {showTabs && <TabBar />}
          </>
        )}
      </div>
    </div>
  );
}
