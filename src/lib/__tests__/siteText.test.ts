import { describe, expect, it } from "vitest";

import { es } from "../i18n/messages/es";
import { en } from "../i18n/messages/en";
import {
  applyEdits,
  cleanOverrides,
  defaultText,
  EDITABLE_KEYS,
  EDITABLE_PREFIXES,
  isEditableKey,
  makeSiteText,
  MAX_TEXT_LEN,
  requiredVars,
  TEXT_GROUPS,
  validateOverride,
} from "../i18n/siteText";

describe("los dos diccionarios", () => {
  // Si uno gana una clave y el otro no, la pagina se queda a medio traducir y
  // el panel ensena un texto que no existe en el otro idioma.
  it("tienen exactamente las mismas claves", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });
});

describe("que se puede editar", () => {
  it("acepta las familias del alcance", () => {
    expect(isEditableKey("landing.hero.title")).toBe(true);
    expect(isEditableKey("faq.q1")).toBe(true);
    expect(isEditableKey("preorder.submit")).toBe(true);
  });

  // El checkout y la cuenta quedan fuera a proposito: sus palabras estan atadas
  // a la logica del cobro.
  it("deja fuera el flujo transaccional", () => {
    expect(isEditableKey("checkout.dateTentative")).toBe(false);
    expect(isEditableKey("account.title")).toBe(false);
    expect(isEditableKey("terms.contact.lead")).toBe(false);
  });

  it("no se traga una clave inventada aunque lleve un prefijo bueno", () => {
    expect(isEditableKey("landing.no.existe")).toBe(false);
    expect(isEditableKey("")).toBe(false);
  });

  it("las claves salen en el orden del diccionario, que es el de la pagina", () => {
    const orden = Object.keys(es).filter((k) => EDITABLE_KEYS.includes(k as never));
    expect(EDITABLE_KEYS).toEqual(orden);
    expect(EDITABLE_KEYS.length).toBeGreaterThan(100);
  });

  it("cada grupo del panel corresponde a un prefijo real y no sobra ninguno", () => {
    expect(TEXT_GROUPS.map((g) => g.prefix).sort()).toEqual([...EDITABLE_PREFIXES].sort());
    // Y entre todos cubren todas las claves editables: ninguna queda huerfana.
    const cubiertas = EDITABLE_KEYS.filter((k) => TEXT_GROUPS.some((g) => k.startsWith(g.prefix + ".")));
    expect(cubiertas.length).toBe(EDITABLE_KEYS.length);
  });
});

describe("la cadena de respaldo", () => {
  it("el texto cambiado gana", () => {
    const st = makeSiteText("es", { "landing.hero.title": { es: "Otra cosa" } });
    expect(st.t("landing.hero.title")).toBe("Otra cosa");
  });

  it("sin cambio, sale el del codigo en su idioma", () => {
    const st = makeSiteText("en", {});
    expect(st.t("landing.hero.title")).toBe(en["landing.hero.title"]);
    expect(makeSiteText("es", {}).t("landing.hero.title")).toBe(es["landing.hero.title"]);
  });

  it("un cambio en un idioma no pisa el otro", () => {
    const ov = { "landing.hero.title": { es: "Solo en espanol" } };
    expect(makeSiteText("es", ov).t("landing.hero.title")).toBe("Solo en espanol");
    expect(makeSiteText("en", ov).t("landing.hero.title")).toBe(en["landing.hero.title"]);
  });

  it("rellena las {variables} igual que el original", () => {
    const conVar = EDITABLE_KEYS.find((k) => requiredVars(k).length > 0);
    if (!conVar) return; // por si algun dia no queda ninguna en el alcance
    const v = requiredVars(conVar)[0];
    const nombre = v.slice(1, -1);
    const st = makeSiteText("es", { [conVar]: { es: `Quedan ${v} cosas` } });
    expect(st.t(conVar, { [nombre]: 7 })).toBe("Quedan 7 cosas");
  });

  it("un idioma que no existe cae en espanol en vez de romperse", () => {
    const st = makeSiteText("pt" as never, {});
    expect(st.locale).toBe("es");
    expect(st.t("landing.hero.title")).toBe(es["landing.hero.title"]);
  });
});

describe("validar un cambio antes de guardarlo", () => {
  it("deja pasar un texto normal", () => {
    expect(validateOverride("landing.hero.title", "es", "Medialunas de verdad")).toBeNull();
  });

  it("vaciar no es un error: es volver al original", () => {
    expect(validateOverride("landing.hero.title", "es", "")).toBeNull();
    expect(validateOverride("landing.hero.title", "es", "   ")).toBeNull();
  });

  it("rechaza una clave fuera del alcance", () => {
    expect(validateOverride("checkout.dateTentative", "es", "hola")).toMatch(/no es un texto/);
  });

  it("rechaza un idioma que no existe", () => {
    expect(validateOverride("landing.hero.title", "pt", "ola")).toMatch(/no es un idioma/);
  });

  it("rechaza pasarse de largo", () => {
    expect(validateOverride("landing.hero.title", "es", "x".repeat(MAX_TEXT_LEN + 1))).toMatch(/máximo/);
  });

  // Lo unico que de verdad rompe una pantalla.
  // store.minQty lleva DOS: "De {name} el pedido minimo es {n} unidades".
  it("con dos variables perdidas las nombra las dos", () => {
    expect(requiredVars("store.minQty")).toEqual(["{name}", "{n}"]);
    const err = validateOverride("store.minQty", "es", "Ese producto tiene un minimo");
    expect(err).toContain("{n}");
    expect(err).toContain("{name}");
    expect(validateOverride("store.minQty", "es", "De {name} el mínimo son {n}")).toBeNull();
    // Conservar solo una no alcanza.
    expect(validateOverride("store.minQty", "es", "El mínimo de {name}")).toContain("{n}");
  });

  it("rechaza un cambio que se come una {variable}, y dice cual", () => {
    const conVar = EDITABLE_KEYS.find((k) => requiredVars(k).length > 0);
    if (!conVar) return;
    const v = requiredVars(conVar)[0];
    expect(validateOverride(conVar, "es", "Un texto sin el hueco")).toContain(v);
    expect(validateOverride(conVar, "es", `Un texto con ${v} dentro`)).toBeNull();
  });
});

describe("limpiar lo que llega", () => {
  it("tira las claves desconocidas y los valores que no son texto", () => {
    const out = cleanOverrides({
      "landing.hero.title": { es: "Vale" },
      "checkout.dateTentative": { es: "Fuera" },
      "landing.no.existe": { es: "Fuera" },
      "faq.q1": { es: 42, en: "Bien" },
    });
    expect(out).toEqual({ "landing.hero.title": { es: "Vale" }, "faq.q1": { en: "Bien" } });
  });

  it("descarta los vacios, que significan volver al original", () => {
    expect(cleanOverrides({ "landing.hero.title": { es: "  ", en: "Algo" } })).toEqual({
      "landing.hero.title": { en: "Algo" },
    });
  });

  it("descarta en silencio lo que perdio una {variable}", () => {
    const conVar = EDITABLE_KEYS.find((k) => requiredVars(k).length > 0);
    if (!conVar) return;
    expect(cleanOverrides({ [conVar]: { es: "sin el hueco" } })).toEqual({});
  });

  it("aguanta basura sin lanzar", () => {
    expect(cleanOverrides(null)).toEqual({});
    expect(cleanOverrides("no")).toEqual({});
    expect(cleanOverrides({ "landing.hero.title": "no es un mapa" })).toEqual({});
  });
});

describe("defaultText", () => {
  it("devuelve lo que dice el codigo, por idioma", () => {
    expect(defaultText("es", "faq.q1")).toBe(es["faq.q1"]);
    expect(defaultText("en", "faq.q1")).toBe(en["faq.q1"]);
  });
});

describe("aplicar una tanda de cambios", () => {
  const K = "landing.hero.title" as const;
  const J = "faq.q1" as const;

  it("guarda lo nuevo y cuenta cuantos", () => {
    const r = applyEdits({}, [
      { key: K, locale: "es", text: "Uno" },
      { key: K, locale: "en", text: "One" },
    ]);
    expect(r.values).toEqual({ [K]: { es: "Uno", en: "One" } });
    expect(r.changed).toBe(2);
    expect(r.restored).toBe(0);
  });

  // Vaciar es la unica forma de deshacer, asi que tiene que BORRAR la entrada.
  // Si guardara "" en su sitio, la portada se quedaria con un hueco.
  it("vaciar borra el cambio y devuelve el original", () => {
    const r = applyEdits({ [K]: { es: "Uno", en: "One" } }, [{ key: K, locale: "es", text: "" }]);
    expect(r.values).toEqual({ [K]: { en: "One" } });
    expect(r.restored).toBe(1);
    expect(r.changed).toBe(0);
  });

  it("al vaciar el ultimo idioma, la clave se va entera", () => {
    const r = applyEdits({ [K]: { es: "Uno" } }, [{ key: K, locale: "es", text: "   " }]);
    expect(r.values).toEqual({});
    expect(r.restored).toBe(1);
  });

  it("vaciar algo que no estaba cambiado no cuenta como nada", () => {
    const r = applyEdits({}, [{ key: K, locale: "es", text: "" }]);
    expect(r.values).toEqual({});
    expect(r.changed + r.restored).toBe(0);
  });

  it("guardar lo mismo que ya estaba no cuenta como cambio", () => {
    const r = applyEdits({ [K]: { es: "Uno" } }, [{ key: K, locale: "es", text: "Uno" }]);
    expect(r.changed).toBe(0);
    expect(r.values).toEqual({ [K]: { es: "Uno" } });
  });

  it("no toca las otras claves ni el mapa que recibio", () => {
    const antes = { [J]: { es: "Otra" } };
    const r = applyEdits(antes, [{ key: K, locale: "es", text: "Uno" }]);
    expect(r.values[J]).toEqual({ es: "Otra" });
    expect(antes).toEqual({ [J]: { es: "Otra" } }); // sin efectos de lado
  });
});
