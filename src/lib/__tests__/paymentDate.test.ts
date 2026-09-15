import { describe, expect, it } from "vitest";
import { inPaymentWindow, newYorkDateTime, parseNewYorkDateTime, paymentDate, validPaymentDate } from "../paymentDate";
describe("income uses the actual payment date", () => {
  it("does not invent a payment date from creation or later edits", () => {
    expect(paymentDate({ createdAt: Date.now(), paymentEditedAt: Date.now() } as never)).toBeNull();
    expect(inPaymentWindow({}, 7, Date.now())).toBe(false);
    expect(inPaymentWindow({}, 0, Date.now())).toBe(true);
  });
  it("includes an old order paid today and excludes a new order paid outside the window", () => {
    const now = Date.parse("2026-09-15T20:00:00Z");
    expect(inPaymentWindow({ paidAt: now - 1_000 }, 1, now)).toBe(true);
    expect(inPaymentWindow({ paidAt: now - 8 * 86_400_000 }, 7, now)).toBe(false);
    expect(inPaymentWindow({ paidAt: now + 1_000 }, 7, now)).toBe(false);
  });
  it("uses the New York calendar across UTC midnight", () => {
    const now = Date.parse("2026-09-16T02:00:00Z");
    expect(inPaymentWindow({ paidAt: Date.parse("2026-09-15T22:00:00Z") }, 1, now)).toBe(true);
    expect(inPaymentWindow({ paidAt: Date.parse("2026-09-15T02:00:00Z") }, 1, now)).toBe(false);
  });
  it.each([["2026-01-15T09:30", "2026-01-15T14:30:00Z"], ["2026-07-15T09:30", "2026-07-15T13:30:00Z"]])("understands business-local time %s", (local, utc) => {
    expect(parseNewYorkDateTime(local)).toBe(Date.parse(utc));
    expect(newYorkDateTime(Date.parse(utc))).toBe(local);
  });
  it("rejects impossible daylight-saving times and invalid dates", () => {
    expect(parseNewYorkDateTime("2026-03-08T02:30")).toBeNull();
    expect(parseNewYorkDateTime("2026-02-31T09:00")).toBeNull();
    expect(validPaymentDate("2026-01-01")).toBe(false);
    expect(validPaymentDate(Date.now() + 86_400_000)).toBe(false);
  });
});
