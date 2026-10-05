"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDoc, getDocs, limit, onSnapshot, orderBy, query, startAfter, where, type QueryDocumentSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import type { Order } from "@/lib/types";

const HISTORY_PAGE = 100;
const WORK_PAGE = 200;
const read = (doc: QueryDocumentSnapshot) => ({ ...doc.data(), id: doc.id } as Order);

/** Older history must never override the current operational snapshots. */
export function mergeAdminOrders(...sources: Order[][]): Order[] {
  const merged = new Map<string, Order>();
  for (const source of sources) for (const order of source) merged.set(order.id, order);
  return [...merged.values()].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
}

/** Recent history and outstanding work are independent: age cannot hide a task.
 * Single-field queries need no additional production composite indexes.
 */
export function useAdminOrders(uid: string | undefined, enabled: boolean) {
  const [recent, setRecent] = useState<Order[]>([]), [history, setHistory] = useState<Order[]>([]);
  const [active, setActive] = useState<Order[]>([]), [pending, setPending] = useState<Order[]>([]);
  const [workLimit, setWorkLimit] = useState(WORK_PAGE);
  const [hasMoreWork, setHasMoreWork] = useState({ active: false, pending: false });
  const [hasMoreHistory, setHasMoreHistory] = useState(false), [historyBusy, setHistoryBusy] = useState(false);
  const [loaded, setLoaded] = useState({ recent: false, active: false, pending: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cursor = useRef<QueryDocumentSnapshot | null>(null), historyLock = useRef(false), generation = useRef(0);

  useEffect(() => {
    generation.current += 1;
    setRecent([]); setHistory([]); setActive([]); setPending([]);
    setLoaded({ recent: false, active: false, pending: false }); setErrors({});
    setHasMoreHistory(false); setHasMoreWork({ active: false, pending: false });
    setWorkLimit(WORK_PAGE); cursor.current = null; historyLock.current = false; setHistoryBusy(false);
    if (!enabled || !uid) return;
    return onSnapshot(query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(HISTORY_PAGE)), snap => {
      const rows = snap.docs.map(read);
      setRecent(rows);
      // Keep rows displaced by new orders so the frozen history cursor cannot
      // leave a gap between the live window and the next historical page.
      setHistory(prev => mergeAdminOrders(prev, rows));
      // Freeze the history boundary before the first load-more request.
      if (!cursor.current) { cursor.current = snap.docs.at(-1) || null; setHasMoreHistory(snap.size === HISTORY_PAGE); }
      setLoaded(prev => ({ ...prev, recent: true })); setErrors(prev => ({ ...prev, recent: "" }));
    }, () => {
      setLoaded(prev => ({ ...prev, recent: true }));
      setErrors(prev => ({ ...prev, recent: "No pudimos cargar el historial reciente. Recarga para reintentar." }));
    });
  }, [uid, enabled]);

  useEffect(() => {
    if (!enabled || !uid) return;
    let disposed = false;
    const subscribe = (kind: "active" | "pending") => onSnapshot(query(collection(db, "orders"),
      kind === "active" ? where("status", "in", [0, 1, 2, 3]) : where("paymentStatus", "==", "pending"),
      limit(workLimit + 1)), snap => {
        (kind === "active" ? setActive : setPending)(snap.docs.slice(0, workLimit).map(read));
        setHasMoreWork(prev => ({ ...prev, [kind]: snap.size > workLimit }));
        setLoaded(prev => ({ ...prev, [kind]: true })); setErrors(prev => ({ ...prev, [kind]: "" }));
        // An old order that becomes delivered/paid leaves these queries. Read
        // its final state so an already-loaded history row cannot revive it.
        for (const change of snap.docChanges()) if (change.type === "removed") {
          void getDoc(change.doc.ref).then(current => {
            if (disposed) return;
            setHistory(prev => current.exists() ? mergeAdminOrders(prev, [read(current)]) : prev.filter(order => order.id !== change.doc.id));
          }).catch(() => {
            if (!disposed) setErrors(prev => ({ ...prev, [kind]: "Un pedido cambió pero falta actualizar su estado. Recarga antes de actuar sobre él." }));
          });
        }
      }, () => {
        setLoaded(prev => ({ ...prev, [kind]: true }));
        setErrors(prev => ({ ...prev, [kind]: "No pudimos comprobar todos los pedidos pendientes. No uses esta lista como total completo; recarga para reintentar." }));
      });
    const offActive = subscribe("active"), offPending = subscribe("pending");
    return () => { disposed = true; offActive(); offPending(); };
  }, [uid, enabled, workLimit]);

  const loadHistory = useCallback(async () => {
    if (!enabled || !uid || !cursor.current || !hasMoreHistory || historyLock.current) return;
    historyLock.current = true; setHistoryBusy(true); const token = generation.current;
    try {
      const snap = await getDocs(query(collection(db, "orders"), orderBy("createdAt", "desc"), startAfter(cursor.current), limit(HISTORY_PAGE)));
      if (token !== generation.current) return;
      setHistory(prev => mergeAdminOrders(snap.docs.map(read), prev));
      cursor.current = snap.docs.at(-1) || cursor.current; setHasMoreHistory(snap.size === HISTORY_PAGE);
      setErrors(prev => ({ ...prev, history: "" }));
    } catch {
      if (token === generation.current) setErrors(prev => ({ ...prev, history: "No pudimos cargar más historial. Puedes volver a intentarlo." }));
    } finally { if (token === generation.current) { historyLock.current = false; setHistoryBusy(false); } }
  }, [enabled, uid, hasMoreHistory]);

  const orders = useMemo(() => mergeAdminOrders(history, recent, active, pending), [history, recent, active, pending]);
  return {
    orders, ready: !enabled || (loaded.recent && loaded.active && loaded.pending),
    error: Object.values(errors).filter(Boolean).join(" "),
    incompleteWork: hasMoreWork.active || hasMoreWork.pending,
    loadMoreWork: () => setWorkLimit(value => value + WORK_PAGE),
    hasMoreHistory, historyBusy, loadHistory,
  };
}
