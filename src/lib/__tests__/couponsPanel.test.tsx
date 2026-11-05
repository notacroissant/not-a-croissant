// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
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
  expect((node.querySelector('input[name=promotion-active]') as HTMLInputElement).checked).toBe(false);
  expect((node.querySelector('input[type=number]') as HTMLInputElement).value).toBe('5');
  expect(actions.save).not.toHaveBeenCalled();
});
it('editing keeps the identity and original redemption count', async () => {
  await click('Editar');
  expect((node.querySelector('input[pattern]') as HTMLInputElement).disabled).toBe(true);
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })));
  expect(actions.save).toHaveBeenCalledWith(expect.objectContaining({ code:'PARTNER5', value:500, editOnly:true, createOnly:false, partner:'Partner' }));
});

it('opens a campaign template without saving or activating it', async () => {
  const button = [...node.querySelectorAll('button')].find(b => b.textContent?.includes('10% · mínimo $30 · 50 usos'))!;
  await act(async () => button.click());
  expect((node.querySelector('input[pattern]') as HTMLInputElement).value).toBe('');
  expect((node.querySelector('input[name=promotion-active]') as HTMLInputElement).checked).toBe(false);
  expect((node.querySelector('input[value=percent]') as HTMLInputElement).checked).toBe(true);
  expect(node.textContent).toContain('$27.00');
  expect(actions.save).not.toHaveBeenCalled();
});

it('simulates the actual fixed discount and enforces its items minimum', async () => {
  await click('Editar');
  expect(node.querySelector('dialog dl')?.textContent).toContain('−$5.00');
  expect(node.querySelector('dialog dl')?.textContent).toContain('$25.00');
  const input = [...node.querySelectorAll('dialog label')].find(l => l.textContent?.startsWith('Productos de ejemplo'))!.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '29');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(node.querySelector('dialog dl')?.textContent).toContain('−$0.00');
  expect(node.querySelector('dialog dl')?.textContent).toContain('$29.00');
  expect(actions.save).not.toHaveBeenCalled();
});

it('keeps the editor and entered values when saving fails', async () => {
  actions.save.mockRejectedValueOnce(new Error('Ese código ya existe.'));
  await click('Editar');
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(node.querySelector('dialog[open]')).toBeTruthy();
  expect(node.querySelector('dialog [role=alert]')?.textContent).toContain('Ese código ya existe.');
  expect((node.querySelector('input[pattern]') as HTMLInputElement).value).toBe('PARTNER5');
  expect(node.querySelector('[role=status]')).toBeNull();
});

it('configures the first-purchase combination as an editable paused draft', async () => {
  const button = [...node.querySelectorAll('button')].find(b => b.textContent?.includes('$5 en cada pedido'))!;
  await act(async () => button.click());
  expect(node.querySelector('dialog')?.textContent).toContain('Regalo solo en la primera compra');
  expect(node.querySelector('dialog')?.textContent).toContain('Siguientes compras: $5.00 de descuento');
  expect(node.querySelector('dialog')?.textContent).toContain('1 u · Clásicas fresh · Regalo');
  expect(node.querySelector('dialog dl')?.textContent).toContain('$25.00');
  expect(actions.save).not.toHaveBeenCalled();
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(actions.save).toHaveBeenCalledWith(expect.objectContaining({ active: false, type: 'fixed', value: 500, gifts: [{ productId: 'cf', units: 1 }], firstPurchaseOnly: false, giftsFirstPurchaseOnly: true, perCustomerLimit: 0 }));
});

it('lets the owner require registration and sends that condition when saving', async () => {
  await click('Editar');
  const select = [...node.querySelectorAll('select')].find(s => s.closest('label')?.textContent?.includes('¿Requiere cuenta?'))!;
  expect(select.value).toBe('guest');
  await act(async () => { select.value = 'required'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(node.textContent).toContain('Un código de invitado no permite');
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(actions.save).toHaveBeenCalledWith(expect.objectContaining({ requireAccount: true }));
});


it('prepares a Thanksgiving fixed-price combo without advertising a one-dollar discount', async () => {
  const button = [...node.querySelectorAll('button')].find(b => b.textContent?.includes('Thanksgiving 2026'))!;
  await act(async () => button.click());
  expect((node.querySelector('input[name=promotion-active]') as HTMLInputElement).checked).toBe(false);
  expect(node.querySelector('dialog')?.textContent).toContain('Combo 6 + 6 por $35.00');
  expect(node.querySelector('dialog')?.textContent).toContain('2026-11-26');
  expect(node.querySelector('dialog dl')?.textContent).toContain('$35.00');
  expect(actions.save).not.toHaveBeenCalled();
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(actions.save).toHaveBeenCalledWith(expect.objectContaining({
    code: 'THANKSNOT35', active: false, fulfillment: 'delivery', requireAccount: false,
    bundle: { priceCents: 3500, deliveryDate: '2026-11-26', classicProductId: 'cf', filledProductIds: ['dl', 'jq'] },
  }));
});
