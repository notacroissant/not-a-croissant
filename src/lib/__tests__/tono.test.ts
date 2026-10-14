import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The app speaks NEUTRAL Spanish (tú), not Rioplatense.
 *
 * This is a guard, not a style opinion: everything here was originally written
 * in voseo ("tocá", "tenés", "poné", "plata"), so without a test the dialect
 * creeps back one string at a time and the app ends up speaking two ways at
 * once — which reads worse than either one on its own.
 *
 * It scans the source, so it catches a regionalism wherever it lands: an i18n
 * value, a hardcoded label in the admin panel, an API error, an aria-label.
 */

const SRC = fileURLToPath(new URL("../../", import.meta.url)); // src/ on Windows and POSIX

/**
 * Word boundaries, Spanish-aware.
 *
 * JavaScript's `\b` only knows ASCII, so `\bponé\b` happily matches inside
 * "ponérselo" — it sees the accented "é" as a non-word character and calls the
 * gap a boundary. Every accented word here would produce false positives, so
 * the boundary is spelled out with the letters Spanish actually uses.
 */
const L = "a-záéíóúüñ";
const word = (w: string) => new RegExp(`(?<![${L}])${w}(?![${L}])`, "gi");

/** Regionalisms, each with the neutral form to use instead. */
const FORBIDDEN: { re: RegExp; use: string }[] = [
  // Pronoun + verb forms
  { re: word("vos"), use: "tú" },
  { re: word("tenés"), use: "tienes" },
  { re: word("podés"), use: "puedes" },
  { re: word("querés"), use: "quieres" },
  { re: word("sabés"), use: "sabes" },
  { re: word("hacés"), use: "haces" },
  { re: word("elegís"), use: "eliges" },
  { re: word("ponés"), use: "pones" },
  { re: word("decís"), use: "dices" },
  { re: word("venís"), use: "vienes" },
  { re: word("sos"), use: "eres" },
  // Imperatives (the voseo ones carry the accent on the last syllable)
  { re: word("tocá"), use: "toca" },
  { re: word("poné"), use: "pon" },
  { re: word("mirá"), use: "mira" },
  { re: word("escribí"), use: "escribe" },
  { re: word("dejá"), use: "deja" },
  { re: word("fijate"), use: "fíjate" },
  { re: word("acordate"), use: "recuerda" },
  { re: word("pedile"), use: "pídele" },
  { re: word("cargá"), use: "carga" },
  { re: word("revisá"), use: "revisa" },
  { re: word("andá"), use: "ve" },
  { re: word("buscá"), use: "busca" },
  { re: word("marcalo"), use: "márcalo" },
  { re: word("sacalo"), use: "quítalo" },
  { re: word("avisá"), use: "avisa" },
  { re: word("sumá"), use: "suma" },
  { re: word("entregá"), use: "entrega" },
  { re: word("elegí"), use: "elige" },
  { re: word("cobrá"), use: "cobra" },
  { re: word("agregá"), use: "agrega" },
  { re: word("cancelá"), use: "cancela" },
  { re: word("probá"), use: "prueba" },
  { re: word("usá"), use: "usa" },
  { re: word("abrí"), use: "abre" },
  { re: word("segu[íi]"), use: "sigue" },
  { re: word("contá"), use: "cuenta" },
  { re: word("pasá"), use: "pasa" },
  // Vocabulary
  { re: word("acá"), use: "aquí" },
  { re: word("plata"), use: "dinero" },
  { re: word("prolij[oa]s?"), use: "ordenado" },
  { re: word("celular"), use: "teléfono" },
];

/**
 * Files exempt from the scan.
 *
 * - This test names the forbidden words, so it would fail on itself.
 * - Product names and the brand's own copy are the owner's, not ours.
 * - `obrador` is deliberately kept as brand voice and is not on the list.
 */
const SKIP = new Set(["tono.test.ts"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !SKIP.has(name)) out.push(full);
  }
  return out;
}

describe("tono: español neutro en toda la app", () => {
  const files = walk(SRC);

  it("encuentra archivos para revisar", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("no quedó ningún regionalismo rioplatense", () => {
    const hits: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        for (const { re, use } of FORBIDDEN) {
          re.lastIndex = 0;
          const m = re.exec(line);
          if (m) {
            const rel = file.slice(SRC.length);
            hits.push(`${rel}:${i + 1}  «${m[0]}» → usar «${use}»\n    ${line.trim().slice(0, 110)}`);
          }
        }
      });
    }
    expect(hits.join("\n\n") || "sin regionalismos").toBe("sin regionalismos");
  });
});

