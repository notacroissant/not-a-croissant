import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Los textos editables, contra un Firestore de verdad (el emulador).
 *
 * Se salta solo cuando no hay emulador, para que `npm run test` siga siendo un
 * comando sin dependencias. Para correrlo:
 *
 *   java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-*.jar \
 *        --host=127.0.0.1 --port=8080 &
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   FIREBASE_ADMIN_PROJECT_ID=nac-emu \
 *   FIREBASE_ADMIN_CLIENT_EMAIL=emu@nac-emu.iam.gserviceaccount.com \
 *   FIREBASE_ADMIN_PRIVATE_KEY="$(openssl genrsa 2048)" \
 *   npx vitest run src/lib/__tests__/textsServer.emulator.test.ts
 *
 * Lo que sólo se puede comprobar aquí y no con un doble: que una clave con
 * PUNTOS ("landing.hero.title") vuelve como UNA entrada y no como tres mapas
 * anidados. Es la razón de escribir el mapa entero en vez de usar rutas con
 * punto, y ningún test en memoria lo habría notado.
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

import { applyEdits, cleanOverrides, defaultText, makeSiteText } from "../i18n/siteText";
import { es } from "../i18n/messages/es";

const K = "landing.hero.title" as const;
const F = "faq.q1" as const;

// La ruta real y el lector real, contra el emulador de Firestore.
let db: FirebaseFirestore.Firestore;
let getTextOverrides: () => Promise<Record<string, unknown>>;
let siteTextData: (l: "es" | "en") => Promise<{ locale: string; overrides: Record<string, unknown> }>;

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  const mod = await import("../i18n/textsServer");
  getTextOverrides = mod.getTextOverrides as never;
  siteTextData = mod.siteTextData as never;
  await db.doc("config/texts").delete().catch(() => {});
});

const write = async (values: unknown) =>
  db.doc("config/texts").set({ values, updatedAt: Date.now(), updatedBy: "test" });

describe.skipIf(!HAY_EMULADOR)("los textos, de punta a punta contra Firestore", () => {
  it("sin documento, salen los textos del codigo", async () => {
    expect(await getTextOverrides()).toEqual({});
    const st = makeSiteText("es", (await siteTextData("es")).overrides as never);
    expect(st.t(K)).toBe(es[K]);
  });

  // Lo que de verdad se queria comprobar aqui: una clave con PUNTOS
  // ("landing.hero.title") tiene que volver como UNA entrada, no como tres
  // mapas anidados. Es el motivo de escribir el mapa entero en vez de usar
  // rutas con punto.
  it("una clave con puntos vuelve entera, no anidada", async () => {
    await write({ [K]: { es: "Titular nuevo", en: "New headline" } });
    const ov = await getTextOverrides();
    expect(Object.keys(ov)).toEqual([K]);
    expect(ov[K]).toEqual({ es: "Titular nuevo", en: "New headline" });
    const crudo = (await db.doc("config/texts").get()).data()?.values;
    expect(Object.keys(crudo)).toEqual([K]); // y en el documento tambien
  });

  it("el idioma que se cambio gana, el otro sigue con el del codigo", async () => {
    await write({ [K]: { es: "Solo español" } });
    const ovES = (await siteTextData("es")).overrides;
    expect(makeSiteText("es", ovES as never).t(K)).toBe("Solo español");
    expect(makeSiteText("en", ovES as never).t(K)).toBe(defaultText("en", K));
  });

  it("borrar un idioma devuelve su original y deja el otro", async () => {
    await write({ [K]: { es: "Uno", en: "One" }, [F]: { es: "Pregunta" } });
    const { values } = applyEdits(await getTextOverrides() as never, [{ key: K, locale: "es", text: "" }]);
    await write(values);
    const ov = await getTextOverrides();
    expect(ov[K]).toEqual({ en: "One" });
    expect(ov[F]).toEqual({ es: "Pregunta" });
    expect(makeSiteText("es", ov as never).t(K)).toBe(es[K]); // volvio el original
  });

  it("vaciar el documento devuelve la pagina entera", async () => {
    await write({ [K]: { es: "Uno" }, [F]: { es: "Dos" } });
    await write({});
    expect(await getTextOverrides()).toEqual({});
    expect(makeSiteText("es", {}).t(K)).toBe(es[K]);
  });

  // Si alguien mete a mano una clave que no toca (por consola de Firebase, por
  // ejemplo), el lector la ignora en vez de dejarla llegar a la pantalla.
  it("una clave fuera del alcance guardada a mano se ignora al leer", async () => {
    await write({ "checkout.dateTentative": { es: "Colado" }, [K]: { es: "Bueno" } });
    const ov = await getTextOverrides();
    expect(Object.keys(ov)).toEqual([K]);
  });

  it("un documento con basura no rompe la pagina", async () => {
    // Firestore ni siquiera deja escribir una clave vacia, asi que la basura
    // posible es de este tipo: un valor con la forma equivocada.
    await write({ [K]: "no es un mapa", [F]: { es: 42, pt: "otro idioma" } });
    expect(await getTextOverrides()).toEqual({});
    expect(cleanOverrides(undefined)).toEqual({});
  });
});
