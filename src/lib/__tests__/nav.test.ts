import { describe, it, expect } from "vitest";
import { safeNext } from "../nav";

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
