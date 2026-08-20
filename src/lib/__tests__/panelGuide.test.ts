import { describe, expect, it } from "vitest";
import { TOUR, HELP, ROLE_TITLE, ROLE_TAGLINE, type GuideRole } from "../panelGuide";

const ROLES: GuideRole[] = ["admin", "editor", "driver"];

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
    // hoy/pedidos/ventas/mas son los g.key del NAV (ver AdminBar data-tour).
    const anclas = TOUR.admin.map((s) => s.anchor).filter(Boolean);
    expect(anclas).toEqual(["hoy", "pedidos", "ventas", "mas"]);
  });

  // El editor tiene barra propia (navFor en app/admin/page.tsx): sus tres
  // secciones SON la barra. Si una se renombra y el ancla no, el foco del
  // recorrido apunta a la nada y el paso se ve vacio.
  it("los anclas del tour de editor coinciden con su barra de tres", () => {
    const anclas = TOUR.editor.map((s) => s.anchor).filter(Boolean);
    expect(anclas).toEqual(["catalogo", "textos", "anuncio"]);
  });

  it("la ayuda del editor y del admin explican los textos de la pagina", () => {
    for (const r of ["admin", "editor"] as const) {
      const encabezados = HELP[r].map((b) => b.heading.toLowerCase());
      expect(encabezados, `ayuda de ${r}`).toContain("textos");
    }
  });
});
