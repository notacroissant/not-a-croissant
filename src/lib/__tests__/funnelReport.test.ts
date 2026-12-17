import { expect, it } from "vitest";
import { campaignIdFromUrl, campaignInput, campaignLink, emptyFunnel, type FunnelCampaign } from "../funnel";
import { buildFunnelReport, funnelChange, funnelCsv, funnelInsights, funnelPercent, funnelRange, openCarts } from "../funnelReport";
it("splits carts without an order by stage and excludes orders awaiting payment", () => {
  const counts = { visit: 30, cart: 20, checkout: 12, order: 5, paid: 1 };
  expect(openCarts(counts)).toEqual({ total: 15, share: "75%", beforeCheckout: 8, inCheckout: 7 });
  expect(openCarts({ ...counts, order: 20, checkout: 20 })?.total).toBe(0);
  expect(openCarts(emptyFunnel())).toBeNull();
  expect(openCarts({ ...counts, checkout: 4 })).toBeNull();
  expect(openCarts({ ...counts, checkout: 21 })).toBeNull();
});
const campaign: FunnelCampaign = { id: "12345678-1234-4567-89ab-123456789abc", name: "Instagram · bio", source: "instagram", landing: "/app", createdAt: 1 };
const now = Date.parse("2026-11-03T12:00:00Z");
it("uses adjacent New York calendar windows through DST and includes today only once", () => {
  expect(funnelRange(7, now)).toEqual({ from: "2026-10-28", to: "2026-11-03", previousFrom: "2026-10-21", previousTo: "2026-10-27" });
  expect(funnelRange(1, Date.parse("2026-11-01T03:59:00Z"))).toEqual({ from: "2026-10-31", to: "2026-10-31", previousFrom: "2026-10-30", previousTo: "2026-10-30" });
  expect(funnelRange(1, Date.parse("2026-11-01T07:00:00Z"))).toEqual({ from: "2026-11-01", to: "2026-11-01", previousFrom: "2026-10-31", previousTo: "2026-10-31" });
});
it("keeps unavailable history separate from measured zeroes and does not manufacture comparisons", () => {
  const r = buildFunnelReport(7, now, [{ date: "2026-11-01", counts: { visit: 4, paid: 1 } }], "2026-11-01", []);
  expect(r.timeline).toHaveLength(7); expect(r.previous.timeline).toHaveLength(7);
  expect(r.timeline.map(d => d.measured)).toEqual([false, false, false, false, true, true, true]);
  expect(r.totals.visit).toBe(4); expect(r.comparisonReady).toBe(false);
  expect(r.timeline.at(-1)).toMatchObject({ measured: true, counts: emptyFunnel() });
  expect(buildFunnelReport(7, now, [], null, []).timeline.every(d => !d.measured)).toBe(true);
});
it("separates periods, channels, devices and campaign results without backfilling old visits", () => {
  const r = buildFunnelReport(7, now, [
    { date: "2026-10-20", counts: { visit: 100 } },
    { date: "2026-10-21", counts: { visit: 10, paid: 2 }, sources: { instagram: { visit: 10, paid: 2 } }, campaigns: { [campaign.id]: { visit: 6, paid: 1 } } },
    { date: "2026-10-28", counts: { visit: 5, paid: 1 }, sources: { direct: { visit: 5, paid: 1 } } },
    { date: "2026-11-03", counts: { visit: 8, paid: 3 }, sources: { instagram: { visit: 8, paid: 3 } }, devices: { mobile: { visit: 8, paid: 3 } }, campaigns: { [campaign.id]: { visit: 8, paid: 3 }, unknown: { visit: 50 } } },
    { date: "2026-11-04", counts: { visit: 100 } },
  ], "2026-10-21", [campaign]);
  expect(r.comparisonReady).toBe(true); expect(r.totals).toMatchObject({ visit: 13, paid: 4 }); expect(r.previous.totals).toMatchObject({ visit: 10, paid: 2 });
  expect(r.sources.find(s => s.source === "instagram")?.counts.visit).toBe(8);
  expect(r.devices[0].counts.paid).toBe(3); expect(r.campaigns).toHaveLength(1);
  expect(r.campaigns[0]).toMatchObject({ counts: { visit: 8, paid: 3 }, previousCounts: { visit: 6, paid: 1 } });
});
it("avoids infinite changes or percentages without a denominator and qualifies low samples", () => {
  expect(funnelPercent(0, 0)).toBe("—"); expect(funnelChange(5, 0)).toBe("Sin base anterior"); expect(funnelChange(15, 10)).toContain("+50%");
  const r = buildFunnelReport(1, now, [{ date: "2026-11-03", counts: { visit: 8, cart: 6, checkout: 2 } }], "2026-11-03", []);
  const insights = funnelInsights(r);
  expect(insights[0].body).toContain("muestra tan pequeña");
  expect(insights[1].title).toContain("carrito a checkout"); expect(insights[1].body).toContain("4 de 6");
});
it("exports aggregates with missing-history flags and escapes formula-like campaign labels", () => {
  const r = buildFunnelReport(7, now, [{ date: "2026-11-03", counts: { visit: 2, paid: 1 } }], "2026-11-03", [{ ...campaign, name: '  =HYPERLINK("x")' }]);
  const csv = funnelCsv(r);
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain('"2026-10-28","no"'); expect(csv).toContain('"2026-11-03","si","2","0","0","0","1","50"');
  expect(csv).toContain('"\'  =HYPERLINK(""x"")"'); expect(csv).not.toContain("consentId"); expect(csv).not.toContain("userId");
});
it("allows only fixed destinations and opaque campaign ids, with names kept out of links", () => {
  const url = campaignLink(campaign); expect(new URL(url).origin).toBe("https://www.notacroissant.com"); expect(url).not.toContain("bio");
  expect(campaignIdFromUrl(url)).toBe(campaign.id); expect(campaignIdFromUrl("https://example.com?utm_campaign=private@email.com")).toBeUndefined();
  expect(campaignInput(campaign)).toMatchObject({ name: campaign.name, source: "instagram", landing: "/app" });
  for (const value of [{ ...campaign, landing: "https://evil.example" }, { ...campaign, landing: ["/app"] }, { ...campaign, source: "arbitrary" }, { ...campaign, name: "a@b.com" }]) expect(campaignInput(value)).toBeNull();
});
