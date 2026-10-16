"use client";

import { query } from "firebase/firestore";
import { STATUS_LABELS } from "@/lib/catalog";
import { fmtCents } from "@/lib/format";
import { IconLabel } from "@/components/ui/Icon";
import { panelSearch } from "@/lib/panelSearch";
import { type Section } from "@/lib/panelNav";
import type { Order } from "@/lib/types";

export function GlobalSearchResults({
  orders,
  query: rawQ,
  onPickOrder,
  onPickCustomer,
  editor,
  onPickSection,
}: {
  orders: Order[];
  query: string;
  editor: boolean;
  onPickSection: (s: Section, hash?: string) => void;
  onPickOrder: (o: Order) => void;
  onPickCustomer: (nameOrEmail: string) => void;
}) {
  const q = rawQ.trim().toLowerCase();
  const matchedOrders = orders
    .filter(
      (o) =>
        o.orderNum.toLowerCase().includes(q) ||
        (o.customerName || "").toLowerCase().includes(q) ||
        (o.customerEmail || "").toLowerCase().includes(q),
    )
    .slice(0, 5);
  // Distinct customers (by email or name) among the matches.
  const customerKeys = new Map<string, string>();
  for (const o of orders) {
    const label = o.customerName || o.customerEmail;
    if (!label) continue;
    if (
      (o.customerName || "").toLowerCase().includes(q) ||
      (o.customerEmail || "").toLowerCase().includes(q)
    ) {
      const key = (o.customerEmail || o.customerName).toLowerCase();
      if (!customerKeys.has(key)) customerKeys.set(key, label);
      if (customerKeys.size >= 4) break;
    }
  }
  const customers = [...customerKeys.values()];
  const destinations = panelSearch(rawQ, editor);
  const empty = matchedOrders.length === 0 && customers.length === 0 && destinations.length === 0;

  const rowStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    width: "100%",
    textAlign: "left",
    padding: "12px",
    minHeight: 48,
    fontSize: 12.5,
    background: "transparent",
    border: 0,
    borderTop: "1px solid rgb(var(--ink-rgb) / .07)",
    cursor: "pointer",
  };

  return (
    <div
      className="card"
      style={{
        position: "absolute",
        top: "calc(100% + 6px)",
        left: 0,
        right: 0,
        zIndex: 50,
        padding: "4px 0",
        maxHeight: 300,
        overflowY: "auto",
        boxShadow: "0 10px 34px rgb(var(--ink-rgb) / .18)",
      }}
    >
      {empty ? (
        <div style={{ padding: "10px 12px", fontSize: 12.5, color: "var(--text-faint)" }}>
          Sin resultados para “{rawQ.trim()}”.
        </div>
      ) : (
        <>
          {destinations.map((d) => (
            <button
              key={d.section}
              onClick={() => onPickSection(d.section, d.hash)}
              style={rowStyle}
            >
              <span>
                <strong>{d.label}</strong>
                <small style={{ display: "block", color: "var(--text-faint)", marginTop: 3 }}>
                  {d.description}
                </small>
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ))}
          {matchedOrders.map((o) => (
            <button
              key={o.id}
              onClick={() => onPickOrder(o)}
              style={{ ...rowStyle, borderTop: "none" }}
            >
              <span style={{ fontWeight: 700 }}>
                {o.orderNum} · {o.customerName || "—"}
              </span>
              <span style={{ color: "var(--text-faint)", flex: "none" }}>
                {o.cancelledAt ? "cancelado" : STATUS_LABELS[o.status].toLowerCase()} ·{" "}
                {fmtCents(o.totalCents)}
              </span>
            </button>
          ))}
          {customers.map((c) => (
            <button key={c} onClick={() => onPickCustomer(c)} style={rowStyle}>
              <IconLabel name="user" size={13}>
                <span style={{ fontWeight: 700 }}>{c}</span>
              </IconLabel>
              <span style={{ color: "var(--text-faint)", flex: "none" }}>ver ficha →</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}
