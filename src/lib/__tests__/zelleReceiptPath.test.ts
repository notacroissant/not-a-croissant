import { describe, expect, it } from "vitest";
import { isZelleReceiptObjectPath, zelleReceiptPath } from "../zelleReceiptPath";

describe("versioned Zelle receipt objects", () => {
  it("creates a different object for every attempt while keeping the Storage filename contract", () => {
    const a = zelleReceiptPath("customer1", "order1", "jpg");
    const b = zelleReceiptPath("customer1", "order1", "jpg");
    expect(a).not.toBe(b);
    expect(a.split("/")).toHaveLength(4);
    expect(a.split("/")[3]).toBe("comprobante.jpg");
    expect(isZelleReceiptObjectPath(a, "customer1", "order1")).toBe(true);
    expect(isZelleReceiptObjectPath(b, "customer1", "order1")).toBe(true);
  });

  it("retains valid historical URLs", () => {
    expect(isZelleReceiptObjectPath("zelle-proofs/customer1/order1/comprobante.png", "customer1", "order1")).toBe(true);
  });

  it("ties every version to the exact uploader and order", () => {
    const path = zelleReceiptPath("customer1", "order1", "jpg");
    expect(isZelleReceiptObjectPath(path, "customer2", "order1")).toBe(false);
    expect(isZelleReceiptObjectPath(path, "customer1", "order2")).toBe(false);
    expect(isZelleReceiptObjectPath(path, "customer1", "order")).toBe(false);
  });

  it.each([
    "zelle-proofs/customer1/order1--fake/comprobante.jpg",
    "zelle-proofs/customer1/order1/another.jpg",
    "zelle-proofs/customer1/order1/extra/comprobante.jpg",
    "zelle-proofs/customer1/order1/comprobante.jpg/extra",
  ])("rejects arbitrary folders and filenames: %s", path => {
    expect(isZelleReceiptObjectPath(path, "customer1", "order1")).toBe(false);
  });
});
