"use client";

import { useMemo, useState } from "react";
import HelpTip from "@/components/ui/HelpTip";
import { confirmMatches } from "@/lib/userDelete";
import { LOCALES, type Locale, type MessageKey } from "@/lib/i18n";
import { IconLabel } from "@/components/ui/Icon";
import {
  defaultText,
  EDITABLE_KEYS,
  MAX_TEXT_LEN,
  requiredVars,
  TEXT_GROUPS,
  type TextOverrides,
} from "@/lib/i18n/siteText";

export interface TextActions {
  list: () => Promise<TextOverrides>;
  /** Devuelve null si guardó, o el error en español que mandó la API. */
  save: (changes: Record<string, Partial<Record<Locale, string>>>) => Promise<string | null>;
  reset: () => Promise<string | null>;
}

const CONFIRM_WORD = "ORIGINALES";
const LOCALE_LABEL: Record<Locale, string> = { es: "Español", en: "English" };

/** Clave de un campo concreto dentro del borrador. */
const cell = (key: MessageKey, locale: Locale) => `${key}|${locale}`;

/**
 * Los textos de la página, editables sin tocar el repo.
 *
 * Dos decisiones que gobiernan la pantalla entera:
 *
 * 1. EL TEXTO ORIGINAL ES LA ETIQUETA. No se le inventa un nombre a cada una de
 *    las 119 frases —serían 119 nombres que se desincronizarían del contenido
 *    al primer cambio—. Se reconoce la frase leyéndola, y salen en el mismo
 *    orden en que aparecen en la página.
 *
 * 2. VOLVER AL ORIGINAL ES DEJAR EL TEXTO ORIGINAL. Si al guardar un campo
 *    coincide con el del código (o queda vacío), se borra el cambio en vez de
 *    guardar una copia. Así no se acumulan "cambios" que no cambian nada, y
 *    nunca puede quedar un hueco en blanco en la portada.
 */
export default function TextosTab({ actions }: { actions: TextActions }) {
  const [overrides, setOverrides] = useState<TextOverrides>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyEdited, setOnlyEdited] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [resetOpen, setResetOpen] = useState(false);

  if (!loaded) {
    setLoaded(true);
    void actions
      .list()
      .then(setOverrides)
      .catch(() => setError("No se pudieron cargar los textos. Recarga la página."));
  }

  /** Lo que hay guardado hoy para ese campo, o el texto del código. */
  const saved = (key: MessageKey, locale: Locale) => overrides[key]?.[locale] ?? defaultText(locale, key);
  /** Lo que se está viendo en el campo (el borrador manda). */
  const current = (key: MessageKey, locale: Locale) => draft[cell(key, locale)] ?? saved(key, locale);
  const isEdited = (key: MessageKey, locale: Locale) => overrides[key]?.[locale] !== undefined;
  const isDirty = (key: MessageKey, locale: Locale) => {
    const d = draft[cell(key, locale)];
    return d !== undefined && d !== saved(key, locale);
  };

  const rowsByGroup = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Record<string, MessageKey[]> = {};
    for (const g of TEXT_GROUPS) out[g.prefix] = [];
    for (const key of EDITABLE_KEYS) {
      const prefix = key.slice(0, key.indexOf("."));
      if (!(prefix in out)) continue;
      if (onlyEdited && !LOCALES.some((l) => isEdited(key, l))) continue;
      if (q) {
        const heno = [key, ...LOCALES.map((l) => current(key, l)), ...LOCALES.map((l) => defaultText(l, key))]
          .join(" ")
          .toLowerCase();
        if (!heno.includes(q)) continue;
      }
      out[prefix].push(key);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, onlyEdited, overrides, draft]);

  /** Hay un filtro puesto: o se está buscando, o se pidió ver sólo lo cambiado. */
  const filtrando = query.trim().length > 0 || onlyEdited;

  const dirtyIn = (prefix: string) =>
    (rowsByGroup[prefix] ?? []).reduce((n, k) => n + LOCALES.filter((l) => isDirty(k, l)).length, 0);
  const editedIn = (prefix: string) =>
    EDITABLE_KEYS.filter((k) => k.startsWith(prefix + ".")).reduce(
      (n, k) => n + LOCALES.filter((l) => isEdited(k, l)).length,
      0
    );
  const editedTotal = TEXT_GROUPS.reduce((n, g) => n + editedIn(g.prefix), 0);

  async function saveGroup(prefix: string) {
    setError("");
    setDone("");
    const changes: Record<string, Partial<Record<Locale, string>>> = {};
    for (const key of EDITABLE_KEYS.filter((k) => k.startsWith(prefix + "."))) {
      for (const locale of LOCALES) {
        if (!isDirty(key, locale)) continue;
        const value = current(key, locale).trim();
        // Igual al original (o vacío) = borrar el cambio, no guardar una copia.
        (changes[key] ??= {})[locale] = value === defaultText(locale, key) ? "" : value;
      }
    }
    if (!Object.keys(changes).length) return;
    setBusy(prefix);
    try {
      const err = await actions.save(changes);
      if (err) {
        setError(err);
        return;
      }
      // Se recarga lo guardado en vez de adivinarlo: la API es quien decide
      // qué quedó como cambio y qué volvió a su original.
      setOverrides(await actions.list());
      setDraft((d) => {
        const next = { ...d };
        for (const key of Object.keys(changes)) for (const l of LOCALES) delete next[cell(key as MessageKey, l)];
        return next;
      });
      setDone("✓ Guardado. Ya se ve en la página.");
      setTimeout(() => setDone(""), 2500);
    } finally {
      setBusy("");
    }
  }

  async function resetAll() {
    setError("");
    setBusy("reset");
    try {
      const err = await actions.reset();
      if (err) {
        setError(err);
        return;
      }
      setOverrides({});
      setDraft({});
      setConfirmText("");
      setResetOpen(false);
      setDone("✓ La página volvió a sus textos originales.");
      setTimeout(() => setDone(""), 3000);
    } finally {
      setBusy("");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card" style={{ padding: 14, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <IconLabel name="edit" size={14}>Textos de la página</IconLabel>
          <HelpTip
            align="left"
            text="Cambia lo que dice la página sin tocar código, en español y en inglés. Guardas y se ve al instante. El texto que aparece en gris es el original: si dejas un campo igual que el original —o lo vacías— el cambio se borra y vuelve el de siempre. Aquí no están los textos del checkout ni de los pagos: ésos van atados al cobro y se cambian por código a propósito."
          />
        </div>
        <input
          className="field"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar un texto…"
          autoCapitalize="none"
          autoCorrect="off"
        />
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
          <input type="checkbox" checked={onlyEdited} onChange={(e) => setOnlyEdited(e.target.checked)} />
          Sólo los que cambiaste{editedTotal > 0 ? ` (${editedTotal})` : ""}
        </label>
        <a href="/" target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: "var(--terracotta)", fontWeight: 700 }}>
          Ver la página ↗
        </a>
      </div>

      {error && (
        <div className="card" style={{ padding: 12, flex: "none", fontSize: 12.5, color: "var(--terracotta)", lineHeight: 1.45 }}>
          <IconLabel name="alert" size={13}>{error}</IconLabel>
        </div>
      )}
      {done && (
        <div className="card" style={{ padding: 12, flex: "none", fontSize: 12.5, color: "#4a7c59", lineHeight: 1.45 }}>
          {done}
        </div>
      )}

      {TEXT_GROUPS.map((g) => {
        const rows = rowsByGroup[g.prefix] ?? [];
        // Buscando, un grupo sin resultados sólo estorba: se va de la lista, y
        // los que sí tienen se abren solos. Sin filtro, todos cerrados y se
        // abre el que se toque.
        if (filtrando && rows.length === 0) return null;
        const abierto = filtrando || open === g.prefix;
        const sucios = dirtyIn(g.prefix);
        const cambiados = editedIn(g.prefix);
        return (
          <div key={g.prefix} className="card" style={{ padding: 0, flex: "none", overflow: "hidden" }}>
            <button
              onClick={() => setOpen(abierto ? null : g.prefix)}
              style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", gap: 10, padding: 14, background: "none", border: 0, cursor: "pointer", textAlign: "left" }}
            >
              <span style={{ minWidth: 0 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{g.label}</span>
                <span style={{ display: "block", fontSize: 11.5, color: "rgb(var(--ink-rgb) / .55)", marginTop: 2 }}>
                  {rows.length} {rows.length === 1 ? "texto" : "textos"}
                  {cambiados > 0 ? ` · ${cambiados} cambiado${cambiados === 1 ? "" : "s"}` : ""}
                  {sucios > 0 ? ` · ${sucios} sin guardar` : ""}
                </span>
              </span>
              <span style={{ color: "rgb(var(--ink-rgb) / .5)", fontSize: 13 }}>{filtrando ? "" : abierto ? "▲" : "▼"}</span>
            </button>

            {/* Se monta al abrir, y no con <Collapse>: son 119 textos por dos
                idiomas, y dejar 238 campos montados de fondo es un teléfono de
                rodillas. */}
            {abierto && (
              <div style={{ padding: "0 14px 14px", display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ fontSize: 12, color: "rgb(var(--ink-rgb) / .6)", lineHeight: 1.5 }}>{g.hint}</div>

                {rows.map((key) => {
                  const vars = requiredVars(key);
                  return (
                    <div key={key} style={{ borderTop: "1px solid rgb(var(--ink-rgb) / .08)", paddingTop: 12 }}>
                      {/* El original NO se repite arriba: en un texto sin tocar
                          diría exactamente lo que ya dice el campo. Aparece
                          debajo del campo, y sólo cuando lo cambiaste — que es
                          cuando de verdad quieres compararlo. */}
                      {vars.length > 0 && (
                        <div style={{ fontSize: 11, color: "var(--terracotta)", fontWeight: 700, marginBottom: 8 }}>
                          Tiene que seguir conteniendo {vars.join(" y ")} — eso lo rellena la página con el dato real.
                        </div>
                      )}
                      {LOCALES.map((locale) => {
                        const value = current(key, locale);
                        const original = defaultText(locale, key);
                        const largo = original.length > 70;
                        return (
                          <div key={locale} style={{ marginBottom: 8 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                              <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgb(var(--ink-rgb) / .5)" }}>
                                {LOCALE_LABEL[locale]}
                                {isEdited(key, locale) && <span style={{ color: "var(--terracotta)" }}> · cambiado</span>}
                                {isDirty(key, locale) && <span style={{ color: "var(--terracotta)" }}> · sin guardar</span>}
                              </span>
                              {value.trim() !== original && (
                                <button
                                  onClick={() => setDraft((d) => ({ ...d, [cell(key, locale)]: original }))}
                                  style={{ background: "none", border: 0, color: "var(--terracotta)", fontSize: 11.5, fontWeight: 700, cursor: "pointer", padding: 0 }}
                                >
                                  ↺ original
                                </button>
                              )}
                            </div>
                            {largo ? (
                              <textarea
                                className="field"
                                rows={3}
                                maxLength={MAX_TEXT_LEN}
                                value={value}
                                onChange={(e) => setDraft((d) => ({ ...d, [cell(key, locale)]: e.target.value }))}
                                style={{ resize: "vertical", fontFamily: "inherit" }}
                              />
                            ) : (
                              <input
                                className="field"
                                maxLength={MAX_TEXT_LEN}
                                value={value}
                                onChange={(e) => setDraft((d) => ({ ...d, [cell(key, locale)]: e.target.value }))}
                              />
                            )}
                            {value.trim() !== original && (
                              <div style={{ fontSize: 11.5, color: "rgb(var(--ink-rgb) / .5)", lineHeight: 1.45, marginTop: 4 }}>
                                Original: {original}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                <button
                  onClick={() => saveGroup(g.prefix)}
                  className="btn btn-primary"
                  disabled={sucios === 0 || busy === g.prefix}
                  style={{ padding: 12, fontSize: 13 }}
                >
                  {busy === g.prefix ? "Guardando…" : sucios === 0 ? "Sin cambios" : `Guardar ${sucios} cambio${sucios === 1 ? "" : "s"}`}
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* La marcha atrás completa, al final y fuera del camino del pulgar. */}
      <div className="card" style={{ padding: 14, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        <button
          onClick={() => setResetOpen((v) => !v)}
          style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer", fontSize: 13, fontWeight: 700, color: "rgb(var(--ink-rgb) / .7)" }}
        >
          ↺ Volver a los textos originales {resetOpen ? "▲" : "▼"}
        </button>
        {resetOpen && (
          <>
            <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .7)", lineHeight: 1.5 }}>
              Borra los {editedTotal || 0} cambios y devuelve la página a los textos con los que salió, en los dos
              idiomas. Las fotos, los productos y los precios no se tocan.
            </div>
            <input
              className="field"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={`Escribe ${CONFIRM_WORD}`}
              autoCapitalize="none"
              autoCorrect="off"
            />
            <button
              onClick={resetAll}
              className="btn"
              disabled={!confirmMatches(confirmText, CONFIRM_WORD) || busy === "reset"}
              style={{ padding: 12, fontSize: 13, fontWeight: 700, background: "var(--terracotta)", color: "#fff" }}
            >
              {busy === "reset" ? "Restaurando…" : "Volver a los textos originales"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
