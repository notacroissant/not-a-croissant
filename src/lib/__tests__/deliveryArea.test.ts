import { describe, expect, it } from "vitest";
import { adminDeliveryAreaIssue, coverageConfig, deliveryAreaIssue, deliveryAreaMessage,
  deliveryCoverageLabel, deliveryCoveragePatchError, resolvedDeliveryBorough } from "../deliveryArea";

describe("trusted delivery geography", () => {
  it.each(["Kings", "Kings County", "New York", "New York County"])("accepts the county %s", county => {
    expect(deliveryAreaIssue({ state: "NY", county })).toBeNull();
  });
  it.each(["Brooklyn", "Manhattan"])("accepts explicit borough %s without a county component", borough => {
    expect(deliveryAreaIssue({ state: "New York", borough })).toBeNull();
  });
  it.each(["Queens County", "Bronx County", "Richmond County", "Albany County", "Erie County", "Suffolk County"])("rejects %s by default", county => {
    expect(deliveryAreaIssue({ state: "NY", county })).toBe("DELIVERY_OUTSIDE_AREA");
  });
  it("does not authorize from a New York city label, ZIP prefix or map pin", () => {
    const untrusted = { state: "NY", city: "Brooklyn", zip: "11211", lat: 40.7, lng: -73.9 };
    expect(deliveryAreaIssue(untrusted)).toBe("DELIVERY_AREA_UNVERIFIED");
  });
  it.each(["Queens County", "Albany County"])("fails closed for conflicting Brooklyn and %s", county => {
    expect(deliveryAreaIssue({ state: "NY", borough: "Brooklyn", county })).toBe("DELIVERY_AREA_UNVERIFIED");
  });
  it("uses county independently of a locality label", () => {
    expect(resolvedDeliveryBorough({ state: "NY", county: "New York County" })).toBe("Manhattan");
    expect(resolvedDeliveryBorough({ state: "NY", borough: "Brooklyn", county: "Kings County" })).toBe("Brooklyn");
  });
  it("keeps the verified state as the outer boundary", () => {
    expect(deliveryAreaIssue({ state: "NJ", borough: "Manhattan" })).toBe("DELIVERY_OUTSIDE_NY");
    expect(deliveryAreaIssue({ county: "Kings County" })).toBe("DELIVERY_AREA_UNVERIFIED");
    expect(deliveryAreaIssue(null)).toBe("DELIVERY_AREA_UNVERIFIED");
  });
});

describe("configured areas and staff exception", () => {
  it("uses the default only when the setting is absent and allows closing all areas", () => {
    expect(coverageConfig({}).deliveryBoroughs).toEqual(["Brooklyn", "Manhattan"]);
    expect(deliveryAreaIssue({ state: "NY", borough: "Brooklyn" }, { deliveryBoroughs: [] })).toBe("DELIVERY_OUTSIDE_AREA");
    expect(coverageConfig({ deliveryBoroughs: null }).deliveryBoroughs).toEqual([]);
  });
  it("honors an administrator's configured boroughs", () => {
    const config = { deliveryBoroughs: ["Queens"] };
    expect(deliveryAreaIssue({ state: "NY", county: "Queens County" }, config)).toBeNull();
    expect(deliveryAreaIssue({ state: "NY", borough: "Manhattan" }, config)).toBe("DELIVERY_OUTSIDE_AREA");
    expect(deliveryCoverageLabel(config, "en")).toBe("Queens");
    expect(deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", "en", config)).toContain("Queens");
  });
  it.each([null, "Brooklyn", ["Brooklyn", "Brooklyn"], ["New York"], ["NJ"]])("rejects malformed configuration %j", deliveryBoroughs => {
    expect(deliveryCoveragePatchError({ deliveryBoroughs })).not.toBeNull();
  });
  it("validates omitted, empty and allowed borough patches", () => {
    expect(deliveryCoveragePatchError({})).toBeNull();
    expect(deliveryCoveragePatchError({ deliveryBoroughs: [] })).toBeNull();
    expect(deliveryCoveragePatchError({ deliveryBoroughs: ["Brooklyn", "Manhattan"] })).toBeNull();
  });
  it("requires explicit staff approval outside coverage and never waives verified NY state", () => {
    const queens = { state: "NY", county: "Queens County" };
    expect(adminDeliveryAreaIssue(queens, false)).toBe("DELIVERY_OUTSIDE_AREA");
    expect(adminDeliveryAreaIssue(queens, true)).toBeNull();
    expect(adminDeliveryAreaIssue({ state: "NY" }, true)).toBeNull();
    expect(adminDeliveryAreaIssue({ state: "NJ", borough: "Brooklyn" }, true)).toBe("DELIVERY_OUTSIDE_NY");
    expect(adminDeliveryAreaIssue(null, true)).toBe("DELIVERY_AREA_UNVERIFIED");
  });
});
