"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { pauseFunnel, trackFunnel } from "@/lib/funnelClient";

export default function FunnelTracker() {
  const path = usePathname(), { loading, user, profile } = useAuth(), { hasItems } = useCart();
  const role = profile?.role;
  useEffect(() => {
    const internal = !!role && role !== "customer";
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
      } catch { /* No impact on storefront auth or checkout. */ }
    }
    let lastActivity = Date.now();
    function activity() {
      if (Date.now() - lastActivity < 15_000) return;
      lastActivity = Date.now(); void track();
    }
    void track();
    window.addEventListener("nac:funnel-preference", track);
    window.addEventListener("pointerdown", activity, { passive: true });
    window.addEventListener("keydown", activity);
    return () => {
      cancelled = true; pauseFunnel(); window.removeEventListener("nac:funnel-preference", track);
      window.removeEventListener("pointerdown", activity); window.removeEventListener("keydown", activity);
    };
  }, [path, loading, user, role, hasItems]);
  return null;
}
