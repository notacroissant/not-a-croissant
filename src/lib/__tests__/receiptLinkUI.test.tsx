// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({ user: { getIdToken: async () => "admin-token" } as { getIdToken: () => Promise<string> } | null }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
import ReceiptLink from "@/components/admin/accounting/ReceiptLink";
const id = "550e8400-e29b-41d4-a716-446655440000";
let host: HTMLDivElement, root: Root;
const downloads: { href: string; download: string }[] = [];
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  auth.user = { getIdToken: async () => "admin-token" }; downloads.length = 0;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("%PDF-1.7 fixture", { headers: { "Content-Type": "application/pdf" } })));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function(this: HTMLAnchorElement) { downloads.push({ href: this.href, download: this.download }); });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:private-test"), revokeObjectURL: vi.fn() }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const render = async (url: string) => { await act(async () => root.render(<ReceiptLink url={url} />)); };
it("downloads private references through admin auth and a temporary blob instead of exposing a bearer URL", async () => {
  await render(`nac-invoice:${id}`);
  expect(host.querySelector("a")).toBeNull();
  await act(async () => host.querySelector("button")!.click());
  expect(fetch).toHaveBeenCalledWith(`/api/admin/accounting/receipts?kind=invoice&id=${id}`, expect.objectContaining({ cache: "no-store", headers: { Authorization: "Bearer admin-token" } }));
  expect(downloads).toEqual([{ href: "blob:private-test", download: `comprobante-${id}.pdf` }]);
  expect(host.textContent).not.toContain("admin-token");
  await act(async () => { vi.advanceTimersByTime(60_000); }); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:private-test");
});
it("shows auth/download errors without navigation or a substitute public link", async () => {
  auth.user = null; await render(`nac-receipt:${id}`);
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("sesión"); expect(fetch).not.toHaveBeenCalled();
  auth.user = { getIdToken: async () => "admin-token" }; await render(`nac-receipt:${id}`);
  vi.mocked(fetch).mockResolvedValueOnce(new Response("denied", { status: 403 }));
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("descargar"); expect(downloads).toEqual([]);
});
it("keeps valid historical links and suppresses unknown schemes and hosts", async () => {
  await render("https://storage.googleapis.com/demo/old.jpg?token=legacy");
  expect(host.querySelector("a")?.rel).toBe("noopener noreferrer");
  expect(fetch).not.toHaveBeenCalled();
  await render("javascript:alert(1)"); expect(host.querySelector("a,button")).toBeNull();
  await render(`nac-receipt:${id}/../secret`); expect(host.querySelector("a,button")).toBeNull();
});
