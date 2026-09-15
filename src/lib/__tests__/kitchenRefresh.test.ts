// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useKitchen } from "@/components/kitchen/useKitchen";
import { kitchenDemo } from "../kitchenDemo";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { uid: "admin" }, profile: { role: "admin" }, getToken: async () => "test-token" }) }));
let current: ReturnType<typeof useKitchen>;
let root: Root;
let host: HTMLDivElement;
const fetchMock = vi.fn<typeof fetch>();
const data = () => ({ ...kitchenDemo("2026-09-15"), syncedAt: Date.now() });
const response = () => new Response(JSON.stringify(data()), { status: 200 });
function Harness() {
  current = useKitchen("2026-09-15");
  return createElement("div", null,
    createElement("input", { "aria-label": "Nota", defaultValue: "Conservar" }),
    createElement("button", { disabled: current.stale || !!current.busy || current.refreshing }, "Marcar listo"));
}
beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-15T14:00:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  fetchMock.mockReset(); fetchMock.mockImplementation(async () => response());
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(createElement(Harness)); });
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("quiet kitchen refreshes", () => {
  it("keeps controls, input and focus steady during a background read", async () => {
    const button = host.querySelector("button")!;
    const input = host.querySelector("input")!;
    input.value = "Nota sin guardar"; input.focus();
    let finish!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(current.refreshing).toBe(false);
    expect(button.disabled).toBe(false);
    expect(host.querySelector("input")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Nota sin guardar");
    await act(async () => { finish(response()); });
    expect(host.querySelector("button")).toBe(button);
    expect(button.disabled).toBe(false);
  });

  it("holds a write lock until the subsequent snapshot arrives", async () => {
    let finish!: (value: Response) => void;
    fetchMock.mockImplementation(async (_url, options) => options?.method === "POST"
      ? new Response('{"ok":true}') : new Promise(resolve => { finish = resolve; }));
    const order = current.data!.orders[0];
    await act(async () => { expect(await current.change(order, "ready")).toBe(true); });
    expect(current.busy).toBe(order.id);
    expect(host.querySelector("button")!.disabled).toBe(true);
    await act(async () => { expect(await current.change(order, "ready")).toBe(false); });
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
    await act(async () => { finish(response()); });
    expect(current.busy).toBeNull();
    expect(host.querySelector("button")!.disabled).toBe(false);
  });

  it("retains the last data but pauses actions after a read failure", async () => {
    const before = current.data;
    fetchMock.mockRejectedValueOnce(new Error("Connection lost"));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(current.data).toBe(before);
    expect(current.error).toBe("Connection lost");
    expect(host.querySelector("button")!.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(current.error).toBe("");
    expect(host.querySelector("button")!.disabled).toBe(false);
  });

  it("stops background requests while hidden and refreshes on return", async () => {
    const calls = fetchMock.mock.calls.length;
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
  });
});
