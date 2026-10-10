import { describe, it, expect } from "vitest";
import { safeNext, loginUrl, isRouteWithin } from "../nav";

describe("safeNext", () => {
  it("deja pasar las rutas de la app", () => {
    expect(safeNext("/app/orders")).toBe("/app/orders");
    expect(safeNext("/app/admin?tab=pedidos")).toBe("/app/admin?tab=pedidos");
    expect(safeNext("/app/my-orders")).toBe("/app/my-orders"); // el guion no molesta
    expect(safeNext("/")).toBe("/");
  });

  it("no deja salir del dominio", () => {
    // El caso real: probado en Chromium, el navegador aterrizaba en evil.example.
    expect(safeNext("//evil.example")).toBe("/app");
    expect(safeNext("//evil.example/login")).toBe("/app");
    expect(safeNext("https://evil.example")).toBe("/app");
    expect(safeNext("http://evil.example")).toBe("/app");
    // La barra invertida: varios navegadores la tratan como la normal.
    expect(safeNext("/\\evil.example")).toBe("/app");
  });

  it("rechaza esquemas y rutas relativas", () => {
    expect(safeNext("javascript:alert(1)")).toBe("/app");
    expect(safeNext("app/orders")).toBe("/app");
    expect(safeNext("")).toBe("/app");
    expect(safeNext(null)).toBe("/app");
    expect(safeNext(undefined)).toBe("/app");
  });

  it("rechaza caracteres de control, que parten la URL en dos", () => {
    expect(safeNext("/app\nhttps://evil.example")).toBe("/app");
    expect(safeNext("/app\r\nLocation: https://evil.example")).toBe("/app");
    expect(safeNext("/app\tx")).toBe("/app");
  });

  it("respeta el destino por defecto que le pasen", () => {
    expect(safeNext("//evil.example", "/")).toBe("/");
  });
});

describe("login destination and route boundaries", () => {
  it("keeps the order and other parameters through the login URL", () => {
    const url = new URL(loginUrl("/app/pay", "?order=order-123&method=zelle", "#payment"), "https://www.notacroissant.com");
    expect(safeNext(url.searchParams.get("next"))).toBe("/app/pay?order=order-123&method=zelle#payment");
    expect(new URL(loginUrl("//elsewhere.example"), "https://www.notacroissant.com").searchParams.get("next")).toBe("/app");
  });

  it("keeps My orders separate from the order form, including trailing slashes", () => {
    expect(isRouteWithin("/app/orders", "/app/order")).toBe(false);
    expect(isRouteWithin("/app/orders/", "/app/order")).toBe(false);
    expect(isRouteWithin("/app/order/", "/app/order")).toBe(true);
    expect(isRouteWithin("/app/admin/orders", "/app/admin")).toBe(true);
  });
});
