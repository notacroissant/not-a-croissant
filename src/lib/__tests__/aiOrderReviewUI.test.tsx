// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
vi.mock('@/context/CartContext', async () => ({ useCart: () => ({ catalog: (awaitCatalog) }) }));
import { CATALOG as awaitCatalog } from '../catalog';
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ getToken: async () => 'token' }) }));
vi.mock('@/components/useStoreConfig', () => ({ useStoreConfig: () => ({ deliveryFeeCents: 700 }) }));
vi.mock('@/components/admin/useZelleProofAdmin', () => ({ useZelleProofAdmin: () => ({ adjuntar: vi.fn() }) }));
vi.mock('@/components/admin/ShareOrderLink', () => ({ default: () => null }));
vi.mock('@/components/admin/DireccionAdmin', () => ({ default: () => null }));
vi.mock('@/components/ui/Sheet', () => ({ default: ({ open, children, footer }: { open: boolean; children: React.ReactNode; footer: React.ReactNode }) => open ? <div role="dialog">{children}{footer}</div> : null }));
import { NuevoPedidoForm } from '@/components/admin/ManualOrderForm';
import WhatsAppOrderDraft from '@/components/admin/WhatsAppOrderDraft';
const draft = { id: 'a'.repeat(64), original: 'Una docena para recoger', customerName: 'QA', customerPhone: '', items: [{ productId: 'cf', qty: 1, name: 'Clásicas', units: 12 }], date: '2026-10-28', fulfillment: 'pickup' as const, warnings: ['Revisa el mensaje.'] };
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!;
it('requires explicit review, preserves source and creates an unpaid draft only on confirmation', async () => {
  const create = vi.fn(async () => null);
  await act(async () => root.render(<NuevoPedidoForm aiDraft={draft} autoOpen={1} showTrigger={false} onCreate={create} />));
  expect(host.textContent).toContain(draft.original); expect(create).not.toHaveBeenCalled(); expect(button('Crear pedido').disabled).toBe(true);
  await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
  expect(button('Crear pedido').disabled).toBe(false);
  await act(async () => button('Crear pedido').click());
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ aiDraftId: draft.id, aiReviewed: true, paid: false, date: draft.date, items: [{ productId: 'cf', qty: 1 }] }));
  expect((host.querySelector('input[placeholder="Nombre del cliente *"]') as HTMLInputElement).value).toBe('QA');
  expect(host.textContent).toContain('No se pudo crear');
});
it('does not silently choose today or pickup when the message omitted them', async () => {
  await act(async () => root.render(<NuevoPedidoForm aiDraft={{ ...draft, date: null, fulfillment: null }} autoOpen={1} onCreate={vi.fn()} />));
  expect((host.querySelector('input[type="date"]') as HTMLInputElement).value).toBe('');
  await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
  expect(button('Crear pedido').disabled).toBe(true);
});
it('generates only on click, reuses a request after network failure and never creates from model output', async () => {
  const create = vi.fn();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('Sin red')).mockResolvedValueOnce(new Response(JSON.stringify(draft))));
  await act(async () => root.render(<WhatsAppOrderDraft threadId="thread" messageId="message" linked={false} onCreate={create} onCreated={vi.fn()} />));
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => button('Preparar pedido con IA').click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Sin red');
  await act(async () => button('Preparar pedido con IA').click());
  const calls = vi.mocked(fetch).mock.calls;
  expect(JSON.parse(String(calls[0][1]?.body)).requestId).toBe(JSON.parse(String(calls[1][1]?.body)).requestId);
  expect(create).not.toHaveBeenCalled(); expect(host.textContent).toContain(draft.original);
});
