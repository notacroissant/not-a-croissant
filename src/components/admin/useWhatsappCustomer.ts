"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { Order } from "@/lib/types";
import type { WhatsappThread } from "@/lib/whatsappInbox";
import type { WhatsappCustomerContext } from "@/lib/whatsappCustomer";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";

export default function useWhatsappCustomer(thread: WhatsappThread | null, orders: Order[]) {
  const { getToken } = useAuth();
  const [data, setData] = useState<{ scope: string; value: WhatsappCustomerContext } | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState(""), [saving, setSaving] = useState(false);
  const id = thread?.id || "", phone = thread?.phone || "";
  const scope = JSON.stringify([id, thread?.orderId || "", phone]);
  const known = orders.filter(o => normalizeWhatsappPhone(o.customerPhone) === phone).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map(o => o.id).sort().join(",");
  const generation = useRef(0), request = useRef<AbortController | null>(null), current = useRef(scope);
  current.current = scope;
  const refresh = useCallback(async () => {
    if (!id) return;
    request.current?.abort();
    const controller = new AbortController(), run = ++generation.current;
    request.current = controller; setLoading(true); setError("");
    try {
      const token = await getToken();
      if (controller.signal.aborted) return;
      if (!token) throw new Error("Vuelve a iniciar sesión para ver la ficha.");
      const params = new URLSearchParams({ thread: id, ...(known ? { known } : {}) });
      const response = await fetch(`/api/admin/whatsapp/customer?${params}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo cargar la ficha.");
      if (run === generation.current && current.current === scope && !controller.signal.aborted) setData({ scope, value: result });
    } catch (e) { if (!controller.signal.aborted && run === generation.current && current.current === scope) setError((e as Error).message); }
    finally { if (run === generation.current && current.current === scope) setLoading(false); }
  }, [getToken, id, known, scope]);
  useEffect(() => { setData(null); setError(""); setLoading(false); setSaving(false); return () => { ++generation.current; request.current?.abort(); }; }, [scope]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 60000);
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", visible); request.current?.abort(); };
  }, [refresh]);
  async function select(key: string) {
    if (!id || saving) return;
    setSaving(true); setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Vuelve a iniciar sesión.");
      const response = await fetch("/api/admin/whatsapp/customer", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ threadId: id, key, known }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo elegir el perfil.");
      if (current.current === scope) await refresh();
    } catch (e) { if (current.current === scope) setError((e as Error).message); }
    finally { if (current.current === scope) setSaving(false); }
  }
  return { data: data?.scope === scope ? data.value : null, loading, error, saving, refresh, select };
}
