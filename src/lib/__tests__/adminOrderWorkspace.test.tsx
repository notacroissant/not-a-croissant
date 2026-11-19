// @vitest-environment jsdom
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Order } from '../types';
const mocks = vi.hoisted(() => ({
  admin: true,
  listeners: new Map<string, { next: (value: unknown) => void; error: () => void; stop: ReturnType<typeof vi.fn> }>(),
  subscribe: vi.fn(),
}));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { uid: 'admin' }, isAdmin: mocks.admin, getToken: async () => null }) }));
vi.mock('@/lib/firebase/client', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: (_db: unknown, ...parts: string[]) => parts.join('/'), onSnapshot: (path: string, _options: unknown, next: (value: unknown) => void, error: () => void) => {
  const stop = vi.fn(); mocks.listeners.set(path, { next, error, stop }); mocks.subscribe(path); return stop;
} }));
vi.mock('@/context/CartContext', () => ({ useCart: () => ({ catalog: [] }) }));
vi.mock('@/components/useStoreConfig', () => ({ useStoreConfig: () => ({ cardFeePct: 0, deliveryFeeCents: 0 }) }));
vi.mock('@/components/portal/useInvoiceSync', () => ({ useInvoiceSync: () => ({ failed: false }) }));
vi.mock('@/components/admin/OrderWorkflow', () => ({ default: () => <p>Preparación del pedido</p>, OrderWorkflowProvider: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/admin/useZelleProofAdmin', () => ({ useZelleProofAdmin: () => ({ adjuntar: vi.fn(), quitar: vi.fn(), revisar: vi.fn() }) }));
vi.mock('@/components/admin/EmailHistory', () => ({ default: () => <p>Correos del pedido</p> }));
import OrderWorkspace from '@/components/admin/OrderWorkspace';
const sample = { id: 'old', orderNum: 'NOT-123', customerName: 'Cliente de prueba', customerEmail: '', items: [{ productId: 'cf', qty: 1, name: 'Clásicas', emoji: '', unit: 'dozen', unitPriceCents: 3000, lineTotalCents: 3000 }], totalCents: 3000, itemsCents: 3000, deliveryFeeCents: 0, cardFeeCents: 0, discountCents: 0, paymentStatus: 'pending', paymentMethod: 'zelle', status: 1, fulfillment: 'pickup', pickupDate: '2026-10-10', createdAt: 1, adminNote: 'Nota antigua' } as unknown as Order;
const actions = { saveNote: vi.fn(async () => true), cancel: vi.fn(async () => true), refund: vi.fn(async () => true), confirmDate: vi.fn(async () => true), invoice: vi.fn(async () => null), payment: vi.fn(async () => null), setStatus: vi.fn(async () => null), edit: vi.fn(async () => null) };
const verify = vi.fn(async (_o: Order) => {});
let host: HTMLDivElement, root: Root;
const btn = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === text)!;
const tab = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => (b.getAttribute('aria-label') || b.textContent) === text)!;
function Harness() {
  const [open, setOpen] = useState(false);
  return <><label>Filtro de origen<input defaultValue="Zelle pendientes" /></label><button onClick={() => setOpen(true)}>Abrir desde cobros</button>{open && <OrderWorkspace key="old" orderId="old" onClose={() => setOpen(false)} actions={actions} onVerify={verify} />}</>;
}
async function data(order = sample, fromCache = false, note = '') {
  await act(async () => {
    mocks.listeners.get('orders/old')!.next({ id: 'old', exists: () => true, data: () => order, metadata: { fromCache, hasPendingWrites: false } });
    mocks.listeners.get('orderNotes/old')!.next({ exists: () => true, data: () => ({ note }), metadata: { fromCache, hasPendingWrites: false } });
  });
}
async function open() { await act(async () => { btn('Abrir desde cobros').focus(); btn('Abrir desde cobros').click(); }); }
function input(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); mocks.admin = true; mocks.listeners.clear(); vi.clearAllMocks();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<Harness />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('opens an older order directly and preserves the originating filter and focus on close', async () => {
  const filter = host.querySelector('input')!;
  await open(); expect(mocks.subscribe).toHaveBeenCalledWith('orders/old');
  expect(document.body.textContent).toContain('Cargando pedido');
  await data();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('NOT-123');
  const subscriptions = [...mocks.listeners.values()];
  await act(async () => (document.querySelector('[aria-label="Cerrar"]') as HTMLButtonElement).click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector('input')).toBe(filter); expect(filter.value).toBe('Zelle pendientes');
  expect(document.activeElement).toBe(btn('Abrir desde cobros'));
  subscriptions.forEach(subscription => expect(subscription.stop).toHaveBeenCalledOnce());
});

it('uses live totals and pauses all actions when the focused subscription fails or is cached', async () => {
  await open(); await data(sample, true);
  expect(document.querySelector('fieldset')?.disabled).toBe(true);
  await data({ ...sample, totalCents: 4200 });
  expect(document.querySelector('fieldset')?.disabled).toBe(false);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('$42.00');
  await act(async () => mocks.listeners.get('orders/old')!.error());
  expect(document.querySelector('fieldset')?.disabled).toBe(true);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('actualizar este pedido');
});

it('keeps drafts between task tabs, does not revive deleted notes, and uses a single dialog to edit', async () => {
  await open(); await data();
  await act(async () => tab('Notas y avisos').click());
  const draft = document.querySelector('textarea')!;
  expect(draft.value).toBe('');
  await act(async () => input(draft, 'Separar las cajas'));
  await act(async () => tab('Editar pedido').click());
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  expect(document.body.textContent).toContain('Productos');
  await act(async () => tab('Notas y avisos').click());
  expect(draft.value).toBe('Separar las cajas');
  await act(async () => btn('Guardar nota').click());
  expect(actions.saveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'old', totalCents: 3000 }), 'Separar las cajas');
});

it('keeps the Zelle warning and bank confirmation in the same order without the generic paid shortcut', async () => {
  await open(); await data(); await act(async () => tab('Pago').click());
  expect(btn('Confirmado en el banco')).toBeUndefined();
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true); vi.stubGlobal('confirm', confirm);
  await act(async () => btn('Confirmar ingreso en el banco').click()); expect(verify).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('no tiene comprobante'));
  await act(async () => btn('Confirmar ingreso en el banco').click()); expect(verify).toHaveBeenCalledWith(expect.objectContaining({ id: 'old' }));
  expect(actions.payment).not.toHaveBeenCalled();
});

it('keeps invoice details in Pago while delivery details remain in Entrega', async () => {
  await open();
  await data({ ...sample, confirmedDate: '2026-10-10', stripeInvoiceId: 'invoice-example', stripeInvoiceStatus: 'open' });
  const activePanel = () => document.querySelector('[role="tabpanel"]:not([hidden])');
  expect(activePanel()?.textContent).toContain('Retiro');
  expect(activePanel()?.textContent).not.toContain('Factura pendiente de pago');
  await act(async () => tab('Pago').click());
  expect(activePanel()?.textContent).toContain('Factura pendiente de pago');
  expect(activePanel()?.textContent).not.toContain('Preparación del pedido');
});

it('reports failed order actions in the workspace rather than silently closing it', async () => {
  actions.cancel.mockResolvedValueOnce(false); vi.stubGlobal('confirm', () => true);
  await open(); await data(); await act(async () => tab('Pago').click());
  await act(async () => btn('Cancelar pedido').click());
  await act(async () => {
    const reason = document.querySelector('textarea[required]')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(reason, 'Pedido duplicado');
    reason.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => btn('Confirmar cancelación').click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('No se pudo cancelar');
  expect(document.querySelector('[role="dialog"]')).toBeTruthy();
});

it('does not subscribe or expose the workspace to non-admin users', async () => {
  mocks.admin = false; await open();
  expect(mocks.subscribe).not.toHaveBeenCalled(); expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it('returns to the mounted conversation without navigating to WhatsApp or reloading the admin', async () => {
  const back = vi.fn();
  await act(async () => root.render(<OrderWorkspace orderId="old" onClose={back} onReturnToConversation={back} actions={actions} onVerify={verify} />));
  await data({ ...sample, customerPhone: '+15555550101' });
  expect(document.querySelector('a[href*="wa.me"]')).toBeNull();
  expect(document.querySelector('a[href*="s=whatsapp"]')).toBeNull();
  await act(async () => btn('Volver a la conversación').click());
  expect(back).toHaveBeenCalledOnce();
  await act(async () => btn('Volver al chat').click());
  expect(back).toHaveBeenCalledTimes(2);
});

it('opens the editor task directly when launched from WhatsApp', async () => {
  await act(async () => root.render(<OrderWorkspace orderId="old" initialTab="editar" onClose={vi.fn()} actions={actions} onVerify={verify} />));
  await data();
  expect(tab('Editar pedido').getAttribute('aria-selected')).toBe('true');
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  expect(document.body.textContent).toContain('Productos');
});


it('never duplicates customer links across live updates, address proposals and task tabs', async () => {
  const warnings = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await open();
    await data({ ...sample, userId: 'manual', source: 'manual' });
    // Sharing remains one per order but no longer competes with the approval decision.
    const visibleShare = document.querySelector('[aria-label="Enlace del pedido para el cliente"]');
    expect(visibleShare).not.toBeNull();
    expect(visibleShare?.closest('[aria-label="Resumen del pedido"]')).toBeNull();
    const sharing = visibleShare?.closest('details');
    if (!sharing) throw new Error('Customer share disclosure is missing');
    expect(sharing.open).toBe(false);
    await act(async () => sharing.querySelector('summary')!.click());
    expect(sharing.open).toBe(true);
    expect(btn('Copiar enlace')).toBeTruthy();
    expect(btn('Enviar enlace')).toBeTruthy();
    await act(async () => tab('Notas y avisos').click());
    for (let update = 0; update < 8; update++) {
      await data({ ...sample, userId: 'manual', source: 'manual',
        manualCustomerDetailsAt: update % 2 ? 123 : null,
        manualCustomerAddressPending: update % 2 ? { line1: '10 Submitted St', line2: null, city: 'New York', zip: '10001', instructions: null } : null,
        paymentStatus: update > 4 ? 'paid' : 'pending', totalCents: 3000 + update * 100,
      });
      expect(document.querySelectorAll('[aria-label="Enlace del pedido para el cliente"]')).toHaveLength(1);
      expect([...document.querySelectorAll('button')].filter(b => b.textContent === 'Copiar enlace')).toHaveLength(1);
      expect([...document.querySelectorAll('button')].filter(b => b.textContent === 'Enviar enlace')).toHaveLength(1);
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Cliente de prueba');
      await act(async () => tab(update % 2 ? 'Notas y avisos' : 'Pedido y entrega').click());
    }
    expect(warnings.mock.calls.filter(args => args.map(String).join(' ').includes('same key'))).toHaveLength(0);
  } finally { warnings.mockRestore(); }
});


it('keeps a typed note across live changes and requires resolving the conflict before saving', async () => {
 await open(); await data(sample, false, 'Nota original');
 await act(async () => tab('Notas y avisos').click());
 const draft = document.querySelector<HTMLTextAreaElement>('[aria-label="Nota interna"]')!;
 await act(async () => input(draft, 'Mi borrador'));
 await data(sample, false, 'Nota de otra sesión');
 expect(draft.value).toBe('Mi borrador'); expect(btn('Guardar nota').disabled).toBe(true);
 expect(document.body.textContent).toContain('La nota guardada cambió');
 await act(async () => btn('Conservar mi nota').click());
 await act(async () => btn('Guardar nota').click());
 expect(actions.saveNote).toHaveBeenCalledWith(expect.anything(), 'Mi borrador');
 await data(sample, false, 'Mi borrador');
 expect(document.body.textContent).not.toContain('La nota guardada cambió');
});

it('can load the remote note and follows later changes when no draft is pending', async () => {
 await open(); await data(); await act(async () => tab('Notas y avisos').click());
 const draft = document.querySelector<HTMLTextAreaElement>('[aria-label="Nota interna"]')!;
 await act(async () => input(draft, 'Borrador local'));
 await data(sample, false, 'Nota guardada');
 await act(async () => btn('Cargar nota guardada').click()); expect(draft.value).toBe('Nota guardada');
 await data(sample, false, 'Nueva nota'); expect(draft.value).toBe('Nueva nota');
});

it('keeps the note editor mounted through a listener failure and retry', async () => {
 await open(); await data(); await act(async () => tab('Notas y avisos').click());
 const draft = document.querySelector<HTMLTextAreaElement>('[aria-label="Nota interna"]')!;
 await act(async () => input(draft, 'No perder esta nota'));
 await act(async () => mocks.listeners.get('orders/old')!.error());
 await act(async () => btn('Reintentar').click());
 expect(document.querySelector('[aria-label="Nota interna"]')).toBe(draft);
 expect(draft.value).toBe('No perder esta nota');
 expect(document.querySelector('fieldset')!.disabled).toBe(true);
 await data(); expect(draft.value).toBe('No perder esta nota');
 expect(document.querySelector('fieldset')!.disabled).toBe(false);
});

it('keeps date and time-slot drafts together and prevents saving over an unseen update', async () => {
 await open(); await data({ ...sample, confirmedDate: '2026-11-01', confirmedTimeSlot: 'morning' });
 expect(document.querySelector('[aria-label="Fecha acordada"]')).toBeNull();
 await act(async () => btn('Cambiar fecha confirmada · Genera aviso al cliente').click());
 const date = document.querySelector<HTMLInputElement>('[aria-label="Fecha acordada"]')!;
 await act(async () => input(date, '2026-11-02'));
 await data({ ...sample, confirmedDate: '2026-11-03', confirmedTimeSlot: 'midday' });
 expect(date.value).toBe('2026-11-02'); expect(btn('Actualizar y avisar al cliente').disabled).toBe(true);
 await act(async () => btn('Conservar mi fecha').click());
 await act(async () => btn('Actualizar y avisar al cliente').click());
 expect(actions.confirmDate).toHaveBeenCalledWith(expect.anything(), '2026-11-02', 'morning');
});

it('guards an immediate double click and never reports a failed note save as success', async () => {
 let finish!: (ok: boolean) => void;
 actions.saveNote.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
 await open(); await data(); await act(async () => tab('Notas y avisos').click());
 const draft = document.querySelector<HTMLTextAreaElement>('[aria-label="Nota interna"]')!;
 await act(async () => input(draft, 'Conservar tras fallo'));
 const save = btn('Guardar nota');
 await act(async () => { save.click(); save.click(); });
 expect(actions.saveNote).toHaveBeenCalledTimes(1);
 await act(async () => finish(false));
 expect(document.body.textContent).toContain('No se pudo guardar la nota');
 expect(document.body.textContent).not.toContain('Nota guardada.'); expect(draft.value).toBe('Conservar tras fallo');
 await act(async () => btn('Guardar nota').click());
 expect(document.body.textContent).toContain('Nota guardada.');
});

it('shows the amount still due and navigates to payment without executing a payment action', async () => {
 await open(); await data({ ...sample, status: 4, paymentStatus: 'paid', balanceDueCents: 500 });
 const overview = document.querySelector('[aria-label="Resumen del pedido"]')!;
 expect(overview.textContent).toContain('Por cobrar $5.00');
 await act(async () => btn('Revisar pago →').click());
 expect(tab('Pago').getAttribute('aria-selected')).toBe('true'); expect(actions.payment).not.toHaveBeenCalled(); expect(verify).not.toHaveBeenCalled();
 expect(document.querySelector('details > summary')?.textContent).not.toBe('Cancelar o reembolsar');
});

it('accepts the saved trimmed note without inventing a remote editing conflict', async () => {
 await open(); await data(); await act(async () => tab('Notas y avisos').click());
 const draft = document.querySelector<HTMLTextAreaElement>('[aria-label="Nota interna"]')!;
 await act(async () => input(draft, '  Guardar sin espacios  '));
 await act(async () => btn('Guardar nota').click());
 expect(actions.saveNote).toHaveBeenCalledWith(expect.anything(), 'Guardar sin espacios');
 await data(sample, false, 'Guardar sin espacios'); expect(draft.value).toBe('Guardar sin espacios');
 expect(document.body.textContent).not.toContain('La nota guardada cambió');
});

it('retains the payment task opened by the next-step button when switching tabs', async () => {
 await open(); await data({ ...sample, confirmedDate: '2026-11-01', zelleProofUrl: 'synthetic-receipt' });
 await act(async () => btn('Revisar Zelle →').click());
 const panel = document.querySelector('[role="tabpanel"][aria-labelledby$="-tab-pago"]')!;
 const content = panel.firstElementChild;
 expect(content).not.toBeNull();
 await act(async () => tab('Pedido y entrega').click());
 expect(panel.firstElementChild).toBe(content);
 await act(async () => tab('Pago').click()); expect(panel.firstElementChild).toBe(content);
});


it('brings the payment panel into view rather than only focusing its tab', async () => {
 const scroll = vi.fn();
 const original = HTMLElement.prototype.scrollIntoView;
 HTMLElement.prototype.scrollIntoView = scroll;
 try {
  await open(); await data({ ...sample, confirmedDate: '2026-11-01', zelleProofUrl: 'synthetic-receipt' });
  await act(async () => btn('Revisar Zelle →').click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const panel = document.querySelector('[role="tabpanel"][aria-labelledby$="-tab-pago"]');
  expect(scroll.mock.contexts).toContain(panel);
  expect(scroll).toHaveBeenCalledWith({ block: 'start' });
 } finally { HTMLElement.prototype.scrollIntoView = original; }
});

it('retains a form opened directly while customer sharing stays secondary and does not erase drafts', async () => {
 await act(async () => root.render(<OrderWorkspace orderId="old" initialTab="notas" onClose={vi.fn()} actions={actions} onVerify={verify} />));
 await data();
 const draft = document.querySelector<HTMLTextAreaElement>('[aria-label="Nota interna"]')!;
 await act(async () => input(draft, 'Mi borrador directo'));
 expect(document.querySelector('[aria-label="Resumen del pedido"] [aria-label="Enlace del pedido para el cliente"]')).toBeNull();
 expect(document.querySelector('details [aria-label="Enlace del pedido para el cliente"]')).not.toBeNull();
 expect(draft.closest('[role="tabpanel"]')?.textContent).not.toContain('Compartir pedido con el cliente');
 await act(async () => tab('Pedido y entrega').click());
 expect(draft.isConnected).toBe(true);
 await act(async () => tab('Notas y avisos').click());
 expect(document.querySelector('[aria-label="Nota interna"]')).toBe(draft);
 expect(draft.value).toBe('Mi borrador directo');
});

