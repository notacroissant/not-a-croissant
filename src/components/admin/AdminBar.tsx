"use client";

import { useEffect, useId, useState } from "react";
import type { NavItem } from "@/lib/panelNav";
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
  sections: NavItem<S>[];
}

type Navigation<S extends string> = {
  nav: AdminNavGroup<S>[];
  section: S;
  hash?: string;
  onPick: (section: S, hash?: string) => void;
  badgeOf: (section: S) => number;
};
const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const synonyms: Record<string, string> = {
  pagos: "dinero deudas facturas zelle", produccion: "preparar horno producción",
  disponibilidad: "horarios disponibilidad cerrar abrir tienda reparto", costos: "ingredientes envases",
  saldos: "caja saldo", rentabilidad: "ganancia margen", finanzas: "contabilidad",
  email: "marketing email boletín", automaticos: "automatizaciones carrito semanal avisos",
  negocio: "métodos de pago zelle", recompra: "fidelización recurrentes", analitica: "métricas visitas",
};

function MenuGroups<S extends string>({ nav, section, hash, badgeOf, onPick, mobile = false }: Navigation<S> & { mobile?: boolean }) {
  const [query, setQuery] = useState("");
  const active = nav.find(group => group.sections.some(s => s.key === section))?.key;
  const [expanded, setExpanded] = useState<string | null>(active ?? null);
  const id = useId();
  useEffect(() => { setExpanded(active ?? null); }, [active, section, hash]);
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const groups = nav.flatMap(group => {
    if (mobile && group.key === "hoy") return [];
    const items = group.sections.flatMap(item => {
      const links = item.links ?? [];
      const selected = section === item.key;
      return [
        { key: item.key, label: item.label, hash: "", current: selected && !links.some(l => l.hash === hash), count: badgeOf(item.key) },
        ...links.map(l => ({ ...l, key: item.key, current: selected && hash === l.hash, count: 0 })),
      ];
    });
    const results = items.filter(item => {
      const label = normalize([group.label, item.label, synonyms[item.hash || item.key]].join(" "));
      return terms.every(term => label.includes(term));
    });
    if (!results.length) return [];
    const single = items.length === 1;
    const open = !!terms.length || expanded === group.key;
    const count = results.reduce((sum, item) => sum + item.count, 0);
    const pick = (item: typeof items[number]) => item.hash ? onPick(item.key, item.hash) : onPick(item.key);
    return [<div key={group.key} data-tour={group.key} className={styles.group} data-active={active === group.key}>
      {terms.length ? <h3>{group.label}</h3> : <button type="button" className={styles.groupTrigger}
        aria-current={single && active === group.key ? "page" : undefined}
        aria-expanded={single ? undefined : open} aria-controls={single ? undefined : id + group.key}
        onClick={() => single ? pick(items[0]) : setExpanded(open ? null : group.key)}>
        <span><Icon name={group.icon} size={18} />{group.label}</span>
        <span>{count > 0 && <b>{count}</b>}{!single && <Icon name={open ? "chevronDown" : "chevronRight"} size={16} />}</span>
      </button>}
      {(!single || !!terms.length) && <div className={styles.groupChildren} id={id + group.key} hidden={!open}>
        {open && results.map(item => <button type="button" className={styles.destination} key={item.key + ":" + item.hash}
          aria-current={item.current ? "page" : undefined} onClick={() => pick(item)}>
          <span>{item.label}</span>{item.count > 0 && <b>{item.count}</b>}
        </button>)}
      </div>}
    </div>];
  });
  return <>
    {mobile && <label className={styles.find}><Icon name="search" size={18} />
      <input type="search" aria-label="Buscar sección" placeholder="Buscar sección…" value={query} onChange={e => setQuery(e.target.value)} />
    </label>}
    <nav className={mobile ? styles.menu : undefined} aria-label={mobile ? "Todas las secciones" : "Menú completo del panel"}>
      {groups.length ? groups : <p role="status">No hay secciones con ese nombre.</p>}
    </nav>
  </>;
}

export default function AdminBar<S extends string>({ nav, shortcuts, badgeOf, onPick, section, hash }: Navigation<S> & {
  shortcuts: { key: S; label: string; icon: IconName }[];
}) {
  const [open, setOpen] = useState(false);
  const hiddenSections = nav.flatMap(g => g.sections).filter(s => !shortcuts.some(item => item.key === s.key));
  const hasMore = hiddenSections.length > 0;
  const moreActive = !shortcuts.some(item => item.key === section);
  const moreCount = hiddenSections.reduce((sum, item) => sum + badgeOf(item.key), 0);
  return <>
    <nav className={`admin-bar ${styles.mobile}`} aria-label="Secciones del panel">
      {shortcuts.map(item => <button type="button" key={item.key} data-tour={item.key} className={`admin-bar-item ${styles.shortcut}${section === item.key ? " is-on" : ""}`} aria-current={section === item.key ? "page" : undefined} onClick={() => { if (section !== item.key) onPick(item.key); }}>
        <span className="admin-bar-glyph"><Icon name={item.icon} size={21} />{badgeOf(item.key) > 0 && <span className="admin-bar-dot" aria-label={`${badgeOf(item.key)} pendientes`}>{badgeOf(item.key) > 9 ? "9+" : badgeOf(item.key)}</span>}</span>
        {item.label}
      </button>)}
      {hasMore && <button type="button" data-tour="mas" className={`admin-bar-item ${styles.shortcut}${moreActive ? " is-on" : ""}`} aria-label="Menú de secciones" aria-expanded={open} onClick={() => setOpen(true)}><span className="admin-bar-glyph"><Icon name="menu" size={21} />{moreCount > 0 && <span className="admin-bar-dot" aria-label={`${moreCount} pendientes en otras secciones`}>{moreCount > 9 ? "9+" : moreCount}</span>}</span>Menú</button>}
    </nav>
    <Sheet open={open} onClose={() => setOpen(false)} title="Menú">
      {open && <MenuGroups mobile nav={nav} hash={hash} section={section} badgeOf={badgeOf} onPick={(key, anchor) => {
        setOpen(false);
        if (anchor) onPick(key, anchor);
        else onPick(key);
      }} />}
    </Sheet>
  </>;
}

export function AdminSidebar<S extends string>(props: Navigation<S>) {
  return <aside className="admin-sidebar">
    <Link href="/app" className="admin-sidebar-brand" aria-label="NOT · Ver tienda">
      <Image src="/logo-wordmark-cream.png" alt="Not a Croissant" width={144} height={48} /><span>Espacio de trabajo</span>
    </Link>
    <MenuGroups {...props} />
  </aside>;
}
