import { describe, it, expect } from "vitest";
import { ALIAS_DE_SECCION, EDITOR_SECTIONS, GROUP_OF, NAV, MOBILE_NAV, navFor, SECTION_INFO, type Section } from "../panelNav";

/**
 * El reparto del panel.
 *
 * Todo esto se puede equivocar en silencio —una sección sin grupo, un alias
 * que apunta a un nombre muerto, un grupo que ya no cabe en un teléfono— y no
 * se nota hasta que alguien busca algo y no está. Son las reglas que hacen que
 * la navegación siga teniendo sentido dentro de seis meses.
 */

const SECCIONES = Object.keys(GROUP_OF) as Section[];

describe("la barra", () => {
  it("cada sección vive en un grupo y en uno solo", () => {
    const vistas = NAV.flatMap((g) => g.sections.map((s) => s.key));
    expect(new Set(vistas).size).toBe(vistas.length);
  });

  it("los grupos mantienen un número acotado de secciones", () => {
    // Count all destinations, including shortcuts into an existing workspace.
    for (const g of NAV) {
      const paths = g.sections.flatMap(s => [s.key, ...(s.links ?? []).map(l => s.key + "#" + l.hash)]);
      expect(paths.length, g.key).toBeLessThanOrEqual(6);
      expect(new Set(paths).size).toBe(paths.length);
    }
  });

  it("un grupo sólo puede llamarse como la sección en la que aterriza", () => {
    // El fallo que tenía: el grupo "Ventas" guardaba Pagos, Ventas y Gastos.
    // Estando en Pagos, el título de la pantalla decía "Ventas" —el del
    // grupo— y no había forma de saber si hablaba de la pestaña o del grupo.
    //
    // Que un grupo se llame como su PRIMERA sección no confunde: es donde
    // aterrizas al tocarlo, así que el título y la pestaña encendida dicen lo
    // mismo. Que se llame como una hermana de más atrás, sí.
    for (const g of NAV) {
      for (const s of g.sections.slice(1)) {
        expect(s.label.toLowerCase(), `${g.key} / ${s.key}`).not.toBe(g.label.toLowerCase());
      }
    }
  });

  it("expone las áreas de trabajo con acceso directo a producción y costos", () => {
    expect(NAV.map(group => group.label)).toEqual(["Hoy", "Operaciones", "Finanzas", "Clientes", "Tienda online", "Comunicación", "Configuración"]);
    expect(MOBILE_NAV.map(s => s.key)).toEqual(["hoy", "pedidos", "produccion", "entregas"]);
    expect(GROUP_OF.promos).toBe(GROUP_OF.productos);
    expect(GROUP_OF.disponibilidad).toBe("operaciones");
    expect(GROUP_OF.pagos).toBe("operaciones");
    expect(GROUP_OF.whatsapp).toBe("clientes");
    expect(GROUP_OF.costos).toBe(GROUP_OF.ventas);
    expect(GROUP_OF.gastos).toBe(GROUP_OF.ventas);
    expect(GROUP_OF.produccion).toBe(GROUP_OF.entregas);
    expect(GROUP_OF).not.toHaveProperty("socios");
    expect(ALIAS_DE_SECCION.socios).toBe("promos");
  });

  it("ningún grupo se queda vacío", () => {
    for (const g of NAV) expect(g.sections.length, g.key).toBeGreaterThan(0);
  });
});

describe("cada sección se explica sola", () => {
  it("todas tienen título, una frase y una ayuda", () => {
    for (const s of SECCIONES) {
      const info = SECTION_INFO[s];
      expect(info, s).toBeTruthy();
      expect(info.title.trim(), s).toBeTruthy();
      expect(info.desc.trim().length, s).toBeGreaterThan(20);
      expect(info.help.trim().length, s).toBeGreaterThan(40);
    }
  });

  it("no sobra ninguna ficha de una sección que ya no existe", () => {
    for (const k of Object.keys(SECTION_INFO)) expect(SECCIONES, k).toContain(k);
  });
});

describe("los nombres viejos", () => {
  it("cada alias lleva a una sección que existe", () => {
    // Un enlace guardado que apunte a una sección muerta deja el panel donde
    // no toca y sin decir por qué.
    for (const [viejo, nuevo] of Object.entries(ALIAS_DE_SECCION)) {
      expect(SECCIONES, `${viejo} → ${nuevo}`).toContain(nuevo);
    }
  });

  it("ningún alias pisa el nombre de una sección de verdad", () => {
    for (const viejo of Object.keys(ALIAS_DE_SECCION)) expect(SECCIONES).not.toContain(viejo as Section);
  });

  it("los nombres que se renombraron siguen abriendo su sección", () => {
    expect(ALIAS_DE_SECCION.contabilidad).toBe("ventas");
    expect(GROUP_OF.gastos).toBe("cuentas");
    expect(ALIAS_DE_SECCION.catalogo).toBe("productos");
    expect(ALIAS_DE_SECCION.textos).toBe("pagina");
    expect(ALIAS_DE_SECCION.cupones).toBe("promos");
    expect(ALIAS_DE_SECCION.anuncio).toBe("email");
  });
});

describe("lo que ve un editor", () => {
  it("su barra es exactamente lo que su rol puede abrir", () => {
    const suyas = navFor(true).flatMap((g) => g.sections.map((s) => s.key));
    expect(new Set(suyas)).toEqual(EDITOR_SECTIONS);
  });

  it("no hay pedidos ni dinero en su barra", () => {
    // No es sólo cosmética: las reglas de Firestore le rechazan esas lecturas,
    // así que una pestaña de más sería una pantalla rota.
    for (const s of ["pedidos", "clientes", "pagos", "ventas", "gastos", "analitica", "email", "negocio", "equipo", "registro", "costos", "produccion", "entregas"] as Section[]) {
      expect(EDITOR_SECTIONS.has(s), s).toBe(false);
    }
  });

  it("cada sección suya existe en el panel completo", () => {
    for (const s of EDITOR_SECTIONS) expect(SECCIONES, s).toContain(s);
  });
});

// Old accounting bookmarks stay useful; expenses now have their own admin-only view.
import { panelSearch, resolvePanelSection } from "../panelSearch";
describe("website-only administration", () => {
  it("opens analytics directly for administrators and keeps editor links and search restricted", () => {
    expect(GROUP_OF.analitica).toBe("tienda");
    expect(GROUP_OF.analitica).not.toBe(GROUP_OF.ventas);
    for (const key of ["analitica", "analytics", "metricas"]) {
      expect(resolvePanelSection(key, false)).toBe("analitica");
      expect(resolvePanelSection(key, true)).toBe("productos");
    }
    expect(panelSearch("instagram", false).some(row => row.section === "analitica")).toBe(true);
    expect(panelSearch("metricas", true)).toEqual([]);
    expect(navFor(true).flatMap(group => group.sections.map(section => section.key))).not.toContain("analitica");
  });
  it("redirects old accounting links while preserving editor restrictions", () => {
    expect(resolvePanelSection("contabilidad", false)).toBe("ventas");
    expect(resolvePanelSection("contabilidad", true)).toBe("productos");
    expect(resolvePanelSection("gastos", false)).toBe("gastos");
    expect(resolvePanelSection("gastos", true)).toBe("productos");
    expect(resolvePanelSection("socios", true)).toBe("promos");
    expect(resolvePanelSection("socios", false)).toBe("promos");
  });
  it("keeps finance and customer shortcuts private and searchable", () => {
    for (const [word, section] of [["caja","saldos"],["ganancia","rentabilidad"],["finanzas","finanzas"]]) {
      expect(panelSearch(word, false).some(hit => hit.section === section)).toBe(true);
      expect(panelSearch(word, true)).toEqual([]);
      expect(resolvePanelSection(section, true)).toBe("productos");
    }
    expect(panelSearch("recurrentes", false)[0]).toMatchObject({ section: "clientes", hash: "recompra" });
    expect(panelSearch("carrito", false)[0]).toMatchObject({ section: "email", hash: "automaticos" });
  });
  it("does not expose retired benefit actions", () => {
    expect(panelSearch("carnet", false)).toEqual([]);
    expect(panelSearch("carnet", true)).toEqual([]);
    expect(panelSearch("contabilidad", true)).toEqual([]);
    expect(panelSearch("conciliar", false)).toEqual([]);
    expect(panelSearch("proveedores", false).some(row => row.section === "gastos")).toBe(true);
    expect(panelSearch("proveedores", true)).toEqual([]);
  });
});



describe("dedicated email workspace", () => {
  it("keeps old email bookmarks while withholding subscriber access from editors", () => {
    expect(GROUP_OF.email).toBe("email");
    for (const old of ["email", "correos", "newsletter", "suscriptores", "anuncio"]) {
      expect(resolvePanelSection(old, false)).toBe("email");
      expect(resolvePanelSection(old, true)).toBe("productos");
    }
    expect(panelSearch("suscriptores", false).some(item => item.section === "email")).toBe(true);
    expect(panelSearch("suscriptores", true)).toEqual([]);
    expect(panelSearch("correo automatico", false).some(item => item.section === "email" && item.hash === "automaticos")).toBe(true);
  });
});
