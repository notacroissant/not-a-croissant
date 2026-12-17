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

const account = 'FirebaseCustomerAccount001';
const otherAccount = 'FirebaseCustomerAccount002';
const guest = 'guest_older';

it('shows an older guest purchase and a returning account purchase on one customer card', () => {
 const guestOrder = order('old', { userId: guest, paymentStatus: 'paid', customerName: 'Ana López' });
 const accountOrder = order('new', {
  userId: account, createdAt: 2000, paymentStatus: 'paid', customerEmail: ' ANA@example.com ', customerPhone: '+1 212 555 1234',
 });
 const guestMeta = { key: guest, note: 'Guest preferences', badges: ['vip'] };
 const rows = adminCustomers([accountOrder, guestOrder], {
  [guest]: guestMeta,
  [account]: { key: account, note: 'Account preferences' },
 });
 expect(rows).toHaveLength(1);
 expect(rows[0]).toMatchObject({
  key: account, count: 2, paidCents: 6000, note: 'Account preferences', linkedMeta: [guestMeta],
 });
 expect(rows[0].orders).toEqual([accountOrder, guestOrder]);
 expect(rows[0].badges).toContain('vip');
 expect(customerMatches(rows[0], 'lopez')).toBe(true);
});

it('combines repeat guest sessions using the oldest key even when the newest order loads first', () => {
 const rows = adminCustomers([
  order('new', { userId: 'guest_newer', createdAt: 2000 }),
  order('old', { userId: guest }),
  order('different-phone', { userId: 'guest_other_phone', customerPhone: '(917) 555-1234' }),
  order('different-email', { userId: 'guest_other_email', customerEmail: 'other@example.com' }),
  order('missing-phone', { userId: 'guest_no_phone', customerPhone: null }),
 ], {});
 expect(rows.map(row => [row.key, row.count])).toEqual([
  [guest, 2], ['guest_no_phone', 1], ['guest_other_email', 1], ['guest_other_phone', 1],
 ]);
});

it('keeps two account IDs and the guest history separate when both accounts match', () => {
 const rows = adminCustomers([
  order('one', { userId: account }),
  order('two', { userId: otherAccount }),
  order('guest', { userId: guest }),
 ], {});
 expect(rows).toHaveLength(3);
 expect(rows.every(row => row.count === 1)).toBe(true);
});

it('does not attach new guest history to a deleted account', () => {
 const rows = adminCustomers([
  order('old', { userId: account }),
  order('guest', { userId: guest }),
 ], { [account]: { key: account, deletedAt: 2000 } });
 expect(rows).toHaveLength(2);
});
