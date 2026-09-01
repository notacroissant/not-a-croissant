import { describe, it, expect } from "vitest";
import { ALIAS_DE_SECCION, EDITOR_SECTIONS, GROUP_OF, NAV, navFor, SECTION_INFO, type Section } from "../panelNav";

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

  it("las pastillas de un grupo caben en la fila de un teléfono", () => {
    // Esto decía "ningún grupo pasa de tres secciones", y era una suposición,
    // no una medida: las pastillas se reparten el ancho con flex:1, así que lo
    // que decide no es cuántas hay sino cuánto miden sus nombres.
    //
    // Medido en Chromium con los estilos de AdminPills: a 320px —el teléfono
    // más estrecho que se usa— cuatro pastillas dan 64px de caja cada una, y
    // una palabra de hasta ocho letras a 12,5px en negrita entra sin cortarse.
    // A cinco no se llega: serían 47px, y ahí ya no cabe ni "Equipo".
    for (const g of NAV) {
      expect(g.sections.length, g.key).toBeLessThanOrEqual(4);
      if (g.sections.length === 4) {
        for (const s of g.sections) expect(s.label.length, `${g.key} › ${s.label}`).toBeLessThanOrEqual(8);
      }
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

  it("la barra cabe en un teléfono", () => {
    expect(NAV.length).toBeLessThanOrEqual(5);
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
    expect(ALIAS_DE_SECCION.catalogo).toBe("productos");
    expect(ALIAS_DE_SECCION.textos).toBe("pagina");
    expect(ALIAS_DE_SECCION.cupones).toBe("promos");
    expect(ALIAS_DE_SECCION.anuncio).toBe("promos");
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
    for (const s of ["pedidos", "clientes", "pagos", "ventas", "gastos", "negocio", "equipo", "registro"] as Section[]) {
      expect(EDITOR_SECTIONS.has(s), s).toBe(false);
    }
  });

  it("cada sección suya existe en el panel completo", () => {
    for (const s of EDITOR_SECTIONS) expect(SECCIONES, s).toContain(s);
  });
});
