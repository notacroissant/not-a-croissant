"use client";

import { useCallback, useEffect, useState } from "react";
import { minServiceDate, nextServiceDateChangeAt, type DeliverySchedule } from "@/lib/serviceSchedule";

/** Keep every customer calendar on the server's New York lead-time rule. */
export function usePickupDateLimit(fulfillment: string = "pickup", schedule: Partial<DeliverySchedule> = {}) {
  const [now, setNow] = useState(() => new Date());
  const refresh = useCallback(() => {
    const current = new Date();
    setNow(current);
    return current;
  }, []);

  const nextChange = nextServiceDateChangeAt(fulfillment, schedule, now);
  useEffect(() => {
    const update = () => { refresh(); };
    const onVisible = () => { if (document.visibilityState === "visible") update(); };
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
  }, [nextChange, refresh]);

  return { now, minDate: minServiceDate(fulfillment, schedule, now), refresh };
}
