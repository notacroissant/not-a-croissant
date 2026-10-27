import { describe, expect, it } from "vitest";
import { newYorkInput, parseNewYorkInput } from "@/components/admin/email/emailDates";

describe("New York email schedules", () => {
  it("uses the business time zone before and after daylight saving transitions", () => {
    expect(parseNewYorkInput("2026-10-28T10:30")).toBe(Date.parse("2026-10-28T14:30:00Z"));
    expect(parseNewYorkInput("2026-11-04T10:30")).toBe(Date.parse("2026-11-04T15:30:00Z"));
    expect(newYorkInput(Date.parse("2026-11-04T15:30:00Z"))).toBe("2026-11-04T10:30");
  });
  it("rejects impossible dates, skipped and ambiguous hours instead of silently moving a send", () => {
    expect(() => parseNewYorkInput("2026-02-30T10:30")).toThrow("válidas");
    expect(() => parseNewYorkInput("2027-03-14T02:30")).toThrow("no existe");
    expect(() => parseNewYorkInput("2026-11-01T01:30")).toThrow("se repite");
    expect(() => parseNewYorkInput("2026-10-28")).toThrow("válidas");
  });
});
