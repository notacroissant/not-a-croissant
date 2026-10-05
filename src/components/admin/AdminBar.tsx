"use client";

import { useEffect, useId, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import styles from "./workspaceTools.module.css";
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

export default function AdminBar<S extends string>({ nav, activeGroup, badgeOf, onPick, section }: {
  nav: AdminNavGroup<S>[];
  activeGroup: string;
  badgeOf: (groupKey: string) => number;
  onPick: (section: S) => void;
  section?: S;
}) {
  const [open, setOpen] = useState(false);
  const shortcuts = nav.length > 4 ? nav.slice(0, 3) : nav;
  const hasMore = shortcuts.length < nav.length;
  const moreActive = !shortcuts.some(g => g.key === activeGroup);
  return <>
    <nav className={`admin-bar ${styles.mobile}`} aria-label="Secciones del panel">
      {shortcuts.map(g => <button type="button" key={g.key} data-tour={g.key} className={`admin-bar-item ${styles.shortcut}${activeGroup === g.key ? " is-on" : ""}`} aria-current={activeGroup === g.key ? "page" : undefined} onClick={() => { if (activeGroup !== g.key) onPick(g.sections[0].key); }}>
        <span className="admin-bar-glyph"><Icon name={g.icon} size={21} />{badgeOf(g.key) > 0 && <span className="admin-bar-dot" aria-label={`${badgeOf(g.key)} pendientes`}>{badgeOf(g.key) > 9 ? "9+" : badgeOf(g.key)}</span>}</span>
        {g.key === "pedidos" ? "Pedidos" : g.label}
      </button>)}
      {hasMore && <button type="button" data-tour="mas" className={`admin-bar-item ${styles.shortcut}${moreActive ? " is-on" : ""}`} aria-label="Más secciones" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="dots" size={21} />Más</button>}
    </nav>
    <Sheet open={open} onClose={() => setOpen(false)} title="Todo el panel" subtitle="Elige la tarea que quieres hacer.">
      <nav className={styles.menu} aria-label="Todas las secciones">{nav.map(group => <section key={group.key}><h3><Icon name={group.icon} size={16} />{group.label}</h3>{group.sections.map(item => <button className={styles.destination} type="button" key={item.key} aria-current={section === item.key ? "page" : undefined} onClick={() => { setOpen(false); onPick(item.key); }}><span>{item.label}</span><span aria-hidden="true">→</span></button>)}</section>)}</nav>
    </Sheet>
  </>;
}

/** Show the current work area; expand another group when needed. */
export function AdminSidebar<S extends string>({ nav, section, badgeOf, onPick }: {
  nav: AdminNavGroup<S>[];
  section: S;
  badgeOf: (section: S) => number;
  onPick: (section: S) => void;
}) {
  const active = nav.find(g => g.sections.some(s => s.key === section))?.key ?? nav[0].key;
  const [expanded, setExpanded] = useState<string | null>(active);
  const id = useId();
  useEffect(() => { setExpanded(active); }, [active]);
  return <aside className="admin-sidebar"><Link href="/app" className="admin-sidebar-brand" aria-label="NOT · Ver tienda"><Image src="/logo-wordmark-cream.png" alt="Not a Croissant" width={144} height={48} /><span>Espacio de trabajo</span></Link>
    <nav aria-label="Menú completo del panel">{nav.map(group => {
      const single = group.sections.length === 1;
      const count = group.sections.reduce((sum, item) => sum + badgeOf(item.key), 0);
      return <div key={group.key} data-tour={group.key} className={styles.group}>
        <button type="button" className={styles.groupTrigger} aria-current={single && active === group.key ? "page" : undefined} aria-expanded={single ? undefined : expanded === group.key} aria-controls={single ? undefined : `${id}-${group.key}`} onClick={() => single ? onPick(group.sections[0].key) : setExpanded(expanded === group.key ? null : group.key)}>
          <span><Icon name={group.icon} size={17} />{group.label}</span><span>{count > 0 && <b>{count}</b>} {!single && <span aria-hidden="true">{expanded === group.key ? "−" : "+"}</span>}</span>
        </button>
        {!single && <div id={`${id}-${group.key}`} className={styles.groupChildren} hidden={expanded !== group.key}>{expanded === group.key && group.sections.map(item => <button type="button" key={item.key} aria-current={section === item.key ? "page" : undefined} onClick={() => onPick(item.key)}><span>{item.label}</span>{badgeOf(item.key) > 0 && <b>{badgeOf(item.key)}</b>}</button>)}</div>}
      </div>;
    })}</nav>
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
