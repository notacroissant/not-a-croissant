"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import PageHeader from "@/components/ui/PageHeader";
import Diagrama from "@/components/admin/Diagrama";
import { GLOSSARY, HELP, ROLE_TITLE, ROLE_TAGLINE, type GuideRole, type HelpSection } from "@/lib/panelGuide";
import { resetTour } from "@/components/admin/PanelTour";
import { IconLabel } from "@/components/ui/Icon";

/**
 * La guía del panel, por rol.
 *
 * No es una lista de funciones: es lo que alguien necesita para HACER su
 * trabajo el primer día y para desatascarse el día ciento. Por eso cada parte
 * trae, además de qué puede hacer, el paso a paso de las tareas de verdad
 * ("cobrar un Zelle", "cerrar la tienda unos días"), los diagramas de los tres
 * conceptos que cuesta explicar con palabras, y un glosario — porque la mitad
 * de las dudas de alguien nuevo no son de la aplicación, son de vocabulario.
 *
 * El buscador es lo que la vuelve consultable: con nueve secciones y sus pasos,
 * una guía que hay que leer entera es una guía que no se lee.
 *
 * El contenido vive en src/lib/panelGuide.ts, compartido con el recorrido de
 * bienvenida para que los dos digan lo mismo.
 */

const TERRACOTTA = "var(--terracotta)";
const MUTED = "rgb(var(--ink-rgb) / .6)";

/** Todo el texto de una sección, en una sola cadena, para poder buscarlo. */
function heno(s: HelpSection): string {
  return [
    s.heading,
    s.lead,
    ...s.can,
    ...(s.cant ?? []),
    ...(s.howTo ?? []).flatMap((h) => [h.goal, ...h.steps, h.warn ?? ""]),
  ]
    .join(" ")
    .toLowerCase();
}

export default function AyudaPage() {
  const { user, profile, isStaff, isDriver } = useAuth();
  const router = useRouter();
  const [repetido, setRepetido] = useState(false);
  const [query, setQuery] = useState("");
  const [abierta, setAbierta] = useState<string | null>(null);

  const role: GuideRole | null =
    profile?.role === "admin" || profile?.role === "editor"
      ? (profile.role as GuideRole)
      : profile?.role === "driver"
        ? "driver"
        : null;

  const q = query.trim().toLowerCase();
  const secciones = useMemo(() => {
    const todas = role ? HELP[role] : [];
    return q ? todas.filter((s) => heno(s).includes(q)) : todas;
  }, [role, q]);

  const glosario = useMemo(
    () => (q ? GLOSSARY.filter((g) => (g.term + " " + g.def).toLowerCase().includes(q)) : GLOSSARY),
    [q]
  );

  // Un cliente no tiene guía de panel.
  if (profile && role === null) {
    return (
      <div style={{ padding: 24 }}>
        <PageHeader eyebrow="Ayuda" title="Tu cuenta" subtitle="Aquí gestionas tus pedidos y tus datos." />
        <div style={{ padding: "0 20px" }}>
          <Link href="/app/account" className="btn btn-terracotta" style={{ display: "inline-block", padding: "10px 18px" }}>
            Ir a Mi cuenta
          </Link>
        </div>
      </div>
    );
  }

  if (!role) {
    return <div style={{ padding: 24, color: MUTED }}>Cargando…</div>;
  }

  const volver = isStaff ? "/app/admin" : isDriver ? "/app/driver" : "/app";
  const buscando = q.length > 0;

  return (
    <div style={{ paddingBottom: 48 }}>
      <PageHeader
        eyebrow="Ayuda"
        title={`Guía · ${ROLE_TITLE[role]}`}
        subtitle={ROLE_TAGLINE[role]}
        right={
          <Link href={volver} style={{ fontSize: 13, fontWeight: 700, color: TERRACOTTA, textDecoration: "none" }}>
            ← Al panel
          </Link>
        }
      />

      <div style={{ padding: "8px 20px 0", display: "flex", flexDirection: "column", gap: 14 }}>
        <input
          className="field"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar: “zelle”, “precio”, “invitar”…"
          autoCapitalize="none"
          autoCorrect="off"
          aria-label="Buscar en la guía"
        />

        {/* El índice: con nueve secciones, saber qué hay antes de bajar. */}
        {!buscando && secciones.length > 2 && (
          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgb(var(--ink-rgb) / .45)", marginBottom: 8 }}>
              En esta guía
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {secciones.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  style={{ fontSize: 12.5, fontWeight: 600, color: TERRACOTTA, textDecoration: "none", border: "1px solid rgb(var(--accent-rgb) / .3)", borderRadius: 999, padding: "5px 11px" }}
                >
                  {s.heading}
                </a>
              ))}
              <a href="#glosario" style={{ fontSize: 12.5, fontWeight: 600, color: TERRACOTTA, textDecoration: "none", border: "1px solid rgb(var(--accent-rgb) / .3)", borderRadius: 999, padding: "5px 11px" }}>
                Glosario
              </a>
            </div>
          </div>
        )}

        {buscando && secciones.length === 0 && glosario.length === 0 && (
          <div className="card" style={{ padding: 16, fontSize: 13.5, color: MUTED, lineHeight: 1.5 }}>
            No encontré nada con “{query}”. Prueba con una palabra más corta — “pago”, “foto”, “rol”.
          </div>
        )}

        {secciones.map((s) => {
          const abre = buscando || abierta === s.id;
          return (
            <section key={s.id} id={s.id} className="card" style={{ padding: 16, scrollMarginTop: 16 }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
                <h2 style={{ margin: 0, fontWeight: 800, fontSize: 16, color: "var(--ink)" }}>{s.heading}</h2>
                {s.linkable !== false && isStaff && (
                  <Link href={`/app/admin?s=${s.id}`} style={{ fontSize: 12, fontWeight: 700, color: TERRACOTTA, textDecoration: "none", flex: "none" }}>
                    Ir ahí →
                  </Link>
                )}
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 13.5, lineHeight: 1.55, color: "rgb(var(--ink-rgb) / .75)" }}>{s.lead}</p>

              {s.diagram && <Diagrama name={s.diagram} />}

              {s.can.length > 0 && (
                <ul style={{ margin: "12px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                  {s.can.map((c, k) => (
                    <li key={k} style={{ fontSize: 13.5, lineHeight: 1.5, color: "rgb(var(--ink-rgb) / .8)" }}>{c}</li>
                  ))}
                </ul>
              )}

              {s.cant && s.cant.length > 0 && (
                <div style={{ marginTop: s.can.length ? 12 : 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgb(var(--ink-rgb) / .45)", marginBottom: 4 }}>
                    Lo que no {s.can.length ? "puedes" : "ves"}
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                    {s.cant.map((c, k) => (
                      <li key={k} style={{ fontSize: 13.5, lineHeight: 1.5, color: "rgb(var(--ink-rgb) / .55)" }}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* El paso a paso: plegado, porque quien ya sabe no quiere leerlo,
                  y quien no sabe lo encuentra por el buscador. */}
              {s.howTo && s.howTo.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    onClick={() => setAbierta(abierta === s.id ? null : s.id)}
                    style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: TERRACOTTA }}
                    aria-expanded={abre}
                  >
                    Cómo se hace ({s.howTo.length}) {buscando ? "" : abre ? "▲" : "▼"}
                  </button>
                  {abre && (
                    <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 14 }}>
                      {s.howTo.map((h) => (
                        <div key={h.goal} style={{ borderLeft: "2px solid rgb(var(--accent-rgb) / .35)", paddingLeft: 12 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: "var(--ink)" }}>{h.goal}</div>
                          <ol style={{ margin: "6px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
                            {h.steps.map((paso, k) => (
                              <li key={k} style={{ fontSize: 13, lineHeight: 1.5, color: "rgb(var(--ink-rgb) / .8)" }}>{paso}</li>
                            ))}
                          </ol>
                          {h.warn && (
                            <div style={{ marginTop: 7, fontSize: 12.5, lineHeight: 1.45, color: TERRACOTTA, fontWeight: 600 }}>
                              <IconLabel name="alert" size={13}>{h.warn}</IconLabel>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}

        {glosario.length > 0 && (
          <section id="glosario" className="card" style={{ padding: 16, scrollMarginTop: 16 }}>
            <h2 style={{ margin: 0, fontWeight: 800, fontSize: 16, color: "var(--ink)" }}>Glosario</h2>
            <p style={{ margin: "6px 0 12px", fontSize: 13.5, lineHeight: 1.55, color: "rgb(var(--ink-rgb) / .75)" }}>
              Las palabras de la casa. Si algo no se entiende, empieza por aquí.
            </p>
            <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
              {glosario.map((g) => (
                <div key={g.term}>
                  <dt style={{ fontWeight: 700, fontSize: 13.5, color: "var(--ink)" }}>{g.term}</dt>
                  <dd style={{ margin: "2px 0 0", fontSize: 13, lineHeight: 1.5, color: "rgb(var(--ink-rgb) / .7)" }}>{g.def}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {user && !buscando && (
          <button
            type="button"
            onClick={() => {
              resetTour(user.uid);
              setRepetido(true);
              router.push(volver);
            }}
            className="btn"
            style={{ background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .2)", color: "var(--ink)", padding: "11px 16px", fontSize: 13.5, fontWeight: 700, marginTop: 4 }}
          >
            {repetido ? "Abriendo el recorrido…" : "↻ Ver el recorrido guiado otra vez"}
          </button>
        )}
      </div>
    </div>
  );
}
