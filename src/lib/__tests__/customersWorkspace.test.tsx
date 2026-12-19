// @vitest-environment jsdom
import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import CustomersWorkspace from '@/components/admin/CustomersWorkspace';
import type { Order } from '../types';
const order={id:'one',userId:'manual',orderNum:'NOT-1',customerName:'Ana',customerEmail:'ana@example.com',customerPhone:'2125551234',items:[],createdAt:1000,status:0,paymentStatus:'pending',totalCents:3000} as unknown as Order;
let host:HTMLDivElement,root:Root;
const badgeActions={list:vi.fn(async()=>[]),save:vi.fn(async()=>true),remove:vi.fn(async()=>true)};
const accountActions={inspect:vi.fn(),remove:vi.fn()};
const button=(label:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===label)!;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
it('opens a contact and its order without losing the list filter or nesting buttons',async()=>{
 const open=vi.fn(),meta={list:async()=>[],save:async()=>true};
 await act(async()=>root.render(<CustomersWorkspace orders={[order]} onOpen={open} badgeActions={badgeActions} metaActions={meta} accountActions={accountActions}/>));
 expect(host.querySelector('button button')).toBeNull();const filter=[...host.querySelectorAll('button')].find(b=>b.textContent?.startsWith('Por cobrar'))!;await act(async()=>filter.click());
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Abrir cliente Ana"]')!.click());
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Abrir pedido NOT-1 de Ana"]')!.click());expect(open).toHaveBeenCalledWith(order);
 await act(async()=>button('← Volver a clientes').click());expect(filter.getAttribute('aria-pressed')).toBe('true');expect(accountActions.inspect).not.toHaveBeenCalled();
});
it('keeps drafts and reports failed saves without claiming success',async()=>{
 const meta={list:async()=>[{key:'manual:ana@example.com',note:'Prefiere pickup'}],save:vi.fn(async()=>false)};
 await act(async()=>root.render(<CustomersWorkspace orders={[order]} onOpen={()=>{}} badgeActions={badgeActions} metaActions={meta} accountActions={accountActions}/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Abrir cliente Ana"]')!.click());
 await act(async()=>button('Notas y etiquetas').click());await act(async()=>button('Guardar nota').click());
 expect(host.querySelector('[role="alert"]')?.textContent).toContain('No se guardaron');expect(host.textContent).not.toContain('Nota guardada.');expect(host.querySelector('textarea')?.value).toBe('Prefiere pickup');
});
it('blocks metadata editing when loading fails and supports retry',async()=>{
 const meta={list:vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue([{key:'manual:ana@example.com',note:'Nota cargada'}]),save:vi.fn(async()=>true)};
 await act(async()=>root.render(<CustomersWorkspace orders={[order]} onOpen={()=>{}} badgeActions={badgeActions} metaActions={meta} accountActions={accountActions}/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Abrir cliente Ana"]')!.click());await act(async()=>button('Notas y etiquetas').click());expect(host.querySelector('fieldset')?.disabled).toBe(true);
 await act(async()=>button('Reintentar').click());expect(host.querySelector('fieldset')?.disabled).toBe(false);expect(host.querySelector('textarea')?.value).toBe('Nota cargada');
});
it('withholds incomplete history, then opens the right profile and preserves the repurchase filters',async()=>{
 const meta={list:async()=>[],save:vi.fn(async()=>true)};
 const paid={...order,paymentStatus:'paid' as const,paidAt:Date.now()-5000};
 const orders=[paid,{...paid,id:'two'},{...paid,id:'three',customerEmail:'b@example.com',customerName:'Bea'}];
 const loadHistory=vi.fn();
 const show=(partial:boolean)=>act(async()=>root.render(<CustomersWorkspace loadHistory={loadHistory} partial={partial} orders={orders} onOpen={()=>{}} badgeActions={badgeActions} metaActions={meta} accountActions={accountActions}/>));
 await show(true);
 await act(async()=>button('Recompra').click());
 expect(loadHistory).toHaveBeenCalledTimes(1);
 expect(host.textContent).toContain('Recompra pendiente');
 expect(host.textContent).not.toContain('Ticket promedio');
 await show(false);
 expect(host.textContent).toContain('1 de 2 compradores');
 const filter=host.querySelectorAll('select')[0];
 await act(async()=>{filter.value='repeat';filter.dispatchEvent(new Event('change',{bubbles:true}));});
 expect(host.textContent).not.toContain('Bea');
 expect(host.querySelector('button button')).toBeNull();
 await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Ver ficha'))!.click());
 expect(host.querySelector('h2')?.textContent).toBe('Ana');
 await act(async()=>button('← Volver a clientes').click());
 expect(filter.value).toBe('repeat');
 expect(meta.save).not.toHaveBeenCalled();
});
