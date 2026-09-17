"use client";

import Image from "next/image";
import Link from "next/link";
import Icon, { type IconName } from "@/components/ui/Icon";

/** Mobile groups and desktop destinations share the same navigation model. */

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
  return <aside className="admin-sidebar"><Link href="/app" className="admin-sidebar-brand" aria-label="NOT · Ver tienda"><Image src="/logo-wordmark-cream.png" alt="Not a Croissant" width={144} height={48} /><span>Espacio de trabajo</span></Link>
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
    <nav className="admin-pills" aria-label="Secciones de este grupo">
      {sections.map((s) => {
        const b = badgeOf(s.key);
        const on = section === s.key;
        return (
          <button
            key={s.key}
            onClick={() => onPick(s.key)}
            className="btn"
            aria-current={on ? "page" : undefined}

          >
            {s.label}
            {b ? (
              <span className="admin-pill-count">{b}</span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
