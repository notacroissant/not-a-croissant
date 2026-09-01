import { describe, expect, it } from "vitest";
import { comoInstalar, seOfrece, type Entorno } from "../instalarApp";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0 Mobile/15E148 Safari/604.1",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0.0.29.110",
  androidFacebook:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/128.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/es_LA]",
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/128.0 Mobile Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0 Safari/537.36",
};

const env = (userAgent: string, extra: Partial<Entorno> = {}): Entorno => ({
  userAgent,
  standalone: false,
  hayPrompt: false,
  ...extra,
});

describe("dónde SÍ se puede instalar", () => {
  it("Android, cuando el navegador ya ofreció el diálogo", () => {
    expect(comoInstalar(env(UA.androidChrome, { hayPrompt: true }))).toBe("android");
  });

  it("Android sin el diálogo todavía: no se ofrece un botón que no haría nada", () => {
    expect(comoInstalar(env(UA.androidChrome))).toBe("no-ofrecer");
  });

  it("iPhone en Safari: se explica dónde tocar, porque no hay API que pedir", () => {
    expect(comoInstalar(env(UA.iphoneSafari))).toBe("ios-safari");
  });

  it("iPhone en Chrome: tampoco se puede, hay que pasar por Safari", () => {
    expect(comoInstalar(env(UA.iphoneChrome))).toBe("ios-otro-navegador");
  });
});

describe("el caso que más importa en una pastelería", () => {
  it("dentro de Instagram no se puede, y se dice", () => {
    expect(comoInstalar(env(UA.iphoneInstagram))).toBe("navegador-de-app");
  });

  it("dentro de Facebook en Android, igual", () => {
    expect(comoInstalar(env(UA.androidFacebook))).toBe("navegador-de-app");
  });

  it("el navegador de la app manda sobre el sistema: en Instagram NO se dice «toca Compartir»", () => {
    // Es el fallo que deja a alguien buscando un botón que en esa pantalla no
    // existe: el iPhone está, pero el Compartir de Safari no.
    expect(comoInstalar(env(UA.iphoneInstagram))).not.toBe("ios-safari");
  });

  it("ni siquiera con el prompt de Android disponible", () => {
    expect(comoInstalar(env(UA.androidFacebook, { hayPrompt: true }))).toBe("navegador-de-app");
  });
});

describe("cuándo callarse", () => {
  it("ya instalada: nada que ofrecer, en cualquier teléfono", () => {
    for (const ua of [UA.iphoneSafari, UA.androidChrome, UA.iphoneInstagram]) {
      expect(comoInstalar(env(ua, { standalone: true, hayPrompt: true }))).toBe("ya-instalada");
    }
  });

  it("en escritorio no se ofrece: nadie quiere una pastelería en el escritorio del trabajo", () => {
    expect(comoInstalar(env(UA.mac, { hayPrompt: true }))).toBe("no-ofrecer");
  });

  it("sin user agent no se inventa nada", () => {
    expect(comoInstalar(env(""))).toBe("no-ofrecer");
  });

  it("seOfrece resume las dos formas de callarse", () => {
    expect(seOfrece("ya-instalada")).toBe(false);
    expect(seOfrece("no-ofrecer")).toBe(false);
    for (const c of ["android", "ios-safari", "ios-otro-navegador", "navegador-de-app"] as const) {
      expect(seOfrece(c), c).toBe(true);
    }
  });
});
