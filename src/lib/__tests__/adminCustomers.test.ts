import { expect, it } from 'vitest';
import { adminCustomers, customerMatches } from '../adminCustomers';
import type { Order } from '../types';
const order=(id:string,patch:Partial<Order>={})=>({id,userId:'manual',customerName:'Ana',customerEmail:'ana@example.com',customerPhone:'(212) 555-1234',orderNum:id,createdAt:1000,paymentStatus:'pending',totalCents:3000,status:0,...patch}) as Order;
it('keeps contacts separate and excludes cancelled debt and test orders',()=>{
 const rows=adminCustomers([order('a'),order('b',{cancelledAt:100}),order('c',{customerEmail:'other@example.com'}),order('d',{adminNote:'Pedido de prueba'})],{});
 expect(rows).toHaveLength(2);const ana=rows.find(r=>r.email==='ana@example.com')!;expect(ana.count).toBe(2);expect(ana.pending).toBe(1);expect(ana.pendingCents).toBe(3000);expect(ana.active).toBe(1);
});
it('uses net recorded payments and latest contacts with explicit metadata overrides',()=>{
 const rows=adminCustomers([order('a',{paymentStatus:'paid',refundedCents:500,tipCents:200}),order('b',{paymentStatus:'refunded',createdAt:2000,customerName:'Ana López'})],{'manual:ana@example.com':{key:'manual:ana@example.com',phoneOverride:'',badges:['vip']}});
 expect(rows[0].paidCents).toBe(2700);expect(rows[0].name).toBe('Ana López');expect(rows[0].phone).toBe('');expect(rows[0].badges).toContain('vip');expect(customerMatches(rows[0],'lopez')).toBe(true);
});
it('finds formatted phone numbers and order numbers',()=>{const c=adminCustomers([order('NOT-123')],{})[0];expect(customerMatches(c,'212555')).toBe(true);expect(customerMatches(c,'not-123')).toBe(true);expect(customerMatches(c,'no match')).toBe(false);});
