import { describe, expect, it } from "vitest";
import { checkoutAddressCopy, checkoutAddressIssue, checkoutAddressKey } from "../checkoutGuidance";

describe("actionable checkout address errors", () => {
  it.each([
    ["Falta el número de la calle: sin él sólo se sabe la cuadra.", "number"],
    ["Falta el código postal.", "zip"],
    ["Google no encuentra esa dirección. Revisa la calle, el número y el código postal.", "not-found"],
    ["Google no encontró esa dirección exacta y devolvió la más parecida. Compruébala.", "approximate"],
    ["Google ubica esa dirección por aproximación, no en un portal concreto.", "approximate"],
  ])("recognizes the original API message: %s", (error, expected) => {
    expect(checkoutAddressIssue({ error })).toBe(expected);
  });
  it("does not misclassify payment, retry, promotion or unknown errors", () => {
    for (const response of [null, [], "address", { error: "Sin permiso" }, { error: "Tu pedido se está procesando. Vuelve a intentarlo en unos segundos.", retryable: true }, { error: "Esa fecha ya está completa" }, { error: "toString" }]) {
      expect(checkoutAddressIssue(response)).toBeNull();
    }
  });
  it("supports a structured address error without trusting arbitrary field selectors", () => {
    expect(checkoutAddressIssue({ code: "ADDRESS_UNCONFIRMED", field: "zip" })).toBe("zip");
    const kind = checkoutAddressIssue({ code: "ADDRESS_UNCONFIRMED", field: "script" });
    expect(checkoutAddressCopy(kind!, "en").field).toBe("street");
  });
  it("shows an action in both languages and binds errors only to the failed address", () => {
    expect(checkoutAddressCopy("approximate", "es").action).toBe("Revisar dirección");
    expect(checkoutAddressCopy("approximate", "en").message).toContain("building number");
    expect(checkoutAddressCopy("zip", "es").field).toBe("zip");
    const key = checkoutAddressKey({ line1: "123 Main St", city: "New York", zip: "10001" });
    expect(checkoutAddressKey({ line1: "123 Main St ", city: "New York", zip: "10001" })).toBe(key);
    expect(checkoutAddressKey({ line1: "125 Main St", city: "New York", zip: "10001" })).not.toBe(key);
  });
});
