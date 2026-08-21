"use client";

import { useEffect, useState } from "react";
import type { AuditRow } from "@/app/api/admin/audit/route";
import Icon, { IconLabel } from "@/components/ui/Icon";

export interface AuditActions {
  /**
   * Newest first. `onlyFlagged` asks the API for the entries marked for review.
   * THROWS on failure — the screen must show the error, never an empty "✓".
   */
  list: (onlyFlagged: boolean) => Promise<{ entries: AuditRow[]; truncated: boolean }>;
}

/** Short "when" for a log line: the time today, day + time before that. */
function whenLabel(ms: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const time = d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `hoy ${time}`;
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  if (d.toDateString() === yesterday.toDateString()) return `ayer ${time}`;
  return `${d.toLocaleDateString("es-AR", { day: "numeric", month: "short" })} · ${time}`;
}

export default function RegistroTab({ actions }: { actions: AuditActions }) {
  const [entries, setEntries] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  // Bump to re-run the effect ("Reintentar" after a failure).
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const { entries: list, truncated: trunc } = await actions.list(onlyFlagged);
        if (!alive) return;
        setEntries(list);
        setTruncated(trunc);
      } catch (e) {
        if (!alive) return;
        // An audit screen must NEVER pass off a failed load as "all clean".
        setEntries([]);
        setError((e as Error).message || "No pudimos cargar el registro.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyFlagged, attempt]);

  return (
    <>
      <div style={{ display: "flex", gap: 6, flex: "none" }}>
        <FilterChip active={!onlyFlagged} onClick={() => setOnlyFlagged(false)} label="Todo" />
        <FilterChip active={onlyFlagged} onClick={() => setOnlyFlagged(true)} label={<IconLabel name="alert" size={12}>Solo lo sensible</IconLabel>} />
      </div>

      {loading ? (
        <div style={{ display: "grid", placeItems: "center", padding: 24 }}><div className="spinner" /></div>
      ) : error ? (
        <div className="card" style={{ padding: "14px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, color: "var(--terracotta)", marginBottom: 4 }}><IconLabel name="alert" size={13}>No pudimos cargar el registro</IconLabel></div>
          <div style={{ color: "rgb(var(--ink-rgb) / .7)" }}>{error}</div>
          <button onClick={() => setAttempt((a) => a + 1)} className="btn" style={{ marginTop: 10, padding: "8px 16px", fontSize: 12.5, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", fontWeight: 700 }}>
            Reintentar
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div style={{ textAlign: "center", color: "rgb(var(--ink-rgb) / .55)", fontSize: 13, padding: 24, lineHeight: 1.5 }}>
          {onlyFlagged ? "No hay acciones sensibles registradas. ✓" : "Todavía no hay actividad registrada."}
        </div>
      ) : (
        <>
        {truncated && (
          <div style={{ fontSize: 11.5, color: "rgb(var(--ink-rgb) / .55)", flex: "none", lineHeight: 1.4 }}>
            Mostrando la actividad más reciente — puede haber entradas más viejas que no aparecen aquí.
          </div>
        )}
        {entries.map((e) => (
          <div
            key={e.id}
            className="card"
            style={{
              padding: "11px 14px",
              flex: "none",
              borderLeft: e.flagged ? "4px solid var(--terracotta)" : undefined,
              background: e.flagged ? "rgb(var(--accent-rgb) / .07)" : undefined,
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.4 }}>
              {e.flagged && <Icon name="alert" size={12} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} />}{e.summary || e.action}
            </div>
            <div style={{ fontSize: 11, color: "rgb(var(--ink-rgb) / .55)", marginTop: 4, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>
                {e.actorEmail || "—"}
              </span>
              <span>·</span>
              <span>{whenLabel(e.createdAt)}</span>
              {e.action && (
                <span style={{ background: "var(--cream-alt)", color: "rgb(var(--ink-rgb) / .6)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 6px", borderRadius: 999 }}>
                  {e.action}
                </span>
              )}
            </div>
          </div>
        ))}
        </>
      )}
    </>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        flex: "none",
        padding: "6px 13px",
        borderRadius: 999,
        fontSize: 11.5,
        fontWeight: 700,
        background: active ? "var(--ink)" : "#fff",
        color: active ? "var(--cream)" : "rgb(var(--ink-rgb) / .6)",
        border: "1px solid var(--line)",
      }}
    >
      {label}
    </button>
  );
}
