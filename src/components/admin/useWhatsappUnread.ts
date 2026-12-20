"use client";
import { useEffect, useState } from "react";
import { whatsappApi } from "./whatsappRequest";
import { useAuth } from "@/context/AuthContext";

export function useWhatsappUnread(enabled: boolean) {
  const { getToken, user } = useAuth();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) { setCount(0); return; }
    let live = true, pending = false;
    async function refresh() {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const data = await whatsappApi(getToken, "/api/admin/whatsapp?summary=1");
        if (live) setCount(Number(data.unread) || 0);
      } catch { /* Keep the last known count on transient network failures. */ }
      finally { pending = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("not-whatsapp-updated", refresh);
    return () => { live = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("not-whatsapp-updated", refresh); };
  }, [enabled, user?.uid, getToken]);
  return count;
}
