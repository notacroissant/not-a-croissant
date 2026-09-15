"use client";
import { useEffect, useState } from "react";
import { readKitchenLocation, type KitchenLocation } from "@/lib/kitchenNavigation";

export function useKitchenNavigation() {
  const [location, setLocation] = useState<KitchenLocation>({ date: "", view: "production", filter: "all" });
  useEffect(() => {
    const restore = () => setLocation(readKitchenLocation(window.location.search));
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function navigate(patch: Partial<KitchenLocation>) {
    const next = { ...location, ...patch };
    const url = new URL(window.location.href);
    if (next.date) url.searchParams.set("date", next.date); else url.searchParams.delete("date");
    url.searchParams.set("view", next.view);
    url.searchParams.set("filter", next.filter);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
    setLocation(next);
  }
  return { ...location, navigate };
}
