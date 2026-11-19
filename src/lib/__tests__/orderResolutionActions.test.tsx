// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import OrderResolutionActions from '@/components/admin/OrderResolutionActions';
import type { Order, OrderRefundOperation } from '../types';
let host:HTMLDivElement,root:Root;
const sample={id:'one',orderNum:'NOT-1',customerName:'Ana',customerEmail:'ana@example.com',totalCents:3000,paymentStatus:'pending',paymentMethod:'zelle'} as Order;
const btn=(text:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===text)!;
const setReason=async(value="Necesitamos 24 horas de anticipación.")=>{
 const input=host.querySelector('textarea')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
};
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
const setup=async(order=sample)=>{const actions={cancel:vi.fn(async()=>true),refund:vi.fn(async()=>true)},busy=vi.fn();await act(async()=>root.render(<OrderResolutionActions order={order} actions={actions} disabled={false} onBusy={busy}/>));return {actions,busy};};
it('exposes cancellation immediately but requires an explicit confirmation',async()=>{const {actions}=await setup();expect(btn('Reembolsar')).toBeUndefined();await act(async()=>btn('Cancelar pedido').click());expect(actions.cancel).not.toHaveBeenCalled();await act(async()=>btn('Volver sin cambios').click());expect(actions.cancel).not.toHaveBeenCalled();await act(async()=>btn('Cancelar pedido').click());expect(btn('Confirmar cancelación').disabled).toBe(true);await setReason();await act(async()=>btn('Confirmar cancelación').click());expect(actions.cancel).toHaveBeenCalledOnce();expect(host.textContent).toContain('Cancelación procesada');});
it('uses recorded charged balance and requires acknowledgement for manual money return',async()=>{const order={...sample,paymentStatus:'paid' as const,chargedCents:5000,refundedCents:1000};const {actions,busy}=await setup(order);await act(async()=>btn('Reembolsar').click());expect(host.querySelector<HTMLInputElement>('[inputmode="decimal"]')?.value).toBe('40.00');expect((btn('Confirmar reembolso') as HTMLButtonElement).disabled).toBe(true);await act(async()=>host.querySelector<HTMLInputElement>('[type="checkbox"]')!.click());await act(async()=>btn('Confirmar reembolso').click());expect(actions.refund).toHaveBeenCalledWith(order,4000);expect(busy.mock.calls).toEqual([[true],[false]]);expect(host.textContent).toContain('Debes devolver el dinero por fuera');});
it('blocks oversized refunds and retains the form on failed requests',async()=>{const order={...sample,paymentStatus:'paid' as const,paymentMethod:'card' as const,stripePaymentIntentId:'pi_test'};const actions={cancel:vi.fn(async()=>true),refund:vi.fn(async()=>false)};await act(async()=>root.render(<OrderResolutionActions order={order} actions={actions} disabled={false} onBusy={()=>{}}/>));await act(async()=>btn('Reembolsar').click());const input=host.querySelector<HTMLInputElement>('[inputmode="decimal"]')!;async function change(value:string){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}await change('31.00');expect((btn('Confirmar reembolso') as HTMLButtonElement).disabled).toBe(true);await change('12.50');await act(async()=>btn('Confirmar reembolso').click());expect(actions.refund).toHaveBeenCalledWith(order,1250);expect(host.querySelector('[role="alert"]')?.textContent).toContain('No se pudo confirmar');expect(input.value).toBe('12.50');});

it('does not present an unverified historical invoice as a manual refund', async () => {
 const order = { ...sample, paymentStatus: 'paid' as const, stripeInvoiceId: 'in_one', stripeInvoiceStatus: 'paid' };
 const { actions } = await setup(order);
 await act(async () => btn('Reembolsar').click());
 expect(host.textContent).toContain('comprobando cómo se pagó la factura');
 expect(host.querySelector('[type="checkbox"]')).toBeNull();
 expect((btn('Confirmar reembolso') as HTMLButtonElement).disabled).toBe(true);
 await act(async () => btn('Confirmar reembolso').click());
 expect(actions.refund).not.toHaveBeenCalled();
});

it('uses Stripe for a verified online invoice whose nominal method remains Zelle', async () => {
 const order = { ...sample, paymentStatus: 'paid' as const, stripeInvoiceId: 'in_one', stripeInvoiceStatus: 'paid', stripeInvoicePaymentSource: 'stripe' as const };
 const { actions } = await setup(order);
 await act(async () => btn('Reembolsar').click());
 expect(host.textContent).toContain('La devolución se solicita a Stripe');
 expect(host.querySelector('[type="checkbox"]')).toBeNull();
 await act(async () => btn('Confirmar reembolso').click());
 expect(actions.refund).toHaveBeenCalledWith(order, 3000);
 expect(host.textContent).toContain('procesada por Stripe');
});

it('requires manual-money acknowledgement for an externally paid nominal card invoice', async () => {
 const order = { ...sample, paymentStatus: 'paid' as const, paymentMethod: 'card' as const, stripeInvoiceId: 'in_one', stripeInvoiceStatus: 'paid', stripeInvoicePaymentSource: 'external' as const };
 const { actions } = await setup(order);
 await act(async () => btn('Reembolsar').click());
 expect(host.textContent).toContain('Pago recibido fuera de Stripe');
 expect((btn('Confirmar reembolso') as HTMLButtonElement).disabled).toBe(true);
 expect(actions.refund).not.toHaveBeenCalled();
});

const paidOrder = { ...sample, paymentStatus: 'paid' as const, paymentMethod: 'card' as const, stripePaymentIntentId: 'pi_test', chargedCents: 3000, refundedCents: 0 };
const changeAmount = async (value: string) => {
 const input = host.querySelector<HTMLInputElement>('[inputmode="decimal"]')!;
 await act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
 });
};
// Model the server's stable replay contract. The first response is lost AFTER
// the ledger changes, so a live snapshot can arrive before a successful retry.
function lostRefundResponse() {
 let refundedCents = 0;
 let operation: OrderRefundOperation | null = null;
 const refund = vi.fn(async (observed: Order, amountCents?: number) => {
  const baseline = observed.refundedCents ?? 0;
  if (operation?.kind === 'refund' && operation.refundedBeforeCents === baseline && operation.requestAmountCents === amountCents) return true;
  if (baseline !== refundedCents || amountCents == null) throw new Error('El saldo cambió');
  refundedCents += amountCents;
  operation = {
   id: String(refund.mock.calls.length), kind: 'refund', source: 'stripe', paymentIntentId: 'pi_test',
   stripeKey: `test-refund-${refund.mock.calls.length}`, amountCents, requestAmountCents: amountCents,
   refundedBeforeCents: baseline, chargedCents: 3000, createdAt: 1, completedAt: 2, status: 'completed',
  };
  if (refund.mock.calls.length === 1) throw new Error('Respuesta perdida');
  return true;
 });
 return {
  actions: { cancel: vi.fn(async () => true), refund },
  snapshot: (): Order => ({ ...paidOrder, refundedCents, paymentStatus: refundedCents >= 3000 ? 'refunded' : 'paid', refundOperation: operation }),
 };
}

it.each([1000, 3000])('keeps the original request after a lost response and a live snapshot for a %i-cent refund', async amountCents => {
 const server = lostRefundResponse();
 const render = async (order: Order) => { await act(async () => root.render(<OrderResolutionActions order={order} actions={server.actions} disabled={false} onBusy={() => {}}/>)); };
 await render(paidOrder);
 await act(async () => btn('Reembolsar').click());
 await changeAmount((amountCents / 100).toFixed(2));
 await act(async () => btn('Confirmar reembolso').click());
 expect(server.snapshot().refundedCents).toBe(amountCents);
 expect(host.textContent).toContain('Respuesta perdida');
 expect(btn('Cerrar')).toBeDefined();
 expect(btn('Volver sin cambios')).toBeUndefined();
 await render(server.snapshot());
 const input = host.querySelector<HTMLInputElement>('[inputmode="decimal"]')!;
 expect(input.disabled).toBe(true);
 expect(input.value).toBe((amountCents / 100).toFixed(2));
 expect(btn('Cancelar pedido').disabled).toBe(true);
 await act(async () => btn('Cancelar pedido').click());
 expect(server.actions.cancel).not.toHaveBeenCalled();
 expect(btn('Reintentar reembolso').disabled).toBe(false);
 await act(async () => btn('Reintentar reembolso').click());
 expect(server.actions.refund.mock.calls.map(([order, amount]) => ({ baseline: order.refundedCents, amount }))).toEqual([
  { baseline: 0, amount: amountCents }, { baseline: 0, amount: amountCents },
 ]);
 expect(server.snapshot().refundedCents).toBe(amountCents);
 expect(host.querySelector('form')).toBeNull();
 expect(host.textContent).toContain('procesada por Stripe');
});

it('takes the updated balance only for an explicit new refund after closing and reopening', async () => {
 const server = lostRefundResponse();
 const render = async (order: Order) => { await act(async () => root.render(<OrderResolutionActions order={order} actions={server.actions} disabled={false} onBusy={() => {}}/>)); };
 await render(paidOrder);
 await act(async () => btn('Reembolsar').click());
 await changeAmount('10.00');
 await act(async () => btn('Confirmar reembolso').click());
 await render(server.snapshot());
 expect(btn('Reembolsar').disabled).toBe(true);
 await act(async () => btn('Cerrar').click());
 expect(server.snapshot().refundedCents).toBe(1000);
 expect(server.actions.refund).toHaveBeenCalledTimes(1);
 await act(async () => btn('Reembolsar').click());
 const input = host.querySelector<HTMLInputElement>('[inputmode="decimal"]')!;
 expect(input.disabled).toBe(false);
 expect(input.value).toBe('20.00');
 await changeAmount('10.00');
 await act(async () => btn('Confirmar reembolso').click());
 expect(server.actions.refund.mock.calls.map(([order, amount]) => ({ baseline: order.refundedCents, amount }))).toEqual([
  { baseline: 0, amount: 1000 }, { baseline: 1000, amount: 1000 },
 ]);
 expect(server.snapshot().refundedCents).toBe(2000);
});

it('keeps cancellation mode and its original balance while retrying an uncertain cancellation', async () => {
 const actions = { cancel: vi.fn<(order: Order, reason: string) => Promise<boolean>>().mockRejectedValueOnce(new Error('Respuesta perdida')).mockResolvedValue(true), refund: vi.fn(async () => true) };
 const render = async (order: Order) => { await act(async () => root.render(<OrderResolutionActions order={order} actions={actions} disabled={false} onBusy={() => {}}/>)); };
 await render(paidOrder);
 await act(async () => btn('Cancelar pedido').click());
 await setReason();
 await act(async () => btn('Confirmar cancelación').click());
 await render({ ...paidOrder, refundedCents: 1000 });
 expect(btn('Reembolsar').disabled).toBe(true);
 await act(async () => btn('Reembolsar').click());
 expect(host.querySelector('[inputmode="decimal"]')).toBeNull();
 expect(btn('Cerrar')).toBeDefined();
 await act(async () => btn('Reintentar cancelación').click());
 expect(actions.cancel.mock.calls.map(([order, reason]) => [order.refundedCents, reason])).toEqual([[0, 'Necesitamos 24 horas de anticipación.'], [0, 'Necesitamos 24 horas de anticipación.']]);
 expect(host.querySelector('textarea')).toBeNull();
 expect(actions.refund).not.toHaveBeenCalled();
});



it.each(['es', 'en'] as const)('offers editable suggestions in the order language (%s)', async locale => {
 const order={...sample,locale}; const {actions}=await setup(order);
 await act(async()=>btn('Cancelar pedido').click());
 expect(btn('Confirmar cancelación').disabled).toBe(true);
 const select=host.querySelector('select')!;
 await act(async()=>{select.value=select.options[1].value;select.dispatchEvent(new Event('change',{bubbles:true}));});
 expect(host.querySelector('textarea')!.value).toContain(locale==='en'?'24 hours':'24 horas');
 await setReason('  Mensaje personalizado  ');
 await act(async()=>btn('Confirmar cancelación').click());
 expect(actions.cancel).toHaveBeenCalledWith(order,'Mensaje personalizado');
});

it('keeps a reserved reason locked when reopening an unresolved cancellation', async()=>{
 const order={...paidOrder,refundOperation:{kind:'cancel',status:'pending',cancellationReason:'Original reason'} as OrderRefundOperation};
 const {actions}=await setup(order);
 await act(async()=>btn('Cancelar pedido').click());
 expect(host.querySelector('textarea')!.value).toBe('Original reason');
 expect(host.querySelector('textarea')!.disabled).toBe(true);
 await act(async()=>btn('Confirmar cancelación').click());
 expect(actions.cancel).toHaveBeenCalledWith(order,'Original reason');
});

it('shows the saved reason in cancelled history and explains a missing email', async()=>{
 await setup({...sample,cancelledAt:1,cancellationReason:'No availability'});
 expect(host.textContent).toContain('Motivo de cancelación: No availability');
 await setup({...sample,customerEmail:''});
 await act(async()=>btn('Cancelar pedido').click());
 expect(host.textContent).toContain('Este pedido no tiene email');
 await setReason('   ');
 expect(btn('Confirmar cancelación').disabled).toBe(true);
});
