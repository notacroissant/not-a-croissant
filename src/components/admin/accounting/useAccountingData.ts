"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { AccountingData } from "@/lib/accounting";
import type { Mutation } from "./workspaceTypes";

/** Owns the shared read/write lock and idempotent mutation retry lifecycle. */
export function useAccountingData(
  demoData?: AccountingData,
  costsOnly = false,
) {
  const { user } = useAuth();
  const [data, setData] = useState<AccountingData | null>(demoData || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const attempt = useRef<{ serialized: string; id: string } | null>(null);
  const api = useCallback(
    async (body?: Record<string, unknown>) => {
      if (!user) throw new Error("Inicia sesión para ver la contabilidad.");
      const res = await fetch("/api/admin/accounting", {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const result = await res.json();
      if (!res.ok)
        throw new Error(result.error || "No se pudo completar la operación.");
      return result;
    },
    [user],
  );
  const load = useCallback(
    async (sync = false) => {
      if (demoData || lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        const next: AccountingData = await api(
          sync ? { action: "sync" } : undefined,
        );
        setData(next);
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo actualizar.");
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [api, demoData],
  );
  useEffect(() => {
    if (user && !demoData) void load();
  }, [user, load, demoData]);
  const initialized = !!data?.config.lastSyncAt;
  useEffect(() => {
    if (!initialized || demoData || costsOnly) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 120_000);
    return () => clearInterval(timer);
  }, [initialized, load, demoData, costsOnly]);
  const run: Mutation = async (body, onSaved) => {
    if (demoData) {
      setError(
        "Esta vista usa datos ficticios. Registra movimientos desde tu panel privado.",
      );
      return false;
    }
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const serialized = JSON.stringify(body);
    if (attempt.current?.serialized !== serialized)
      attempt.current = { serialized, id: crypto.randomUUID() };
    try {
      const saved = await api({ ...body, requestId: attempt.current.id });
      attempt.current = null;
      setNotice(
        body.action === "review-issues"
          ? (body.reviewed ? "Revisión guardada. Los movimientos del libro siguen igual." : "El aviso volvió a pendientes.")
          : body.action === "balance-reference"
          ? "Referencia guardada. Los movimientos del libro siguen igual."
          : body.action === "correct-invoice"
          ? "Borrador de corrección preparado. Revisa los datos antes de guardarlo."
          : saved.preservedCostLinks !== undefined
            ? `Factura corregida. Se conservaron ${saved.preservedCostLinks} vínculos de costos.${saved.costLinksToReview ? ` Revisa ${saved.costLinksToReview} vínculos de ingredientes o envases que cambiaron.` : ""}`
            : "Guardado en el libro.",
      );
      try {
        const next: AccountingData = await api();
        setData(next);
        onSaved?.(next, saved.id);
      } catch {
        setError(
          body.action === "review-issues" ? "Revisión guardada. Actualiza el libro para verla." :
          body.action === "balance-reference" ? "Referencia guardada. Actualiza los registros para verla." :
          "El movimiento se guardó. Pulsa Actualizar para leer el saldo más reciente.",
        );
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { data, busy, error, notice, initialized, load, run, setError };
}
