"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { KitchenData, KitchenOrder } from "@/lib/kitchen";
import type { SlotFilter } from "@/lib/serviceSchedule";

export function useKitchen(date: string, demo = false, focusOrderId = "") {
  const { user, profile, getToken } = useAuth();
  const userId = user?.uid;
  const permitted = profile?.role === "admin" || profile?.role === "kitchen";
  const tokenRef = useRef(getToken); tokenRef.current = getToken;
  const [data, setData] = useState<KitchenData | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [online, setOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [generation, setGeneration] = useState(0);
  const inFlight = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const readAfterWrite = useRef<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newOrders, setNewOrders] = useState<string[]>([]);
  const seen = useRef<Map<string, KitchenOrder["stage"]> | null>(null);
  const ownChange = useRef<string | null>(null);
  const acknowledge = () => setNewOrders([]);
  const refresh = useCallback(() => setGeneration(n => n + 1), []);

  useEffect(() => { setData(null); setError(""); setActionError(""); setNewOrders([]); seen.current = null; readAfterWrite.current = null; mutation.current = false; setBusy(null); }, [userId]);

  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); if (navigator.onLine) refresh(); };
    update();
    window.addEventListener("online", update); window.addEventListener("offline", update);
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); clearInterval(timer); };
  }, [refresh]);

  useEffect(() => {
    if (demo || !userId || !permitted || !date) { setData(null); seen.current = null; return; }
    let alive = true;
    async function load(foreground = false) {
      if (inFlight.current || document.visibilityState !== "visible" || !navigator.onLine) return;
      const controller = new AbortController(); inFlight.current = controller;
      const timer = setTimeout(() => controller.abort(), 12000);
      // Routine polling keeps the current screen and controls steady. Explicit
      // refreshes and the read after a write still lock actions until settled.
      if (foreground) setRefreshing(true);
      try {
        const token = await tokenRef.current();
        if (!token) throw new Error("La sesión terminó. Vuelve a iniciar sesión.");
        const response = await fetch(`/api/kitchen?date=${encodeURIComponent(date)}${focusOrderId ? `&focus=${encodeURIComponent(focusOrderId)}` : ""}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) { if (response.status === 403 && alive) setData(null); throw new Error(result.error || "No se pudieron cargar los pedidos."); }
        if (!alive) return;
        const next = result as KitchenData;
        if (seen.current) {
          const fresh = next.orders.filter(o => (!seen.current!.has(o.id) || (seen.current!.get(o.id) === "review" && o.stage === "queued" && ownChange.current !== o.id)) && o.stage !== "excluded" && o.status < 4).map(o => o.id);
          if (fresh.length) setNewOrders(previous => [...new Set([...previous, ...fresh])]);
          next.orders.forEach(o => seen.current!.set(o.id, o.stage));
        } else seen.current = new Map(next.orders.map(o => [o.id, o.stage]));
        ownChange.current = null;
        setData(next); setError(""); setNow(Date.now());
      } catch (e) { if (alive) setError(e instanceof Error && e.name !== "AbortError" ? e.message : "La conexión está tardando. Reintentando…"); }
      finally {
        clearTimeout(timer);
        if (inFlight.current === controller) inFlight.current = null;
        if (alive) {
          setRefreshing(false);
          if (readAfterWrite.current !== null && generation >= readAfterWrite.current) {
            readAfterWrite.current = null;
            mutation.current = false;
            setBusy(null);
          }
        }
      }
    }
    void load(true);
    const interval = setInterval(() => void load(), 15000);
    const visibility = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", visibility);
    return () => { alive = false; clearInterval(interval); document.removeEventListener("visibilitychange", visibility); inFlight.current?.abort(); inFlight.current = null; };
  }, [date, demo, userId, permitted, generation, focusOrderId]);

  const stale = !online || !!error || !data || data.date !== date || now - data.syncedAt > 45000 || !data.complete;
  async function write(method: "POST" | "PUT", body: object, id: string) {
    if (mutation.current || stale || demo) return false;
    mutation.current = true; setBusy(id); setActionError("");
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const token = await tokenRef.current();
      if (!token) throw new Error("La sesión terminó. Vuelve a iniciar sesión.");
      const response = await fetch("/api/kitchen", { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No se pudo guardar el cambio.");
      ownChange.current = id; return true;
    } catch (e) {
      setActionError(e instanceof Error && e.name !== "AbortError" ? e.message : "No pudimos confirmar el cambio. Actualiza antes de intentarlo otra vez.");
      return false;
    } finally {
      clearTimeout(timeout);
      // Keep the mutation locked until a new snapshot (or a visible read error)
      // arrives. A second tap must not use the version from before this write.
      readAfterWrite.current = generation + 1;
      refresh();
    }
  }
  return { data, error, actionError, clearActionError: () => setActionError(""), online, stale, refreshing, busy, permitted, now, newOrders, acknowledge, refresh,
    change: (o: KitchenOrder, action: string, extra: object = {}) => write("POST", { orderId: o.id, version: o.version, action, ...extra }, o.id),
    readyMany: (orders: KitchenOrder[], slot: SlotFilter) => write("POST", { action: "ready-many", date, slot, orders: orders.map(o => ({ orderId: o.id, version: o.version })) }, "batch"),
    configure: (patch: object) => write("PUT", patch, "config") };
}
