import { describe, expect, it } from "vitest";
import { nextWeeklyRun } from "../subscriptionSchedule";

describe("weekly schedule", () => {
  it.each([
    ["2026-10-16T16:00:00Z", "2026-10-19T13:00:00Z", "2026-10-23"],
    ["2026-10-19T12:59:59Z", "2026-10-19T13:00:00Z", "2026-10-23"],
    ["2026-10-19T13:00:00Z", "2026-10-26T13:00:00Z", "2026-10-30"],
    ["2026-12-31T23:00:00Z", "2027-01-04T13:00:00Z", "2027-01-08"],
  ])("matches the cron after %s", (now, next, batchDate) => {
    expect(nextWeeklyRun(Date.parse(now))).toEqual({ generationAt: Date.parse(next), batchDate });
  });
});
