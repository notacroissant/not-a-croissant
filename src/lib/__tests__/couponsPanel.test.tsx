// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
vi.mock("next/dynamic", () => ({ default: () => () => null }));
import CouponsTab from "@/components/admin/CouponsTab";
const coupon = { code: "PARTNER5", type: "fixed" as const, value: 500, active: true, minCents: 3000, usageLimit: 10, usedCount: 3, createdAt: 1, expiresAt: null, partner: "Partner" };
let node: HTMLDivElement, root: Root;
const actions = { list: vi.fn(async () => [coupon]), save: vi.fn(async () => true), remove: vi.fn(async () => true) };
beforeEach(async () => {
  vi.clearAllMocks();
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(createElement(CouponsTab, { actions })));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });
const click = async (text: string) => {
  const button = [...node.querySelectorAll('button')].find(b => b.textContent === text)!;
  expect(button).toBeTruthy(); await act(async () => button.click());
};
it('shows remaining uses and protects used coupons from deletion', () => {
  expect(node.textContent).toContain('7 restantes');
  expect(node.textContent).toContain('Partner');
  expect([...node.querySelectorAll('button')].some(b=>b.textContent==='Borrar')).toBe(false);
});
it('duplicates as a paused draft with an empty code', async () => {
  await click('Duplicar');
  expect((node.querySelector('input[pattern]') as HTMLInputElement).value).toBe('');
  expect((node.querySelector('input[type=checkbox]') as HTMLInputElement).checked).toBe(false);
  expect((node.querySelector('input[type=number]') as HTMLInputElement).value).toBe('5');
  expect(actions.save).not.toHaveBeenCalled();
});
it('editing keeps the identity and original redemption count', async () => {
  await click('Editar');
  expect((node.querySelector('input[pattern]') as HTMLInputElement).disabled).toBe(true);
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })));
  expect(actions.save).toHaveBeenCalledWith(expect.objectContaining({ code:'PARTNER5', value:500, editOnly:true, createOnly:false, partner:'Partner' }));
});
