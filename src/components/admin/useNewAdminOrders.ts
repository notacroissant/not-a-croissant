"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Order } from "@/lib/types";
import { isTestOrder } from "@/lib/kitchen";

interface SeenState { watermark: number; boundary: string[]; unread: string[] }
const initial = (): SeenState => ({ watermark: Date.now() - 24 * 60 * 60 * 1000, boundary: [], unread: [] });
const keyFor = (uid: string) => `not-admin-new-orders-v1:${uid}`;
function persist(uid: string, value: SeenState) { try { localStorage.setItem(keyFor(uid), JSON.stringify(value)); } catch { /* Session state still works without storage. */ } }

/** Per-user/device reading state. Loading older history never creates new alerts. */
export function useNewAdminOrders(orders: Order[], uid: string | undefined, ready: boolean) {
  const state = useRef<SeenState>(initial());
  const owner = useRef<string | undefined>(undefined);
  const [unread, setUnread] = useState<string[]>([]);
  useEffect(() => {
    owner.current = uid; state.current = initial(); setUnread([]);
    if (!uid) return;
    try {
      const saved = JSON.parse(localStorage.getItem(keyFor(uid)) || "null");
      if (saved && Number.isFinite(saved.watermark) && Array.isArray(saved.boundary) && Array.isArray(saved.unread)) {
        state.current = { watermark: saved.watermark, boundary: saved.boundary.filter((id: unknown) => typeof id === "string").slice(-200), unread: saved.unread.filter((id: unknown) => typeof id === "string").slice(-200) };
      }
    } catch { /* Invalid/blocked local storage starts a fresh reading window. */ }
    setUnread(state.current.unread);
  }, [uid]);
  useEffect(() => {
    if (!uid || owner.current !== uid || !ready) return;
    const previous = state.current;
    const fresh = orders.filter(o => (o.createdAt > previous.watermark || (o.createdAt === previous.watermark && !previous.boundary.includes(o.id))) && !isTestOrder(o, o.adminNote || "") && !o.cancelledAt && o.status < 4 && o.paymentStatus !== "refunded");
    const noLongerActive = new Set(orders.filter(o => o.cancelledAt || o.status >= 4 || o.paymentStatus === "refunded" || isTestOrder(o, o.adminNote || "")).map(o => o.id));
    const nextUnread = [...new Set([...previous.unread, ...fresh.map(o => o.id)])].filter(id => !noLongerActive.has(id)).slice(-200);
    const watermark = orders.reduce((value, o) => Math.max(value, Number(o.createdAt) || 0), previous.watermark);
    const boundary = [...new Set([...(watermark === previous.watermark ? previous.boundary : []), ...orders.filter(o => o.createdAt === watermark).map(o => o.id)])].slice(-200);
    state.current = { watermark, boundary, unread: nextUnread };
    persist(uid, state.current);
    setUnread(prior => prior.join("|") === nextUnread.join("|") ? prior : nextUnread);
  }, [orders, ready, uid]);
  const markSeen = useCallback((id: string) => {
    if (!uid || owner.current !== uid || !state.current.unread.includes(id)) return;
    state.current = { ...state.current, unread: state.current.unread.filter(value => value !== id) };
    persist(uid, state.current); setUnread(state.current.unread);
  }, [uid]);
  return { unread: owner.current === uid ? unread : [], markSeen };
}
