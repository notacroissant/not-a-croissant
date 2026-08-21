import { describe, expect, it } from "vitest";

import { contactKeyOf, customerKeyOf, isManualKey, MANUAL_KEY_PREFIX } from "../customerKey";
import { isAccountId, MANUAL_USER_ID, UNKNOWN_CUSTOMER_KEY } from "../userDelete";

const cafe = { userId: MANUAL_USER_ID, customerName: "Café Buenos Aires", customerEmail: "cafe@x.com", customerPhone: "(212) 555-1234" };
const maria = { userId: MANUAL_USER_ID, customerName: "María", customerEmail: "", customerPhone: "(646) 555-9999" };

describe("con qué se agrupa un cliente", () => {
  it("quien tiene cuenta, por su cuenta", () => {
    expect(customerKeyOf({ userId: "abc123DEF456ghi789JKL012", customerEmail: "a@b.c" })).toBe("abc123DEF456ghi789JKL012");
  });

  // El fallo que esto arregla: TODOS los pedidos manuales caían en la misma
  // clave y la pestaña los enseñaba como una sola persona.
  it("dos clientes manuales distintos ya no son la misma persona", () => {
    expect(customerKeyOf(cafe)).not.toBe(customerKeyOf(maria));
    expect(customerKeyOf(cafe)).toBe(MANUAL_KEY_PREFIX + "cafe@x.com");
    expect(customerKeyOf(maria)).toBe(MANUAL_KEY_PREFIX + "6465559999");
  });

  it("el email manda sobre el teléfono, y el teléfono sobre el nombre", () => {
    expect(contactKeyOf(cafe)).toBe("cafe@x.com");
    expect(contactKeyOf({ customerEmail: "", customerPhone: "2125551234", customerName: "Ana" })).toBe("2125551234");
    expect(contactKeyOf({ customerEmail: "", customerPhone: "", customerName: "Ana" })).toBe("ana");
  });

  // Desde que el campo formatea solo, el mismo número puede estar guardado de
  // dos formas. Sin normalizar saldrían dos fichas del mismo cliente.
  it("el mismo teléfono escrito de dos formas es el mismo cliente", () => {
    const a = customerKeyOf({ userId: MANUAL_USER_ID, customerPhone: "(212) 555-1234" });
    const b = customerKeyOf({ userId: MANUAL_USER_ID, customerPhone: "2125551234" });
    const c = customerKeyOf({ userId: MANUAL_USER_ID, customerPhone: "212-555-1234" });
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("el email no distingue mayúsculas", () => {
    expect(customerKeyOf({ userId: MANUAL_USER_ID, customerEmail: "  Cafe@X.com " })).toBe(MANUAL_KEY_PREFIX + "cafe@x.com");
  });

  it("un pedido sin nada por lo que reconocerlo cae en el cajón de siempre", () => {
    expect(customerKeyOf({ userId: MANUAL_USER_ID })).toBe(UNKNOWN_CUSTOMER_KEY);
    expect(customerKeyOf({})).toBe(UNKNOWN_CUSTOMER_KEY);
  });

  it("un @usuario de Instagram sirve como contacto", () => {
    // No es un teléfono, así que cae al nombre... salvo que esté en el campo
    // del teléfono, donde el obrador lo escribe a menudo.
    expect(customerKeyOf({ userId: MANUAL_USER_ID, customerPhone: "@lacafeteria", customerName: "La Cafetería" }))
      .toBe(MANUAL_KEY_PREFIX + "la cafetería");
  });
});

describe("qué es cada clave", () => {
  it("las de pedidos manuales se reconocen", () => {
    expect(isManualKey(customerKeyOf(cafe))).toBe(true);
    expect(isManualKey("abc123DEF456ghi789JKL012")).toBe(false);
  });

  // El botón de borrar cuenta sólo puede salir en cuentas de verdad. Una clave
  // manual lleva ":" y no pasa el filtro — por construcción, no por suerte.
  it("una ficha manual NUNCA se toma por una cuenta borrable", () => {
    expect(isAccountId(customerKeyOf(cafe))).toBe(false);
    expect(isAccountId(customerKeyOf(maria))).toBe(false);
    expect(isAccountId(MANUAL_KEY_PREFIX + "a".repeat(40))).toBe(false);
  });
});
