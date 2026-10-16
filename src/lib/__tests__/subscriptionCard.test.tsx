// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { CATALOG_BY_ID } from "../catalog";
import SubscriptionCard from "@/components/portal/SubscriptionCard";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => "test", profile: { address: { line1: "Test" } } }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ catalog: Object.values(CATALOG_BY_ID) }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("@/components/ui/Icon", () => ({ IconLabel: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
let root: Root;
let host: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ subscription: { active: true, fulfillment: "delivery", items: { cf: 1 } }, upcoming: { generationAt: Date.parse("2026-10-19T13:00:00Z"), batchDate: "2026-10-23", pickupDate: "2026-10-23", deliveryDate: "2026-10-24", deliveryFeeCents: 1000 } }) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it("includes delivery in the estimate and explains confirmation before payment", async () => {
  await act(async () => root.render(<SubscriptionCard />));
  expect(host.textContent).toContain("$40.00");
  expect(host.textContent).toContain("Delivery: $10.00");
  expect(host.textContent).toContain("before payment");
  expect(host.textContent).toContain("October 24, 2026");
});
it("skips the next batch without pausing all subsequent weeks", async () => {
  await act(async () => root.render(<SubscriptionCard />));
  const button = [...host.querySelectorAll("button")].find(b => b.textContent === "Skip this scheduled week")!;
  await act(async () => button.click());
  const payload = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(payload).toMatchObject({ active: true, skipWeek: "2026-10-23" });
  expect(host.textContent).toContain("following weeks remain active");
});
