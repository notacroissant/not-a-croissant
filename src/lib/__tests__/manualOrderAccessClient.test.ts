// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { forgetManualOrderAccess, manualOrderPrivateUrl, readManualOrderAccess, rememberManualOrderAccess } from "../manualOrderAccessClient";
const access = { orderId: "order-a", token: "a".repeat(43) };
const url = (path: string) => new URL(path, "https://www.notacroissant.com");
beforeEach(() => sessionStorage.clear());
it("keeps independent session access to multiple orders", () => {
  rememberManualOrderAccess(access, sessionStorage);
  rememberManualOrderAccess({ orderId: "order-b", token: "b".repeat(43) }, sessionStorage);
  expect(readManualOrderAccess(url("/complete-order?order=order-a"), sessionStorage)).toEqual(access);
  expect(readManualOrderAccess(url("/complete-order?order=order-b"), sessionStorage)?.orderId).toBe("order-b");
});
it("preserves only known same-order navigation anchors with a stored private grant", () => {
  rememberManualOrderAccess(access, sessionStorage);
  expect(readManualOrderAccess(url("/complete-order?order=order-a#order-payment"), sessionStorage)).toEqual(access);
  expect(readManualOrderAccess(url("/complete-order?order=order-a#order-details"), sessionStorage)).toEqual(access);
  expect(readManualOrderAccess(url("/complete-order?order=order-a#unexpected"), sessionStorage)).toBeNull();
  expect(readManualOrderAccess(url("/complete-order?order=order-b#order-payment"), sessionStorage)).toBeNull();
  sessionStorage.clear();
  expect(readManualOrderAccess(url("/complete-order?order=order-a#order-payment"), sessionStorage)).toBeNull();
});
it("cannot recover a stripped URL in a different session", () => {
  expect(readManualOrderAccess(url("/complete-order?order=order-a"), sessionStorage)).toBeNull();
});
it("copies an original link which works without browser storage", () => {
  const link = manualOrderPrivateUrl(access, "https://www.notacroissant.com", "es");
  expect(readManualOrderAccess(new URL(link), sessionStorage)).toEqual(access);
  expect(new URL(link).searchParams.has("token")).toBe(false);
});
it("does not fall back to another order or a malformed fragment", () => {
  sessionStorage.setItem("nac_manual_complete", JSON.stringify(access));
  expect(readManualOrderAccess(url("/complete-order?order=other"), sessionStorage)).toBeNull();
  expect(readManualOrderAccess(url("/complete-order#bad-link"), sessionStorage)).toBeNull();
});
it("supports previous sessions and removes denied access without affecting another order", () => {
  sessionStorage.setItem("nac_manual_complete", JSON.stringify(access));
  expect(readManualOrderAccess(url("/complete-order?order=order-a"), sessionStorage)).toEqual(access);
  rememberManualOrderAccess(access, sessionStorage);
  const other = { orderId: "order-b", token: "b".repeat(43) };
  rememberManualOrderAccess(other, sessionStorage);
  forgetManualOrderAccess(access, sessionStorage);
  expect(readManualOrderAccess(url("/complete-order?order=order-a"), sessionStorage)).toBeNull();
  expect(readManualOrderAccess(url("/complete-order?order=order-b"), sessionStorage)).toEqual(other);
});
