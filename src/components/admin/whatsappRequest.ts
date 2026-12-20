/** Bound the whole request, including auth and reading the response body.
 * A late token must never start a write after the UI has reported a timeout. */
export async function whatsappRequest<T>(
  run: (signal: AbortSignal) => Promise<T>,
  { write = false, parent, timeout = write ? 25000 : 12000 }: { write?: boolean; parent?: AbortSignal; timeout?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (parent?.aborted) throw new Error("Solicitud cancelada.");
  parent?.addEventListener("abort", cancel, { once: true });
  const deadline = setTimeout(cancel, timeout);
  try {
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new Error(write
        ? "No se pudo confirmar la operación. Revisa el historial antes de repetirla."
        : "La conexión tardó demasiado. Vuelve a intentarlo.")), { once: true });
    });
    return await Promise.race([aborted, run(controller.signal)]);
  } finally {
    clearTimeout(deadline);
    parent?.removeEventListener("abort", cancel);
  }
}

export function whatsappApi(getToken: () => Promise<string | null | undefined>, path: string, body?: unknown, parent?: AbortSignal) {
  return whatsappRequest(async signal => {
    const token = await getToken();
    signal.throwIfAborted();
    if (!token) throw new Error("Vuelve a iniciar sesión.");
    const response = await fetch(path, {
      method: body ? "POST" : "GET", cache: "no-store", signal,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "No se pudo completar la operación de WhatsApp.");
    return result;
  }, { write: !!body, parent });
}
