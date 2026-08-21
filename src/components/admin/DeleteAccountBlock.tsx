"use client";

import { useState } from "react";
import { confirmMatches } from "@/lib/userDelete";
import type { DeletableUser } from "@/app/api/admin/team/route";
import { IconLabel } from "@/components/ui/Icon";

/**
 * "Borrar la cuenta" — the only action in the panel that can't be undone.
 *
 * Two things shape this component:
 *
 * 1. It expands IN PLACE instead of opening a dialog. There is no modal or
 *    portal anywhere in this codebase, and inventing one for the most dangerous
 *    button would be the wrong place to start; an inline panel also behaves
 *    better on the phone the owner actually runs the panel from.
 * 2. It asks you to TYPE THE EMAIL rather than showing a confirm(). A confirm()
 *    is one stray tap away from deleting a person, and the owner works
 *    one-handed on a phone.
 *
 * The email you have to type comes from the server (`inspect`), never from the
 * card: the address on a customer card can be an admin-typed override, so
 * confirming against it would be confirming something unrelated to the account
 * being deleted.
 */

export interface DeleteAccountActions {
  /** Authoritative identity + every guard. THROWS — a failure must never render as "safe to delete". */
  inspect: (uid: string) => Promise<DeletableUser>;
  /** null on success, else the API's Spanish message, shown verbatim. */
  remove: (uid: string) => Promise<string | null>;
}

const DANGER_BOX: React.CSSProperties = {
  color: "var(--terracotta)",
  background: "rgb(var(--accent-rgb) / .08)",
  border: "1px solid rgb(var(--accent-rgb) / .28)",
  borderRadius: 10,
  padding: "10px 12px",
  fontSize: 12.5,
  lineHeight: 1.5,
};

const LINK_BTN: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--terracotta)",
  fontWeight: 700,
  fontSize: 12,
  cursor: "pointer",
  padding: 0,
  fontFamily: "inherit",
};

export default function DeleteAccountBlock({
  uid,
  fallbackName,
  actions,
  onDeleted,
}: {
  uid: string;
  /** Shown while the server hasn't told us the real name yet. */
  fallbackName: string;
  actions: DeleteAccountActions;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<DeletableUser | null>(null);
  const [loadError, setLoadError] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function expand() {
    setOpen(true);
    setInfo(null);
    setLoadError("");
    setTyped("");
    setError("");
    try {
      setInfo(await actions.inspect(uid));
    } catch (e) {
      setLoadError((e as Error).message || "No pudimos revisar esta cuenta.");
    }
  }

  function close() {
    setOpen(false);
    setTyped("");
    setError("");
  }

  async function go() {
    setBusy(true);
    setError("");
    try {
      const err = await actions.remove(uid);
      if (err) {
        setError(err);
        return;
      }
      onDeleted();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={expand} style={LINK_BTN}>
        Borrar la cuenta
      </button>
    );
  }

  const name = info?.name || info?.email || fallbackName || "esta persona";
  // No email on file (a phone-only account): fall back to a word, because an
  // empty expected value must never match an empty box.
  const expected = info?.email || "BORRAR";
  const ready = !!info && !info.block && confirmMatches(typed, expected);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9, marginTop: 4 }}>
      {loadError ? (
        <div style={DANGER_BOX}>
          <b><IconLabel name="alert" size={13}>No pudimos revisar esta cuenta.</IconLabel></b>
          <div style={{ marginTop: 3 }}>{loadError}</div>
          <button type="button" onClick={expand} style={{ ...LINK_BTN, marginTop: 7 }}>
            Reintentar
          </button>
        </div>
      ) : !info ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "rgb(var(--ink-rgb) / .55)" }}>
          <div className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
          Revisando la cuenta…
        </div>
      ) : (
        <>
          {/* Blocked: explain, and nothing else. Listing everything that WOULD
              be deleted is noise when the answer is "you can't". */}
          {info.block ? (
            <div style={DANGER_BOX}>
              <div style={{ fontWeight: 800, marginBottom: 5 }}><IconLabel name="alert" size={14}>No se puede borrar todavía</IconLabel></div>
              <div style={{ color: "rgb(var(--ink-rgb) / .75)" }}>{info.blockMessage}</div>
            </div>
          ) : (
          <div style={DANGER_BOX}>
            <div style={{ fontWeight: 800, marginBottom: 5 }}><IconLabel name="alert" size={14}>Borrar la cuenta de {name}</IconLabel></div>
            <div style={{ color: "rgb(var(--ink-rgb) / .75)" }}>
              Se borra la cuenta de <b>{info.email || "(sin email)"}</b>. No se puede deshacer — ni
              desde aquí ni desde ningún lado.
              <ul style={{ margin: "7px 0 0", paddingLeft: 17 }}>
                <li>
                  No va a poder volver a entrar. Su email queda libre: si se registra de nuevo, entra
                  como una cuenta nueva y vacía.
                </li>
                <li>
                  <b>Sus {info.orderCount} pedido{info.orderCount === 1 ? "" : "s"} NO se borran.</b>{" "}
                  Siguen en Pedidos, en Pagos y en Ventas, con su nombre y su dirección. Tu
                  contabilidad no cambia.
                </li>
                <li>Se borran su ficha (nota y badges), su suscripción semanal y su código de referidos.</li>
                <li>Los comprobantes de Zelle que subió quedan guardados con los pedidos.</li>
                <li>Queda registrado a tu nombre en el Registro de actividad.</li>
              </ul>
            </div>
          </div>
          )}

          {!info.block && (
            <>
              <label style={{ fontSize: 12, color: "rgb(var(--ink-rgb) / .65)" }}>
                Para confirmar, escribe <b>{expected}</b>
              </label>
              <input
                className="field"
                type="text"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={expected}
                aria-label={`Escribe ${expected} para confirmar que quieres borrar la cuenta`}
                // iOS capitalizes the first letter by default, which would make
                // a correctly-typed email never match.
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode={info.email ? "email" : "text"}
              />
            </>
          )}

          {error && (
            <div style={{ fontSize: 12.5, color: "var(--terracotta)", lineHeight: 1.45 }}><IconLabel name="alert" size={12}>{error}</IconLabel></div>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {!info.block && (
              <button
                type="button"
                onClick={go}
                className="btn"
                disabled={!ready || busy}
                style={{
                  padding: "9px 14px",
                  fontSize: 12.5,
                  background: "#fff",
                  border: "1px solid var(--terracotta)",
                  color: "var(--terracotta)",
                  fontWeight: 700,
                }}
              >
                {busy ? "Borrando…" : "Borrar la cuenta para siempre"}
              </button>
            )}
            <button
              type="button"
              onClick={close}
              className="btn"
              disabled={busy}
              style={{
                padding: "9px 14px",
                fontSize: 12.5,
                background: "#fff",
                border: "1px solid rgb(var(--ink-rgb) / .3)",
                color: "rgb(var(--ink-rgb) / .7)",
                fontWeight: 700,
              }}
            >
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
  );
}
