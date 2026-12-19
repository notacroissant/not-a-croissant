// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { User } from "firebase/auth";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CartReminder, { CancelEmptyCartReminder } from "@/components/portal/CartReminder";

const user = { uid: "verified", emailVerified: true, getIdToken: async () => "test-only" } as User;
let hasItems = true;
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user, isGuest: false }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ hydrated: true, hasItems }) }));
let host: HTMLDivElement, root: Root;
const render = async () => act(async () => {
  root.render(<><CancelEmptyCartReminder />{hasItems && <CartReminder locale="es" user={user} />}</>);
});
beforeEach(() => {
  hasItems = true;
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => Response.json({ available: true, checked: init.method === "POST" })));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("does not opt in on render, requests only one email and can cancel it", async () => {
  await render();
  const input = host.querySelector("input")!;
  expect(input.checked).toBe(false);
  expect(host.textContent).toContain("Un solo correo en 24 horas");
  expect(vi.mocked(fetch).mock.calls.map(c => c[1]?.method)).toEqual(["GET"]);
  await act(async () => input.click());
  expect(input.checked).toBe(true);
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual({ consent: true, locale: "es" });
  await act(async () => input.click());
  expect(input.checked).toBe(false);
  expect(vi.mocked(fetch).mock.calls.map(c => c[1]?.method)).toEqual(["GET", "POST", "DELETE"]);
});
it("withdraws the request when the basket is emptied", async () => {
  await render();
  await act(async () => host.querySelector("input")!.click());
  hasItems = false;
  await render();
  expect(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.method).toBe("DELETE");
});
it("stays hidden when unavailable and never starts a subscription", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ available: false, checked: false }));
  await render();
  expect(host.querySelector("input")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("does not report success when the server rejects the change", async () => {
  await render();
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 403 }));
  await act(async () => host.querySelector("input")!.click());
  expect(host.querySelector("input")?.checked).toBe(false);
  expect(host.querySelector("[role=alert]")).toBeTruthy();
});
