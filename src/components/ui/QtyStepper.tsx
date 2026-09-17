"use client";

import { useState, type ReactNode } from "react";
import Icon from "./Icon";
import { RollingNumber } from "./Animated";
import { fmtQty, parseQty } from "@/lib/format";
import { MAX_QTY } from "@/lib/catalog";

/**
 * El contador de cantidades: los botones − y +, y el número, que **se puede
 * escribir**.
 *
 * Lo segundo es lo que justifica que esto sea un componente. Con sólo − y +,
 * cargar treinta docenas son treinta toques; tocando el número sale un campo
 * con teclado numérico y se escribe "30". Las dos formas conviven porque
 * sirven para cosas distintas: media docena se sube tocando, treinta se
 * escriben.
 *
 * Vivía suelto dentro de la tienda del cliente y el panel no lo tenía, que es
 * justo donde se cargan los pedidos grandes. Ahora es uno solo y los tres
 * sitios se comportan igual.
 *
 * `snap` y `stepDown` los pone quien lo usa, porque la regla NO es la misma en
 * los dos lados: la tienda respeta el mínimo del producto (la crema pastelera
 * va de a 3) y el mostrador no (ahí el obrador carga lo que le pidan).
 */

export interface QtyLabels {
  add: string;
  subtract: string;
  /** El del campo escribible: "¿Cuántas?" */
  type: string;
  /** El del botón de confirmar: "Listo" */
  done: string;
}

export const QTY_LABELS_ES: QtyLabels = {
  add: "Sumar",
  subtract: "Restar",
  type: "¿Cuántas?",
  done: "Listo",
};

export default function QtyStepper({
  qty,
  onChange,
  step,
  ceiling = MAX_QTY,
  snap,
  stepDown,
  labels = QTY_LABELS_ES,
  /** Lo que pone el "+" cuando la línea está en cero (el mínimo, en la tienda). */
  firstStep,
  rolling = false,
  size = 30,
  name,
}: {
  qty: number;
  onChange: (qty: number) => void;
  step: number;
  ceiling?: number;
  snap: (n: number) => number;
  stepDown: (qty: number, step: number) => number;
  labels?: QtyLabels;
  firstStep?: number;
  rolling?: boolean;
  size?: number;
  /** El nombre del producto, para que el lector de pantalla diga de cuál. */
  name?: string;
}) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");

  function commit() {
    // Salir de un campo vacío no borra la línea que ya tenías.
    if (draft.trim() !== "") {
      const n = parseQty(draft);
      // Lo que no se puede leer como número se descarta entero: mejor dejar la
      // cantidad como estaba que guardar un NaN convertido en cero.
      if (Number.isFinite(n)) onChange(Math.min(snap(n), ceiling));
    }
    setTyping(false);
    setDraft("");
  }

  const suf = name ? ` ${name}` : "";

  if (typing) {
    return (
      <div className="qty-stepper-entry" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input
          className="field"
          // decimal y no numeric: en un producto que se vende por mitades hace
          // falta el punto, y un teclado sin él deja media docena inalcanzable.
          inputMode="decimal"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") { setTyping(false); setDraft(""); }
          }}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          aria-label={labels.type + suf}
          style={{ flex: 1, minWidth: 0, width: 72, padding: "7px 10px", fontSize: 14, textAlign: "center" }}
        />
        <button
          type="button"
          // onBlur ya confirma; esto es la forma visible de terminar en un
          // teclado numérico, que no tiene tecla de retorno.
          onMouseDown={(e) => e.preventDefault()}
          onClick={commit}
          className="btn nac-press qty-stepper-button"
          aria-label={labels.done}
          style={{ width: size, height: size, borderRadius: 999, background: "var(--terracotta)", border: 0, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}
        >
          <Icon name="check" size={16} stroke={2.6} />
        </button>
      </div>
    );
  }

  const btn = (delta: number, disabled: boolean, children: ReactNode, label: string) => (
    <button
      type="button"
      // Bajar por debajo del mínimo vacía la línea: si no, snap la devolvería
      // arriba y el botón parecería atascado.
      onClick={() => onChange(delta < 0 ? stepDown(qty, -delta) : snap(qty + delta))}
      disabled={disabled}
      className="btn nac-press qty-stepper-button"
      style={{
        width: size,
        height: size,
        borderRadius: 999,
        background: "#fff",
        border: "1px solid var(--line)",
        color: disabled ? "rgb(var(--ink-rgb) / .25)" : "var(--terracotta)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flex: "none",
      }}
      aria-label={label + suf}
    >
      {children}
    </button>
  );

  return (
    <div className="qty-stepper"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
        background: "var(--cream-alt)",
        borderRadius: 999,
        padding: 5,
      }}
    >
      {btn(-step, qty <= 0, <Icon name="minus" size={16} stroke={2.4} />, labels.subtract)}
      <button
        type="button"
        onClick={() => {
          setDraft(qty > 0 ? fmtQty(qty) : "");
          setTyping(true);
        }}
        aria-label={labels.type + suf}
        // El alto lo daba sólo el texto: 16px. Y este botón no es decorativo,
        // es la única forma de escribir una cantidad en vez de tocar treinta
        // veces — así que tiene que ser tan fácil de acertar como el − y el +
        // que lleva al lado. `alignSelf: stretch` lo estira a la altura de la
        // fila sin mover nada de sitio.
        style={{ minWidth: 40, alignSelf: "stretch", textAlign: "center", fontWeight: 700, fontSize: 15, background: "none", border: 0, color: "inherit", cursor: "pointer", padding: "0 4px", fontFamily: "inherit" }}
      >
        {rolling ? <RollingNumber value={qty} text={fmtQty(qty)} /> : fmtQty(qty)}
      </button>
      {btn(qty === 0 && firstStep ? firstStep : step, qty >= ceiling, <Icon name="plus" size={16} stroke={2.4} />, labels.add)}
    </div>
  );
}

