import { describe, expect, it } from "vitest";

import { formatPhoneDisplay, formatPhoneInput, looksLikePhone, phoneDigits, telHref } from "../phone";

describe("escribir un teléfono", () => {
  it("se va formateando mientras se teclea", () => {
    expect(formatPhoneInput("2")).toBe("2");
    expect(formatPhoneInput("212")).toBe("212");
    expect(formatPhoneInput("2125")).toBe("(212) 5");
    expect(formatPhoneInput("212555")).toBe("(212) 555");
    expect(formatPhoneInput("2125551234")).toBe("(212) 555-1234");
  });

  it("da igual cómo lo escriba la persona", () => {
    for (const s of ["2125551234", "212-555-1234", "(212)5551234", "212 555 1234"]) {
      expect(formatPhoneInput(s)).toBe("(212) 555-1234");
    }
  });

  it("el 1 de país se conserva delante", () => {
    expect(formatPhoneInput("12125551234")).toBe("1 (212) 555-1234");
  });

  // Muchos pedidos llegan por Instagram, y ahí el @ ES el contacto. Formatearlo
  // como número lo destrozaría.
  it("un @usuario de Instagram se deja en paz", () => {
    expect(formatPhoneInput("@lacafeteria")).toBe("@lacafeteria");
    expect(formatPhoneInput("Juana IG")).toBe("Juana IG");
    expect(looksLikePhone("@lacafeteria")).toBe(false);
  });

  it("un número de fuera de EEUU se deja como esté", () => {
    // Inventarle formato americano a un +54 argentino sería enseñarlo mal.
    expect(formatPhoneInput("+54 11 4444 5555")).toBe("+54 11 4444 5555");
    expect(formatPhoneInput("541144445555x")).toBe("541144445555x");
  });

  it("borrarlo entero lo deja vacío, no en (", () => {
    expect(formatPhoneInput("")).toBe("");
    expect(formatPhoneInput("()-")).toBe("");
  });
});

describe("enseñar un teléfono guardado", () => {
  it("uno completo sale bonito", () => {
    expect(formatPhoneDisplay("2125551234")).toBe("(212) 555-1234");
    expect(formatPhoneDisplay("12125551234")).toBe("1 (212) 555-1234");
  });

  // A medio formatear, en una ficha, se lee como un dato roto.
  it("uno incompleto sale tal cual", () => {
    expect(formatPhoneDisplay("2125")).toBe("2125");
  });

  it("lo que no es un teléfono sale tal cual", () => {
    expect(formatPhoneDisplay("@lacafeteria")).toBe("@lacafeteria");
    expect(formatPhoneDisplay(null)).toBe("");
  });
});

describe("llamar", () => {
  it("el enlace va sin paréntesis ni espacios", () => {
    expect(telHref("(212) 555-1234")).toBe("tel:2125551234");
    expect(telHref("+54 11 4444 5555")).toBe("tel:+541144445555");
  });

  it("sin número suficiente, no hay enlace", () => {
    expect(telHref("@lacafeteria")).toBeNull();
    expect(telHref("212")).toBeNull();
    expect(telHref(null)).toBeNull();
  });

  it("phoneDigits deja sólo dígitos", () => {
    expect(phoneDigits("+1 (212) 555-1234")).toBe("12125551234");
  });
});
