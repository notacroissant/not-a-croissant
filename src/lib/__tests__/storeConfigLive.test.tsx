// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ subscribe: vi.fn(), unsubscribe: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: vi.fn(), onSnapshot: (...args: unknown[]) => state.subscribe(...args) }));
import { useStoreConfig } from "@/components/useStoreConfig";
let root: Root, host: HTMLDivElement;
let received: (snap: { data: () => unknown }) => void;
let failed: () => void;
let renders = 0;
function View() {
  const cfg = useStoreConfig(); renders++;
  return createElement("span", null, `${cfg.loading}:${cfg.error}:${cfg.preordersOpen}:${cfg.deliveryFeeCents}`);
}
function render(count = 1) { return act(async () => root.render(createElement("div", null, ...Array.from({ length: count }, (_, key) => createElement(View, { key }))))); }
function snapshot(data: unknown) { return act(async () => received({ data: () => data })); }
function response(data: unknown) { return new Response(JSON.stringify(data)); }
beforeEach(() => {
  vi.clearAllMocks(); renders = 0;
  state.subscribe.mockImplementation((_ref, next, error) => { received = next; failed = error; return state.unsubscribe; });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it("shares one listener and immediate HTTP request among three consumers", async () => {
  vi.mocked(fetch).mockResolvedValue(response({ preordersOpen: true, deliveryFeeCents: 750 }));
  await render(3);
  expect(state.subscribe).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(host.textContent).toBe("false:false:true:750".repeat(3));
  await render(1); expect(state.unsubscribe).not.toHaveBeenCalled();
  await render(0); expect(state.unsubscribe).toHaveBeenCalledTimes(1);
});
it("does not let a late HTTP response overwrite live closure or prices", async () => {
  let resolve!: (res: Response) => void;
  vi.mocked(fetch).mockReturnValue(new Promise(done => { resolve = done; }));
  await render(); await snapshot({ preordersOpen: false, deliveryFeeCents: 900 });
  await act(async () => resolve(response({ preordersOpen: true, deliveryFeeCents: 100 })));
  expect(host.textContent).toBe("false:false:false:900");
});
it("ignores identical snapshots without rerendering consumers", async () => {
  await render(); await snapshot({ preordersOpen: true }); const before = renders;
  await snapshot({ preordersOpen: true }); expect(renders).toBe(before);
});
it("fails closed and recovers after reconnecting without remounting the form", async () => {
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  await render(); await act(async () => failed());
  expect(host.textContent).toMatch(/^false:true:false:/);
  vi.mocked(fetch).mockResolvedValue(response({ preordersOpen: true, deliveryFeeCents: 800 }));
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(host.textContent).toBe("false:false:true:800");
});
it("aborts unused HTTP work and does not reuse an old open state on another visit", async () => {
  await render(); const signal = vi.mocked(fetch).mock.calls[0][1]?.signal;
  await snapshot({ preordersOpen: true }); const oldReceive = received;
  await render(0); expect(signal?.aborted).toBe(true);
  await render(); expect(host.textContent).toMatch(/^true:false:false:/);
  await act(async () => oldReceive({ data: () => ({ preordersOpen: true }) }));
  expect(host.textContent).toMatch(/^true:false:false:/);
});
it("keeps a successful live snapshot when the parallel HTTP request fails", async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(fetch).mockReturnValue(new Promise((_done, fail) => { reject = fail; }));
  await render(); await snapshot({ preordersOpen: true, deliveryFeeCents: 850 });
  await act(async () => reject(new Error("offline")));
  expect(host.textContent).toBe("false:false:true:850");
});
