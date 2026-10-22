import type { TeamRole } from "../EquipoTab";
import type { DeleteAccountActions } from "../DeleteAccountBlock";
import type { TeamMember, DeletableUser } from "@/app/api/admin/team/route";
import type { AuditRow } from "@/app/api/admin/audit/route";
import type { InviteRow } from "@/app/api/admin/invites/route";
import type { GetAdminToken } from "./types";

export function createTeamActions(getToken: GetAdminToken) {
  // Team (roles) + audit log. Both are admin-only reads; the role change returns
  // the API's own Spanish message so the panel can show exactly why it refused.
  // On failure these THROW (with the API's Spanish message when there is one):
  // an error must never render as "empty team" / "clean audit log ✓".
  async function listTeam(
    q?: string,
  ): Promise<{ team: TeamMember[]; results: TeamMember[] }> {
    const token = await getToken();
    if (!token)
      throw new Error("No pudimos verificar tu sesión. Recarga la página.");
    const url = q
      ? `/api/admin/team?q=${encodeURIComponent(q)}`
      : "/api/admin/team";
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new Error(
        typeof data.error === "string" && data.error
          ? data.error
          : "No se pudo cargar el equipo.",
      );
    return {
      team: (data.team ?? []) as TeamMember[],
      results: (data.results ?? []) as TeamMember[],
    };
  }
  async function setTeamRole(
    uid: string,
    role: TeamRole,
  ): Promise<string | null> {
    const token = await getToken();
    if (!token)
      return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
    const res = await fetch("/api/admin/team", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ uid, role }),
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return typeof data.error === "string" && data.error
      ? data.error
      : "No se pudo cambiar el rol.";
  }
  const inviteActions = {
    list: async () => {
      const token = await getToken();
      if (!token)
        throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/invites", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "No se pudieron cargar las invitaciones.",
        );
      return (data.invites ?? []) as InviteRow[];
    },
    send: async (
      email: string,
      role: TeamRole,
      locale: "es" | "en",
    ): Promise<string | null> => {
      const token = await getToken();
      if (!token)
        return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email, role, locale }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        // Resend can be unconfigured (dev, unverified domain) — say so instead of
        // leaving the owner waiting for an email that never left.
        return data.emailSent === false
          ? "La invitación quedó creada, pero el email no salió (revisa la configuración de Resend)."
          : null;
      }
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudo enviar la invitación.";
    },
    revoke: async (inviteToken: string) => {
      const token = await getToken();
      if (!token) return false;
      const res = await fetch(
        `/api/admin/invites?token=${encodeURIComponent(inviteToken)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      return res.ok;
    },
  };
  // Looking up + deleting an account. Shared by Equipo and by the customer
  // cards, so both sides ask the same server the same question.
  const accountActions: DeleteAccountActions = {
    // THROWS on failure: a lookup that quietly failed must never render as a
    // deletable account (same discipline as listTeam / listAudit).
    inspect: async (uid: string) => {
      const token = await getToken();
      if (!token)
        throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch(
        `/api/admin/team?uid=${encodeURIComponent(uid)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "No pudimos revisar esta cuenta.");
      return data as DeletableUser;
    },
    remove: async (uid: string) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch(
        `/api/admin/team?uid=${encodeURIComponent(uid)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return data.error || "No se pudo borrar la cuenta.";
      return null;
    },
  };
  const teamActions = {
    list: listTeam,
    setRole: setTeamRole,
    account: accountActions,
    invites: inviteActions,
  };

  async function listAudit(
    onlyFlagged: boolean,
  ): Promise<{ entries: AuditRow[]; truncated: boolean }> {
    const token = await getToken();
    if (!token)
      throw new Error("No pudimos verificar tu sesión. Recarga la página.");
    const res = await fetch(
      `/api/admin/audit?limit=150${onlyFlagged ? "&flagged=1" : ""}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new Error(
        typeof data.error === "string" && data.error
          ? data.error
          : "No se pudo cargar el registro.",
      );
    return {
      entries: (data.entries ?? []) as AuditRow[],
      truncated: data.truncated === true,
    };
  }
  const auditActions = { list: listAudit };

  return { teamActions, accountActions, auditActions };
}
