"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { INVOICE_SYNC_BATCH, invoiceNeedsSync } from "@/lib/invoiceSync";
import type { Order } from "@/lib/types";

/** Recover missed invoice webhooks when opening or returning to an order list. */
export function useInvoiceSync(orders: Order[], enabled = true) {
  const { user, getToken } = useAuth();
  const [failed, setFailed] = useState(false);
  const ids = JSON.stringify(orders.filter(invoiceNeedsSync).map(o => o.id).sort());
  const idsRef = useRef<string[]>([]);
  const tokenRef = useRef(getToken);
  useEffect(() => { idsRef.current = JSON.parse(ids) as string[]; }, [ids]);
  useEffect(() => { tokenRef.current = getToken; }, [getToken]);
  const hasPending = ids !== "[]";
  useEffect(() => {
    if (!enabled || !user?.uid || !hasPending) { setFailed(false); return; }
    const controller = new AbortController();
    let running = false;
    let last = 0;
    async function sync() {
      if (controller.signal.aborted || running || document.visibilityState === "hidden" || !navigator.onLine || Date.now() - last < 15_000) return;
      running = true;
      last = Date.now();
      let errors = false;
      try {
        const token = await tokenRef.current();
        const orderIds = [...idsRef.current];
        if (!token || controller.signal.aborted) return;
        for (let i = 0; i < orderIds.length && !controller.signal.aborted; i += INVOICE_SYNC_BATCH) {
          const response = await fetch("/api/orders/sync-invoices", {
            method: "POST", signal: controller.signal,
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ orderIds: orderIds.slice(i, i + INVOICE_SYNC_BATCH) }),
          });
          if (!response.ok || !(await response.json()).ok) errors = true;
          if (response.status === 429) break;
        }
        if (!controller.signal.aborted) setFailed(errors);
      } catch { if (!controller.signal.aborted) setFailed(true); }
      finally { running = false; }
    }
    void sync();
    const timer = window.setInterval(() => void sync(), 60_000);
    const resume = () => void sync();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      controller.abort(); window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [hasPending, enabled, user?.uid]);
  return { failed };
}
