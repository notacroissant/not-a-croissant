"use client";
import { useCallback, useEffect, useRef } from "react";

/** Synchronous close guard; an old unmounted operation cannot unlock a new sheet. */
export function useDialogBusy(onBusyChange?: (busy: boolean) => void) {
  const callback = useRef(onBusyChange), mounted = useRef(true), operations = useRef(new Set<string>());
  useEffect(() => { callback.current = onBusyChange; }, [onBusyChange]);
  useEffect(() => {
    const activeOperations = operations.current;
    mounted.current = true;
    return () => { mounted.current = false; activeOperations.clear(); callback.current?.(false); };
  }, []);
  return useCallback((operation: string, busy: boolean) => {
    if (!mounted.current) return;
    if (busy) operations.current.add(operation); else operations.current.delete(operation);
    callback.current?.(operations.current.size > 0);
  }, []);
}
