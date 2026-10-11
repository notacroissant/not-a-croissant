// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({ uid: "admin" as string | null, admin: true, token: vi.fn(async () => "test-token") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: auth.uid ? { uid: auth.uid } : null, isAdmin: auth.admin, getToken: auth.token }) }));
import PromotionAnalytics from "@/components/admin/PromotionAnalytics";
import { promotionOrder } from "../promotionMetrics";
import type { Order } from "../types";
let node: HTMLDivElement, root: Root;
const row = (id: string, paid = false) => promotionOrder({ id, orderNum: id, couponCode: "TEST", totalCents: 3000, discountCents: 300, createdAt: 100, paymentStatus: paid ? "paid" : "pending" } as Order, id);
const render = () => act(async () => root.render(createElement(PromotionAnalytics, { coupons: [] })));
const button = (name: string) => [...node.querySelectorAll('button')].find(b => b.textContent === name)!;
beforeEach(() => {
  auth.uid = "admin"; auth.admin = true; auth.token.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn());
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });
it("automatically loads all pages, deduplicates orders and only then enables exports", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ orders: [row("a", true)], nextCursor: "a", asOf: 1000, scanned: 250, excluded: 1 })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ orders: [row("a", true), row("b")], nextCursor: null, asOf: 1000, scanned: 10, excluded: 0 })));
  await render();
  expect(fetch).toHaveBeenCalledTimes(2); expect(String(vi.mocked(fetch).mock.calls[1][0])).toContain("cursor=a");
  expect(node.textContent).toContain("Historial consultado completo · 260");
  expect(node.textContent).toContain("2 pedidos creados con código");
  expect(button("Exportar resumen CSV").disabled).toBe(false);
});
it("keeps partial data visibly partial and blocks exports after a page fails", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ orders: [row("a")], nextCursor: "a", asOf: 1000, scanned: 250, excluded: 0 })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Consulta interrumpida" }), { status: 503 }));
  await render();
  expect(node.textContent).toContain("Consulta interrumpida");
  expect(button("Exportar resumen CSV").disabled).toBe(true);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ orders: [row("b", true)], nextCursor: null, asOf: 1000, scanned: 1, excluded: 0 })));
  await act(async () => button("Continuar la consulta").click());
  expect(node.textContent).toContain("Historial consultado completo · 251");
  expect(button("Exportar pedidos CSV").disabled).toBe(false);
});
it("does not request financial data for an editor or after sign-out", async () => {
  auth.admin = false; await render(); expect(fetch).not.toHaveBeenCalled(); expect(node.textContent).toContain("requiere acceso");
  auth.uid = null; await render(); expect(fetch).not.toHaveBeenCalled();
});
it("discards late financial responses when the account changes", async () => {
  let resolve!: (value: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await render(); auth.uid = null; auth.admin = false; await render();
  await act(async () => resolve(new Response(JSON.stringify({ orders: [row("PRIVATE", true)], nextCursor: null, scanned: 1, excluded: 0, asOf: 1000 }))));
  expect(node.textContent).not.toContain("PRIVATE"); expect(node.textContent).toContain("requiere acceso");
});
