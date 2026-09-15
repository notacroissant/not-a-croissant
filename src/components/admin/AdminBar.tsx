"use client";

import Icon, { type IconName } from "@/components/ui/Icon";

/**
 * The admin panel's bottom bar.
 *
 * The panel is run one-handed from a phone in a bakery, so the sections live
 * where the thumb already is instead of costing a row of screen at the top all
 * day. It's the same shape as the customer tab bar on purpose — one thing to
 * learn, not two — and the customer bar is hidden on this route so there's only
 * ever one.
 *
 * Cada botón es un GRUPO, y sus secciones salen en la fila de pastillas de
 * arriba. Antes había un botón "Más" que abría una lista con seis cosas
 * dentro: "Más" no dice qué hay detrás, y ahí acabaron mezclados los clientes
 * —que se abren cuando alguien llama— con el registro de actividad, que se
 * mira una vez al año. Ahora cada grupo se llama por lo que guarda.
 */

export interface AdminNavGroup<S extends string> {
  key: string;
  label: string;
  icon: IconName;
  sections: { key: S; label: string }[];
}

export default function AdminBar<S extends string>({
  nav,
  activeGroup,
  badgeOf,
  onPick,
}: {
  nav: AdminNavGroup<S>[];
  activeGroup: string;
  /** How many things in this group need you (orders to coordinate, Zelle to check). */
  badgeOf: (groupKey: string) => number;
  onPick: (section: S) => void;
}) {
  return (
    <nav className="admin-bar" aria-label="Secciones del panel">
      {nav.map((g) => {
        const on = activeGroup === g.key;
        const badge = badgeOf(g.key);
        return (
          <button
            key={g.key}
            // Ancla del recorrido de bienvenida (ver PanelTour).
            data-tour={g.key}
            onClick={() => { if (!on) onPick(g.sections[0].key); }}
            className={`admin-bar-item${on ? " is-on" : ""}`}
            aria-current={on ? "page" : undefined}
          >
            <span className="admin-bar-glyph">
              <Icon name={g.icon} size={21} />
              {badge > 0 && (
                <span className="admin-bar-dot" aria-label={`${badge} pendientes`}>
                  {badge > 9 ? "9+" : badge}
                </span>
              )}
            </span>
            {g.label}
          </button>
        );
      })}
    </nav>
  );
}

/** All destinations remain visible on a tablet in landscape or a computer. */
export function AdminSidebar<S extends string>({ nav, section, badgeOf, onPick }: {
  nav: AdminNavGroup<S>[];
  section: S;
  badgeOf: (section: S) => number;
  onPick: (section: S) => void;
}) {
  return <aside className="admin-sidebar"><strong className="admin-sidebar-brand">NOT. <span>Panel</span></strong>
    <nav aria-label="Menú completo del panel">{nav.map(group => <div key={group.key} data-tour={group.key} className="admin-sidebar-group">
      <div><Icon name={group.icon} size={15} />{group.label}</div>
      {group.sections.map(item => <button type="button" key={item.key} aria-current={section === item.key ? "page" : undefined} onClick={() => onPick(item.key)}>
        <span>{item.label}</span>{badgeOf(item.key) > 0 && <b>{badgeOf(item.key)}</b>}
      </button>)}
    </div>)}</nav>
  </aside>;
}

/**
 * Las secciones del grupo abierto, como fila de pastillas.
 *
 * Vive junto a la barra porque es la otra mitad de lo mismo: el grupo se elige
 * abajo y la sección aquí. Con una sola sección no se pinta nada — una fila de
 * una pastilla no es una elección, es ruido.
 */
export function AdminPills<S extends string>({
  sections,
  section,
  badgeOf,
  onPick,
}: {
  sections: { key: S; label: string }[];
  section: S;
  badgeOf: (section: S) => number;
  onPick: (section: S) => void;
}) {
  if (sections.length < 2) return null;
  return (
    <nav className="admin-pills" aria-label="Secciones de este grupo" style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: "0 20px 12px", background: "var(--cream-alt)", borderRadius: 18, padding: 4, flex: "none" }}>
      {sections.map((s) => {
        const b = badgeOf(s.key);
        const on = section === s.key;
        return (
          <button
            key={s.key}
            onClick={() => onPick(s.key)}
            className="btn"
            aria-current={on ? "page" : undefined}
            style={{
              flex: "1 1 auto",
              // 40px de alto: es lo que hace falta para acertarle con el pulgar
              // sin mirar, que es como se usa esto.
              minHeight: 44,
              padding: "10px 14px",
              fontSize: 12.5,
              fontWeight: 700,
              borderRadius: 999,
              background: on ? "#fff" : "transparent",
              color: on ? "var(--terracotta)" : "var(--text-faint)",
              boxShadow: on ? "var(--card-shadow)" : "none",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            {s.label}
            {b ? (
              <span style={{ background: "var(--terracotta)", color: "#fff", borderRadius: 999, fontSize: 10, fontWeight: 700, minWidth: 15, height: 15, padding: "0 5px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{b}</span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
