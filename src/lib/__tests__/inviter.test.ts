import { describe, expect, it } from "vitest";
import { inviterLabel } from "../invites";

describe("inviterLabel", () => {
  it("usa el nombre cuando lo hay", () => {
    expect(inviterLabel("Luna")).toBe("Luna");
    expect(inviterLabel("  Luna   Pérez ")).toBe("Luna Pérez");
  });

  it("no deja pasar una dirección disfrazada de nombre", () => {
    // El objetivo entero es que la casilla no viaje en la invitación.
    expect(inviterLabel("luna@notacroissant.com")).toBe("");
    expect(inviterLabel("Luna <luna@notacroissant.com>")).toBe("");
  });

  it("prefiere no decir nada antes que decir la dirección", () => {
    expect(inviterLabel("")).toBe("");
    expect(inviterLabel("   ")).toBe("");
    expect(inviterLabel(null)).toBe("");
    expect(inviterLabel(undefined)).toBe("");
  });

  it("acota un nombre absurdamente largo", () => {
    expect(inviterLabel("N".repeat(200)).length).toBe(60);
  });
});
