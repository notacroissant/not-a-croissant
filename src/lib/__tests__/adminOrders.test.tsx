// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAdminOrders } from "@/components/admin/useAdminOrders";
import { panelSearch, resolvePanelSection } from "../panelSearch";

const mocks = vi.hoisted(() => ({ listeners: [] as { q: any[]; next: (value: any) => void; fail: () => void; off: ReturnType<typeof vi.fn> }[], getDocs: vi.fn(), getDoc: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, name: string) => name,
  query: (...args: unknown[]) => args,
  where: (...args: unknown[]) => ({ where: args }),
  orderBy: (...args: unknown[]) => ({ orderBy: args }),
  limit: (count: number) => ({ limit: count }),
  startAfter: (doc: unknown) => ({ after: doc }),
  getDocs: mocks.getDocs,
  getDoc: mocks.getDoc,
  onSnapshot: (q: any[], next: (value: any) => void, fail: () => void) => { const off = vi.fn(); mocks.listeners.push({ q, next, fail, off }); return off; },
}));
const row = (id: string, createdAt = 1, status = 0, paymentStatus = "pending") => ({ id, ref: { id }, data: () => ({ createdAt, status, paymentStatus }), exists: () => true });
const snapshot = (docs: ReturnType<typeof row>[], changes: any[] = []) => ({ docs, size: docs.length, docChanges: () => changes });
let root: Root, host: HTMLDivElement, feed: ReturnType<typeof useAdminOrders>;
function Probe({ enabled = true }: { enabled?: boolean }) { feed = useAdminOrders("admin", enabled); return null; }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); mocks.listeners.length = 0; mocks.getDocs.mockReset(); mocks.getDoc.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const start = async () => { await act(async () => root.render(createElement(Probe))); };

it("includes old work outside the recent window and deduplicates orders", async () => {
  await start();
  await act(async () => {
    mocks.listeners[0].next(snapshot([row("new", 1000, 4, "paid")]));
    mocks.listeners[1].next(snapshot([row("old", 1)]));
    mocks.listeners[2].next(snapshot([row("old", 1), row("old-delivered-unpaid", 2, 4)]));
  });
  expect(feed.ready).toBe(true);
  expect(feed.orders.map(order => order.id)).toEqual(["new", "old-delivered-unpaid", "old"]);
  expect(mocks.listeners[1].q).toContainEqual({ where: ["status", "in", [0, 1, 2, 3]] });
  expect(mocks.listeners[2].q).toContainEqual({ where: ["paymentStatus", "==", "pending"] });
});

it("pages historical rows without losing orders displaced by the live window", async () => {
  await start();
  const initial = Array.from({ length: 100 }, (_, index) => row(`recent-${index}`, 1000 - index));
  await act(async () => mocks.listeners[0].next(snapshot(initial)));
  await act(async () => mocks.listeners[0].next(snapshot([row("newer", 2000), ...initial.slice(0, 99)])));
  mocks.getDocs.mockResolvedValue(snapshot([row("historic", 1, 4, "paid")]));
  await act(async () => feed.loadHistory());
  expect(mocks.getDocs.mock.calls[0][0]).toContainEqual({ after: initial[99] });
  expect(mocks.getDocs.mock.calls[0][0]).toContainEqual({ limit: 100 });
  expect(feed.orders.map(order => order.id)).toContain("recent-99");
  expect(feed.orders.map(order => order.id)).toContain("historic");
  expect(feed.hasMoreHistory).toBe(false);
});

it("flags large operational lists and loads the next bounded chunk", async () => {
  await start();
  await act(async () => mocks.listeners[1].next(snapshot(Array.from({ length: 201 }, (_, index) => row(`open-${index}`)))));
  expect(feed.incompleteWork).toBe(true);
  expect(feed.orders).toHaveLength(200);
  await act(async () => feed.loadMoreWork());
  expect(mocks.listeners[1].off).toHaveBeenCalledOnce();
  expect(mocks.listeners[3].q).toContainEqual({ limit: 401 });
});

it("refreshes a loaded historical order when it leaves an operational query", async () => {
  await start();
  await act(async () => mocks.listeners[0].next(snapshot([row("finished", 10)])));
  mocks.getDoc.mockResolvedValue(row("finished", 10, 4, "paid"));
  // It has already moved outside recent history before being completed.
  await act(async () => mocks.listeners[0].next(snapshot([row("new", 20)])));
  await act(async () => mocks.listeners[1].next(snapshot([], [{ type: "removed", doc: row("finished", 10) }])));
  expect(feed.orders.find(order => order.id === "finished")).toMatchObject({ status: 4, paymentStatus: "paid" });
});

it("never subscribes for an editor and exposes operational read failures", async () => {
  await act(async () => root.render(createElement(Probe, { enabled: false })));
  expect(mocks.listeners).toHaveLength(0);
  await start();
  await act(async () => mocks.listeners[1].fail());
  expect(feed.error).toContain("No pudimos comprobar todos los pedidos pendientes");
});

it("makes costs and production searchable while keeping editor permissions and old links", () => {
  expect(panelSearch("packaging", false)[0].section).toBe("costos");
  expect(panelSearch("hornear", false)[0].section).toBe("produccion");
  expect(panelSearch("packaging", true)).toEqual([]);
  expect(resolvePanelSection("costos", true)).toBe("productos");
  expect(resolvePanelSection("catalogo", false)).toBe("productos");
});
