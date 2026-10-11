import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * El juego de iconos, revisado como texto.
 *
 * No se puede renderizar aquí (no hay DOM en estos tests), pero lo que de verdad
 * se rompe en silencio es de forma, no de dibujo: un icono que trae su propio
 * color deja de obedecer a `currentColor` y se vuelve invisible sobre el fondo
 * contrario. A esta casa ya le pasó — el logotipo del pie era granate #490000
 * sobre granate #2e0808, un contraste de 1.1:1, y nadie lo vio hasta que alguien
 * miró el pie de la página. Estos tests son para que no vuelva a pasar.
 */

const SRC = readFileSync(
  fileURLToPath(new URL("../../components/ui/Icon.tsx", import.meta.url)),
  "utf8"
);

/** El bloque PATHS, que es donde viven los dibujos. */
const PATHS = SRC.slice(SRC.indexOf("const PATHS"), SRC.indexOf("export default function Icon"));

/** Los nombres declarados en la union `IconName`. */
const NOMBRES = [...SRC.matchAll(/^\s*\|\s*"([a-zA-Z]+)"/gm)].map((m) => m[1]);

describe("el juego de iconos", () => {
  it("declara un puñado de iconos y ninguno repetido", () => {
    expect(NOMBRES.length).toBeGreaterThanOrEqual(46);
    expect(new Set(NOMBRES).size).toBe(NOMBRES.length);
  });

  it("cada nombre declarado tiene su dibujo", () => {
    // TypeScript ya lo exige por el Record, pero si alguien afloja el tipo esto
    // sigue en pie, y además dice CUÁL falta en vez de un error de tipos largo.
    //
    // Se busca `\n  nombre:` a secas: los iconos de un solo trazo se escriben en
    // una línea (`check: <path … />,`) y los de varios en bloque. Las dos formas
    // son válidas y el test no tiene por qué opinar de cuál.
    for (const n of NOMBRES) {
      if (n === "medialuna") continue; // La marca renderiza la mascota oficial.
      expect(PATHS, `falta el dibujo de "${n}"`).toContain(`\n  ${n}:`);
    }
  });

  it("ningún dibujo trae color propio: el color lo pone quien lo usa", () => {
    const culpables = [...PATHS.matchAll(/^\s*<(path|circle|rect|line)[^/]*?(fill|stroke)=/gm)].map(
      (m) => m[0].trim().slice(0, 60)
    );
    expect(culpables, "un icono con color fijo se vuelve invisible sobre el fondo contrario").toEqual([]);
  });

  it("ningún dibujo trae su propio grosor de trazo", () => {
    // El grosor es del componente (`stroke = 1.7`), y ahí se puede subir para un
    // icono grande. Uno que lo fije por su cuenta rompe esa escala.
    expect(PATHS).not.toMatch(/^\s*<(path|circle|rect|line)[^/]*?strokeWidth=/m);
  });

  it("todos los dibujos son formas simples, sin texto ni imágenes incrustadas", () => {
    const etiquetas = new Set([...PATHS.matchAll(/<([a-z]+)/g)].map((m) => m[1]));
    for (const e of etiquetas) {
      expect(["path", "circle", "rect", "line", "polyline", "polygon", "ellipse"]).toContain(e);
    }
  });

  it("los que sacaron a los emoji están todos", () => {
    // La lista de ICONOS.md. Si alguno desaparece, vuelve un emoji del sistema.
    const DE_ICONOS_MD = [
      "medialuna", "alert", "flame", "paperclip", "tag", "phone", "mail", "image",
      "search", "note", "chat", "map", "moon", "settings", "download", "undo",
      "sparkle", "repeat", "gift", "bookmark", "mobile", "megaphone", "home", "globe",
    ];
    for (const n of DE_ICONOS_MD) expect(NOMBRES, `falta "${n}"`).toContain(n);
  });
});
