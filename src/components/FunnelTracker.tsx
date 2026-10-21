"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { clearFunnelSession, pauseFunnel, pulseCheckoutPresence, trackFunnel } from "@/lib/funnelClient";

import { usePrivacy } from "@/lib/privacyClient";

export default function FunnelTracker() {
  const path = usePathname(), { loading, user, profile } = useAuth(), { hasItems } = useCart();
  const role = profile?.role;
  const { allowed } = usePrivacy();
  useEffect(() => {
    const internal = !!role && role !== "customer";
    if (internal) pauseFunnel(true);
    if (!allowed) { clearFunnelSession(); return; }
    if (loading || (user && !role) || internal || !["/", "/app", "/app/checkout", "/app/order"].includes(path)) {
      pauseFunnel(internal); return;
    }
    let cancelled = false;
    async function track() {
      try {
        const token = user ? await user.getIdToken() : null;
        if (cancelled || (user && !token)) return;
        const stage = hasItems ? (path === "/app/checkout" || path === "/app/order" ? "checkout" : "cart") : "visit";
        await trackFunnel(stage, token);
        if (!cancelled && (path === "/app/checkout" || path === "/app/order")) await pulseCheckoutPresence(token);
      } catch { /* No impact on storefront auth or checkout. */ }
    }
    let lastActivity = Date.now();
    function activity() {
      if (Date.now() - lastActivity < 15_000) return;
      lastActivity = Date.now(); void track();
    }
    void track();
    window.addEventListener("pointerdown", activity, { passive: true });
    window.addEventListener("keydown", activity);
    return () => {
      cancelled = true; pauseFunnel();
      window.removeEventListener("pointerdown", activity); window.removeEventListener("keydown", activity);
    };
  }, [path, loading, user, role, hasItems, allowed]);
  return null;
}
