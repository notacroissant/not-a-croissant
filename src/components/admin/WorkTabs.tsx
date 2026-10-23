"use client";
import { useId, useState, type ReactNode } from "react";
import styles from "./workspaceTools.module.css";

/** Mount each task when first opened, then preserve its unsaved form on switches. */
export default function WorkTabs({ label, items, initial, disabled = false, activeKey, onSelect, compact = false }: {
  label: string;
  items: { key: string; label: string; shortLabel?: string; content: ReactNode }[];
  initial?: string;
  disabled?: boolean;
  compact?: boolean;
  activeKey?: string;
  onSelect?: (key: string) => void;
}) {
  const id = useId();
  const first = items.find(i => i.key === (activeKey ?? initial))?.key ?? items[0].key;
  const [localActive, setActive] = useState(first);
  const active = activeKey ?? localActive;
  const [visited, setVisited] = useState(() => new Set([first]));
  function pick(key: string) { onSelect?.(key); setActive(key); setVisited(previous => new Set([...previous, key])); }
  return <div className={`${styles.tasks}${compact ? ` ${styles.compactTabs}` : ""}`}>
    <div className={styles.tabs} role="tablist" aria-label={label}>
      {items.map((item, index) => <button key={item.key} type="button" disabled={disabled} role="tab" aria-label={item.label} id={`${id}-tab-${item.key}`} aria-selected={active === item.key} aria-controls={`${id}-panel-${item.key}`} tabIndex={active === item.key ? 0 : -1} onClick={() => pick(item.key)} onKeyDown={e => {
        if (disabled) return;
        const target = e.key === "ArrowRight" ? (index + 1) % items.length : e.key === "ArrowLeft" ? (index - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
        if (target < 0) return;
        e.preventDefault(); pick(items[target].key);
        document.getElementById(`${id}-tab-${items[target].key}`)?.focus();
      }}>{compact ? item.shortLabel ?? item.label : item.label}</button>)}
    </div>
    {items.map(item => <div key={item.key} id={`${id}-panel-${item.key}`} role="tabpanel" aria-labelledby={`${id}-tab-${item.key}`} hidden={active !== item.key} className={styles.panel}>{(active === item.key || visited.has(item.key)) ? item.content : null}</div>)}
  </div>;
}

