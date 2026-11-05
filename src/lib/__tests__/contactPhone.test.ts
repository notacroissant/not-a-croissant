import { expect, it } from "vitest";
import { validContactPhone } from "../contactPhone";
import { contactErrors } from "../checkoutContact";
it.each(["", "   ", null, undefined, "123", "2125550100abc", "++12125550100", "0000000000", "+1234567890123456"])("rejects missing or malformed contact %s", phone => {
  expect(validContactPhone(phone)).toBe(false);
  expect(contactErrors({ phone }, false)).toContain("phone");
});
it.each(["2125550100", "(212) 555-0100", "+1 212 555 0100", "12125550100", "+34 612 345 678", "0034 612 345 678", "212-555-1234 ext. 8"])("accepts usable phone formats %s", phone => {
  expect(validContactPhone(phone)).toBe(true);
  expect(contactErrors({ phone }, false)).toEqual([]);
});
