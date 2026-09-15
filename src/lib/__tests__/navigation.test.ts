import { describe, expect, it } from "vitest";
import { panelSearch, resolvePanelSection } from "../panelSearch";
import { readKitchenLocation } from "../kitchenNavigation";

describe("finding tasks and preserving safe destinations", () => {
  it.each([
    ["cambiar precios", "productos"], ["cerrar tienda", "hoy"],
    ["INVITACIÓN", "equipo"], ["correo automatico", "correos"],
    ["contenido web", "pagina"], ["reembolso", "pedidos"],
  ])("finds %s without knowing the menu label", (q, section) => {
    expect(panelSearch(q, false).some(r => r.section === section)).toBe(true);
  });
  it("keeps administrative search destinations out of editor results", () => {
    for (const term of ["equipo", "acceso", "zelle", "cerrar tienda", "factura"]) {
      expect(panelSearch(term, true)).toEqual([]);
    }
  });
  it("restores old bookmarks and rejects unsupported sections", () => {
    expect(resolvePanelSection("textos", false)).toBe("pagina");
    expect(resolvePanelSection("equipo", false)).toBe("equipo");
    expect(resolvePanelSection("equipo", true)).toBe("productos");
    expect(resolvePanelSection("constructor", false)).toBe("hoy");
    expect(resolvePanelSection(null, false)).toBe("hoy");
  });
  it("opens the exact day and queue from the Today summary", () => {
    expect(readKitchenLocation("?date=2026-09-17&view=orders&filter=ready")).toEqual({ slot: "all", date: "2026-09-17", view: "orders", filter: "ready" });
  });
  it("rejects impossible dates and unrecognized queues", () => {
    expect(readKitchenLocation("?date=2026-02-30&view=html&filter=unsafe")).toEqual({ slot: "all", date: "", view: "production", filter: "all" });
  });
  it("follows today's date when no fixed date is in the URL", () => {
    expect(readKitchenLocation("?view=orders&filter=undated")).toEqual({ slot: "all", date: "", view: "orders", filter: "undated" });
  });
});
