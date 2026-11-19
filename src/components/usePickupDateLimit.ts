"use client";

import { useCallback, useEffect, useState } from "react";
import { minPickupDate, nextPickupDateChangeAt } from "@/lib/format";

/** Keep every customer calendar on the server's New York lead-time rule. */
export function usePickupDateLimit() {
  const [now, setNow] = useState(() => new Date());
  const refresh = useCallback(() => {
    const current = new Date();
    setNow(current);
    return current;
  }, []);

  useEffect(() => {
    const update = () => { refresh(); };
    const onVisible = () => { if (document.visibilityState === "visible") update(); };
    const nextChange = nextPickupDateChangeAt(now);
    const timer = nextChange === null ? null : window.setTimeout(update, Math.max(1, nextChange - Date.now()));
    // Background tabs and restored pages can miss their scheduled timeout.
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [now, refresh]);

  return { now, minDate: minPickupDate(now), refresh };
}
