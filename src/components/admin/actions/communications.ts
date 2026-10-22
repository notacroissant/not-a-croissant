import type { CorreosActions } from "../CorreosTab";
import type { TextActions } from "../TextosTab";
import type { GetAdminToken } from "./types";

export function createCommunicationActions(getToken: GetAdminToken) {
  async function sendBroadcast(
    subject: string,
    message: string,
  ): Promise<{ sent: number; total: number } | null> {
    const token = await getToken();
    if (!token) return null;
    const res = await fetch("/api/admin/broadcast", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ subject, message }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return { sent: Number(data.sent) || 0, total: Number(data.total) || 0 };
  }

  /** Invitations by email — the only path for someone with no account yet. */
  // Los correos automáticos: cuáles salen y a quién van los avisos internos.
  // Igual que los textos, pasa por la API: `config` no se escribe desde el
  // navegador, y además esto es sólo de admin (apagar un correo decide si un
  // cliente que pagó recibe algo).
  const correosActions: CorreosActions = {
    list: async () => {
      const token = await getToken();
      if (!token)
        throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/emails", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "No se pudieron cargar los correos.",
        );
      return {
        apagados: data.apagados ?? [],
        avisosInternos: data.avisosInternos ?? [],
      };
    },
    save: async (cambios) => {
      const token = await getToken();
      if (!token)
        return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(cambios),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudieron guardar los correos.";
    },
    preview: async (correo, idioma) => {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(
        `/api/admin/emails/preview?correo=${encodeURIComponent(correo)}&idioma=${encodeURIComponent(idioma)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return data && typeof data.html === "string"
        ? { asunto: String(data.asunto ?? ""), html: data.html }
        : null;
    },
  };

  // Los textos de la página. Guardar y restaurar pasan por la API porque la
  // colección `config` es de escritura sólo desde el servidor (firestore.rules).
  const textActions: TextActions = {
    list: async () => {
      const token = await getToken();
      if (!token)
        throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/texts", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "No se pudieron cargar los textos.",
        );
      return data.overrides ?? {};
    },
    save: async (changes) => {
      const token = await getToken();
      if (!token)
        return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/texts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ changes }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudieron guardar los textos.";
    },
    reset: async () => {
      const token = await getToken();
      if (!token)
        return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/texts", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudieron restaurar los textos.";
    },
  };

  return { sendBroadcast, correosActions, textActions };
}
