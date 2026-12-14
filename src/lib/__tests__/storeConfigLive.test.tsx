// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useStoreConfig } from "@/components/useStoreConfig";

let root: Root, host: HTMLDivElement;
function View() {
  const cfg = useStoreConfig();
  return createElement("span", null, `${cfg.loading}:${cfg.error}:${cfg.preordersOpen}:${cfg.deliveryFeeCents}`);
}
function render(count = 1) {
  return act(async () => root.render(createElement("div", null, ...Array.from({ length: count }, (_, key) => createElement(View, { key })))));
}
function response(data: unknown) { return new Response(JSON.stringify(data)); }

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("shares one filtered API request among three consumers", async () => {
  vi.mocked(fetch).mockResolvedValue(response({ preordersOpen: true, deliveryFeeCents: 750 }));
  await render(3);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(host.textContent).toBe("false:false:true:750".repeat(3));
  await render(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  await render(0);
});

it("does not let a response from a previous visit reopen the shop", async () => {
  let resolve!: (res: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await render();
  await render(0);
  vi.mocked(fetch).mockResolvedValue(response({ preordersOpen: false, deliveryFeeCents: 900 }));
  await render();
  await act(async () => resolve(response({ preordersOpen: true, deliveryFeeCents: 100 })));
  expect(host.textContent).toBe("false:false:false:900");
});

it("preserves consistent public settings across identical API refreshes", async () => {
  // Each real fetch returns a new Response; reusing one consumes its body twice.
  vi.mocked(fetch).mockImplementation(async () => response({ preordersOpen: true }));
  await render();
  const initial = host.textContent;
  expect(initial).toMatch(/^false:false:true:/);
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(host.textContent).toBe(initial);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("fails closed while offline and recovers when the connection returns", async () => {
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  await render();
  expect(host.textContent).toMatch(/^false:true:false:/);
  vi.mocked(fetch).mockResolvedValue(response({ preordersOpen: true, deliveryFeeCents: 800 }));
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(host.textContent).toBe("false:false:true:800");
});

it("aborts unused API requests and never reuses an open state on another visit", async () => {
  await render();
  const signal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal;
  await render(0);
  expect(signal?.aborted).toBe(true);
  await render();
  expect(host.textContent).toMatch(/^true:false:false:/);
});

it("closes the shop after a later API failure instead of trusting stale open data", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(response({ preordersOpen: true, deliveryFeeCents: 850 }));
  await render();
  expect(host.textContent).toBe("false:false:true:850");
  vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(host.textContent).toMatch(/^false:true:false:/);
});
