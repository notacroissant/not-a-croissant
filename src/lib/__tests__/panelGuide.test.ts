import { describe, expect, it } from "vitest";
import { GROUP_OF } from "../panelNav";
import { TOUR, HELP, GLOSSARY, ROLE_TITLE, ROLE_TAGLINE, type GuideRole } from "../panelGuide";

const ROLES: GuideRole[] = ["admin", "editor", "driver", "kitchen"];

describe("panelGuide", () => {
  it("cada rol tiene recorrido, ayuda, título y lema", () => {
    for (const r of ROLES) {
      expect(TOUR[r].length, `tour de ${r}`).toBeGreaterThan(1);
      expect(HELP[r].length, `ayuda de ${r}`).toBeGreaterThan(0);
      expect(ROLE_TITLE[r]).toBeTruthy();
      expect(ROLE_TAGLINE[r]).toBeTruthy();
    }
  });

  it("cada paso del recorrido tiene título y texto", () => {
    for (const r of ROLES)
      for (const p of TOUR[r]) {
        expect(p.title.trim()).toBeTruthy();
        expect(p.body.trim().length).toBeGreaterThan(10);
      }
  });

  it("la bienvenida de cada rol es una tarjeta centrada (sin ancla)", () => {
    // El primer paso enmarca el recorrido; no señala una zona todavía.
    for (const r of ROLES) expect(TOUR[r][0].anchor).toBeUndefined();
  });

  it("el editor no ve nada de dinero ni pedidos en su ayuda", () => {
    const texto = HELP.editor.flatMap((b) => [...b.can, ...(b.cant ?? [])]).join(" ").toLowerCase();
    // Su bloque "lo que no ves" debe nombrar justo eso.
    expect(texto).toContain("dinero");
    expect(texto).toContain("pedidos");
  });

  it("los anclas del tour de admin coinciden con las pestañas de la barra", () => {
    // Son los g.key del NAV (ver AdminBar data-tour).
    const anclas = TOUR.admin.map((s) => s.anchor).filter(Boolean);
    expect(anclas).toEqual(["hoy", "pedidos", "produccion", "clientes", "tienda", "cuentas", "email", "ajustes"]);
  });

  // El editor tiene barra propia (navFor en app/admin/page.tsx): sus tres
  // secciones SON la barra. Si una se renombra y el ancla no, el foco del
  // recorrido apunta a la nada y el paso se ve vacio.
  it("los anclas del tour de editor coinciden con su barra de tres", () => {
    const anclas = TOUR.editor.map((s) => s.anchor).filter(Boolean);
    expect(anclas).toEqual(["productos", "pagina", "promos"]);
  });

  it("la ayuda del editor y del admin explican la pagina", () => {
    // Por id y no por titulo: el titulo es prosa y puede cambiar de redaccion.
    for (const r of ["admin", "editor"] as const) {
      expect(HELP[r].map((s) => s.id), `ayuda de ${r}`).toContain("pagina");
    }
  });

  it("cada seccion tiene id, encabezado y una frase que dice para que es", () => {
    for (const r of ROLES)
      for (const s of HELP[r]) {
        expect(s.id, `${r}`).toMatch(/^[a-z]+$/);
        expect(s.heading.trim()).toBeTruthy();
        expect(s.lead.trim().length, `${r}/${s.id}`).toBeGreaterThan(20);
      }
  });

  it("los ids no se repiten dentro de un rol (son anclas de la pagina)", () => {
    for (const r of ROLES) {
      const ids = HELP[r].map((s) => s.id);
      expect(new Set(ids).size, `${r}`).toBe(ids.length);
    }
  });

  // Un id que se pueda enlazar TIENE que ser una seccion real del panel, o el
  // boton "Ir ahi" deja a la persona en una pantalla que no pidio.
  it("lo enlazable coincide con las secciones del panel", () => {
    // Leidas del panel de verdad, no copiadas a mano: una lista copiada se
    // queda vieja justo cuando hace falta que avise.
    const SECCIONES_DEL_PANEL = new Set(Object.keys(GROUP_OF));
    for (const r of ROLES)
      for (const s of HELP[r]) {
        if (s.linkable === false) continue;
        expect(SECCIONES_DEL_PANEL, `${r}/${s.id}`).toContain(s.id);
      }
  });

  it("cada paso a paso tiene un objetivo y mas de un paso", () => {
    for (const r of ROLES)
      for (const s of HELP[r])
        for (const h of s.howTo ?? []) {
          expect(h.goal.trim(), `${r}/${s.id}`).toBeTruthy();
          expect(h.steps.length, `${r}/${s.id}: ${h.goal}`).toBeGreaterThan(1);
          for (const paso of h.steps) expect(paso.trim().length).toBeGreaterThan(10);
        }
  });

  it("los diagramas que se piden son de los tres que existen", () => {
    const DIBUJADOS = new Set(["pedido", "roles", "dinero"]); // ver Diagrama.tsx
    for (const r of ROLES)
      for (const s of HELP[r]) if (s.diagram) expect(DIBUJADOS).toContain(s.diagram);
  });

  it("el glosario define cada palabra una sola vez", () => {
    const terminos = GLOSSARY.map((g) => g.term);
    expect(new Set(terminos).size).toBe(terminos.length);
    for (const g of GLOSSARY) expect(g.def.trim().length, g.term).toBeGreaterThan(20);
  });

  // El admin es quien mas superficie tiene: si su guia se queda corta, no es
  // una guia, es un indice.
  it("el admin tiene guia de todas sus secciones y pasos de verdad", () => {
    expect(HELP.admin.length).toBeGreaterThanOrEqual(9);
    const pasos = HELP.admin.flatMap((s) => s.howTo ?? []);
    expect(pasos.length).toBeGreaterThanOrEqual(10);
  });
});

