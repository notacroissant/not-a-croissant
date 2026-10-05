import type { Order } from './types';
import type { CustomerMeta } from '@/app/api/admin/customer-meta/route';
import { customerKeyOf } from './customerKey';
import { autoBadgesFor } from './badges';
import { isTestOrder } from './kitchen';
import { websitePayment } from './websiteSales';
export interface AdminCustomer {
 key: string; name: string; email: string; phone: string; orders: Order[];
 count: number; active: number; pending: number; pendingCents: number; paidCents: number; lastAt: number;
 badges: string[]; manualBadges: string[]; autoBadges: string[]; note: string; deletedAt: number | null; wholesale: boolean;
}
export function adminCustomers(orders: Order[], metas: Record<string, CustomerMeta>): AdminCustomer[] {
 const groups = new Map<string, Order[]>();
 for (const o of orders) { if (isTestOrder(o, o.adminNote || '')) continue; const key = customerKeyOf(o); const list = groups.get(key) || []; list.push(o); groups.set(key,list); }
 return [...groups].map(([key, list]) => {
  list.sort((a,b) => b.createdAt-a.createdAt); const latest = list[0], meta = metas[key];
  const valid = list.filter(o => !o.cancelledAt && o.paymentStatus !== 'refunded');
  const pending = valid.filter(o => o.paymentStatus === 'pending');
  const auto = autoBadgesFor({ orderCount: valid.length, paidCount: valid.filter(o => o.paymentStatus === 'paid').length });
  const manual = meta?.badges || [];
  return { key, name: meta?.nameOverride || latest.customerName, email: meta?.emailOverride || latest.customerEmail || '', phone: meta?.phoneOverride ?? list.find(o => o.customerPhone)?.customerPhone ?? '', orders: list,
   count: list.length, active: valid.filter(o => o.status < 4).length, pending: pending.length, pendingCents: pending.reduce((sum,o) => sum+Math.max(0,o.totalCents),0), paidCents: list.reduce((sum,o) => sum+websitePayment(o).net,0), lastAt: latest.createdAt,
   badges: [...new Set([...auto,...manual])], manualBadges: manual, autoBadges: auto, note: meta?.note || '', deletedAt: meta?.deletedAt || null, wholesale: valid.some(o => o.wholesale) || manual.includes('mayorista') };
 }).sort((a,b) => b.lastAt-a.lastAt || a.key.localeCompare(b.key));
}
export function customerMatches(c: AdminCustomer, query: string) {
 const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const q = normalize(query.trim()), digits = query.replace(/\D/g,'');
 return !q || [c.name,c.email,c.phone,...c.orders.map(o=>o.orderNum)].some(value => normalize(value).includes(q)) || (digits.length >= 3 && c.phone.replace(/\D/g,'').includes(digits));
}
