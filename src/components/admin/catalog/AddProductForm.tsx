"use client";

import { useState } from "react";

export function AddProductForm({
  onSave,
}: {
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🥐");
  const [dollars, setDollars] = useState("");
  const [unit, setUnit] = useState<"dozen" | "unit">("dozen");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const validPrice =
    Number.isFinite(parseFloat(dollars)) && parseFloat(dollars) > 0;

  async function add() {
    if (!name.trim() || !validPrice) {
      setErr("Pon nombre y un precio válido.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const ok = await onSave({
        nameEs: name.trim(),
        emoji: emoji.trim() || "🥐",
        priceCents: Math.round(parseFloat(dollars) * 100),
        unit,
        active: true,
      });
      if (ok) {
        setName("");
        setDollars("");
        setEmoji("🥐");
        setOpen(false);
      } else setErr("No se pudo agregar.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="btn"
        style={{
          flex: "none",
          border: "2px dashed rgb(var(--ink-rgb) / .3)",
          background: "transparent",
          color: "var(--terracotta)",
          borderRadius: 14,
          padding: 14,
          fontSize: 13.5,
          fontWeight: 700,
        }}
      >
        + Agregar producto
      </button>
    );
  }

  return (
    <div
      className="card"
      style={{
        padding: 16,
        flex: "none",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 14 }}>Nuevo producto</div>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          className="field"
          value={emoji}
          onChange={(e) => setEmoji(e.target.value)}
          placeholder="🥐"
          style={{ maxWidth: 60, textAlign: "center" }}
        />
        <input
          className="field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre (ej. Rellenas de crema)"
          style={{ flex: 1 }}
        />
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>$</span>
        <input
          className="field"
          inputMode="decimal"
          value={dollars}
          onChange={(e) => setDollars(e.target.value)}
          placeholder="25"
          style={{ maxWidth: 90 }}
        />
        <select
          className="field"
          value={unit}
          onChange={(e) => setUnit(e.target.value as "dozen" | "unit")}
          style={{ flex: 1 }}
        >
          <option value="dozen">por docena</option>
          <option value="unit">por unidad</option>
        </select>
      </div>
      {err && (
        <div style={{ fontSize: 12, color: "var(--terracotta)" }}>{err}</div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          onClick={add}
          className="btn btn-terracotta"
          disabled={busy}
          style={{ flex: 1, padding: 12, fontSize: 13 }}
        >
          {busy ? "Agregando…" : "Agregar"}
        </button>
        <button
          onClick={() => setOpen(false)}
          className="btn"
          style={{
            padding: 12,
            fontSize: 13,
            background: "transparent",
            border: "1px solid rgb(var(--ink-rgb) / .25)",
            color: "rgb(var(--ink-rgb) / .7)",
          }}
        >
          Cancelar
        </button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
        Después de crearlo podrás subirle una foto tocando su imagen.
      </div>
    </div>
  );
}
