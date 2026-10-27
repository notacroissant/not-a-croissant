import { useCallback, useEffect, useRef } from "react";
import type { GetAdminToken } from "../actions/types";

export type EmailRequest = <T>(path: string, options?: { body?: unknown; signal?: AbortSignal }) => Promise<T>;

/** Every request reads the current session. No token is stored in browser storage. */
export function useEmailRequest(getToken: GetAdminToken): EmailRequest {
  const tokenReader = useRef(getToken);
  useEffect(() => { tokenReader.current = getToken; }, [getToken]);
  return useCallback(async <T,>(path: string, options?: { body?: unknown; signal?: AbortSignal }): Promise<T> => {
    const token = await tokenReader.current();
    if (!token) throw new Error("Tu sesión ha caducado. Vuelve a entrar para continuar.");
    const response = await fetch(path, {
      method: options?.body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, ...(options?.body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(options?.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: options?.signal,
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "No pudimos completar la operación. Tus cambios siguen aquí; inténtalo de nuevo.");
    if (!data || typeof data !== "object") throw new Error("La respuesta no se pudo leer. Actualiza para comprobar el estado antes de repetir la operación.");
    return data as T;
  }, []);
}

export function errorMessage(error: unknown, fallback = "No pudimos cargar los datos. Inténtalo de nuevo.") {
  return error instanceof Error ? error.message : fallback;
}
