"use client";

import { useEffect, useState } from "react";
import HelpTip from "@/components/ui/HelpTip";
import type { TeamMember } from "@/app/api/admin/team/route";

export type TeamRole = TeamMember["role"];

export interface TeamActions {
  /** Lists admins + drivers; with a search term, also returns matching users. */
  list: (q?: string) => Promise<{ team: TeamMember[]; results: TeamMember[] }>;
  /** Returns null on success, or the (Spanish) error the API sent back. */
  setRole: (uid: string, role: TeamRole) => Promise<string | null>;
}

const ROLE_LABEL: Record<TeamRole, string> = {
  customer: "Cliente",
  driver: "Repartidor",
  admin: "Admin",
};

const ROLE_COLOR: Record<TeamRole, string> = {
  customer: "rgba(59,10,10,.35)",
  driver: "var(--gold)",
  admin: "var(--terracotta)",
};

const ROLES: TeamRole[] = ["customer", "driver", "admin"];

function who(m: TeamMember): string {
  return m.email || m.name || "esta persona";
}

/**
 * The confirm() text before a role change — spelled out in terms of what the
 * person will be able to see and do, not in terms of a "role".
 */
function confirmText(m: TeamMember, to: TeamRole): string {
  const name = who(m);
  const tail = "\n\nEste cambio queda registrado a tu nombre en el Registro de actividad.";
  if (to === "admin") {
    return `¿Hacer ADMIN a ${name}?\n\nVa a poder ver y cambiar todo: pedidos, pagos, precios, cupones y clientes.${tail}`;
  }
  if (to === "driver") {
    return `¿Hacer REPARTIDOR a ${name}?\n\nVa a ver los pedidos que tiene que entregar y las direcciones, pero no los pagos ni los precios.${tail}`;
  }
  if (m.role === "admin") {
    return `¿Sacarle el acceso de admin a ${name}?\n\nVuelve a ser cliente común: pierde el panel, los pagos y los precios.${tail}`;
  }
  return `¿Sacarle el acceso de repartidor a ${name}?\n\nVuelve a ser cliente común: deja de ver los pedidos a entregar.${tail}`;
}

/**
 * An `envLocked` email lives in ADMIN_EMAILS / DRIVER_EMAILS, so /api/ensure-admin
 * re-applies that role on every sign-in. Both lists make "Cliente" impossible —
 * that's the one option we can disable with certainty. We deliberately leave the
 * rest enabled (someone in DRIVER_EMAILS who was promoted to admin CAN go back to
 * repartidor) and let the API answer with its own explanation.
 */
function optionBlocked(m: TeamMember, role: TeamRole): boolean {
  return m.envLocked && role === "customer";
}

const LOCK_HELP =
  "Este email está escrito a mano en la configuración del servidor (las variables ADMIN_EMAILS / DRIVER_EMAILS en Vercel). Es la lista de emergencia: cada vez que esa persona inicia sesión, el servidor le vuelve a poner ese rol. Para sacarle el acceso de verdad hay que editar la variable en Vercel; desde acá no alcanza.";

export default function EquipoTab({ actions, meUid }: { actions: TeamActions; meUid: string }) {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [results, setResults] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [busyUid, setBusyUid] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  // A failed LOAD is its own state: it must never render as "you're the only
  // one on the team" (which, on a 200, is impossible — the viewer is an admin).
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Bumped on every attempt so the <select> is re-rendered back to the real role
  // when the confirm() is cancelled (nothing else changes state in that path).
  const [, setTick] = useState(0);

  const reload = async (term: string) => {
    const data = await actions.list(term.trim() || undefined);
    setTeam(data.team);
    setResults(data.results);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError("");
    void (async () => {
      try {
        const data = await actions.list(undefined);
        if (!alive) return;
        setTeam(data.team);
        setResults(data.results);
      } catch (e) {
        if (alive) setLoadError((e as Error).message || "No se pudo cargar el equipo.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Debounced email search — the API does prefix + exact match on `email`.
  // `alive` also discards a SLOW response from an older term, so it can't
  // overwrite the results of what's currently typed.
  useEffect(() => {
    const term = q.trim();
    setError("");
    setDone("");
    if (!term) {
      setResults([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const data = await actions.list(term);
        if (!alive) return;
        setTeam(data.team);
        setResults(data.results);
      } catch (e) {
        if (alive) setError((e as Error).message || "No se pudo buscar.");
      } finally {
        if (alive) setSearching(false);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  async function changeRole(m: TeamMember, to: TeamRole) {
    setTick((n) => n + 1);
    // Clear stale banners even when the confirm gets cancelled — otherwise an
    // old error keeps pointing at a person you're no longer touching.
    setError("");
    setDone("");
    if (to === m.role) return;
    if (!confirm(confirmText(m, to))) return;
    setBusyUid(m.uid);
    try {
      const err = await actions.setRole(m.uid, to);
      if (err) {
        setError(err);
        return;
      }
      setDone(`${who(m)} ahora es ${ROLE_LABEL[to].toLowerCase()}.`);
      await reload(q).catch(() => {});
    } finally {
      setBusyUid("");
    }
  }

  // Someone already listed above doesn't need to show up twice in the results.
  const teamUids = new Set(team.map((m) => m.uid));
  const extraResults = results.filter((r) => !teamUids.has(r.uid));

  return (
    <>
      {/* Add someone: search by email */}
      <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
          ➕ Sumar a alguien al equipo
          <HelpTip align="left" text="Buscá por email a alguien que ya usó la app (tiene que haber iniciado sesión al menos una vez) y asignale un rol. Si no aparece, pedile que entre a la app con ese email y probá de nuevo." />
        </div>
        <input
          className="field"
          placeholder="Buscar por email…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
        />
        {q.trim() !== "" && (
          searching ? (
            <div style={{ display: "grid", placeItems: "center", padding: 12 }}><div className="spinner" /></div>
          ) : results.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.55)", lineHeight: 1.45 }}>
              No encontramos a nadie con ese email. Tiene que iniciar sesión en la app una vez y después la buscás acá.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {extraResults.length === 0 && (
                <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.55)" }}>Esa persona ya está en el equipo, más abajo.</div>
              )}
              {extraResults.map((m) => (
                <PersonRow key={m.uid} m={m} busy={busyUid === m.uid} isMe={m.uid === meUid} onChange={(to) => changeRole(m, to)} />
              ))}
            </div>
          )
        )}
      </div>

      {error && (
        <div className="card" style={{ padding: "12px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 12.5, color: "var(--terracotta)", lineHeight: 1.45 }}>
          ⚠ {error}
        </div>
      )}
      {done && (
        <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.6)", flex: "none" }}>✓ {done}</div>
      )}

      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none" }}>
        Equipo {team.length > 0 ? `(${team.length})` : ""}
      </div>
      {loading ? (
        <div style={{ display: "grid", placeItems: "center", padding: 20 }}><div className="spinner" /></div>
      ) : loadError ? (
        <div className="card" style={{ padding: "14px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, color: "var(--terracotta)", marginBottom: 4 }}>⚠ No pudimos cargar el equipo</div>
          <div style={{ color: "rgba(59,10,10,.7)" }}>{loadError}</div>
          <button onClick={() => setAttempt((a) => a + 1)} className="btn" style={{ marginTop: 10, padding: "8px 16px", fontSize: 12.5, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", fontWeight: 700 }}>
            Reintentar
          </button>
        </div>
      ) : team.length === 0 ? (
        <div style={{ textAlign: "center", color: "rgba(59,10,10,.55)", fontSize: 13, padding: 20, lineHeight: 1.5 }}>
          Todavía sos la única del equipo. Buscá a alguien por email acá arriba para sumarlo.
        </div>
      ) : (
        <div className="admin-2col">
          {team.map((m) => (
            <PersonRow key={m.uid} m={m} busy={busyUid === m.uid} isMe={m.uid === meUid} onChange={(to) => changeRole(m, to)} card />
          ))}
        </div>
      )}
    </>
  );
}

function PersonRow({ m, busy, isMe = false, onChange, card = false }: {
  m: TeamMember;
  busy: boolean;
  /** The viewer's own row: role select disabled (the API rejects self-changes anyway). */
  isMe?: boolean;
  onChange: (to: TeamRole) => void;
  card?: boolean;
}) {
  const initial = (m.name || m.email || "?").charAt(0).toUpperCase();
  return (
    <div
      className={card ? "card" : undefined}
      style={{
        padding: card ? "12px 14px" : "10px 12px",
        flex: "none",
        display: "flex",
        alignItems: "center",
        gap: 12,
        border: card ? undefined : "1px solid var(--line)",
        borderRadius: card ? undefined : 12,
        opacity: busy ? 0.55 : 1,
      }}
    >
      <div style={{ width: 42, height: 42, borderRadius: "50%", background: ROLE_COLOR[m.role], color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 700, flex: "none" }}>
        {initial}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{m.name || m.email || "Sin nombre"}</span>
          {isMe && (
            <span style={{ background: "var(--ink)", color: "var(--cream)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 7px", borderRadius: 999, flex: "none" }}>
              vos
            </span>
          )}
        </div>
        <div style={{ fontSize: 11, color: "rgba(59,10,10,.55)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {m.email || "—"}
        </div>
        {m.envLocked && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 5 }}>
            <span style={{ background: "var(--cream-alt)", color: "var(--terracotta)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 7px", borderRadius: 999 }}>
              🔒 fijado en el servidor
            </span>
            <HelpTip align="left" text={LOCK_HELP} />
          </div>
        )}
        <div style={{ marginTop: 7, display: "flex", alignItems: "center", gap: 6 }}>
          <select
            className="field"
            value={m.role}
            disabled={busy || isMe}
            onChange={(e) => onChange(e.target.value as TeamRole)}
            aria-label={`Rol de ${m.email || m.name}`}
            style={{ padding: "7px 10px", fontSize: 12.5, fontWeight: 700, maxWidth: 170 }}
          >
            {ROLES.map((r) => (
              <option key={r} value={r} disabled={optionBlocked(m, r)}>
                {ROLE_LABEL[r]}
                {optionBlocked(m, r) ? " (fijado)" : ""}
              </option>
            ))}
          </select>
          {isMe && <HelpTip align="right" text="Tu propio rol lo tiene que cambiar otra admin — así nadie se saca el acceso (ni se lo agranda) a sí misma." />}
        </div>
      </div>
    </div>
  );
}
