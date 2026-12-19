import type { Order } from './types';
import type { CustomerMeta } from '@/app/api/admin/customer-meta/route';
import { contactKeyOf, customerKeyOf, isManualKey } from './customerKey';
import { isAccountId } from './userDelete';
import { normalizeWhatsappPhone } from './whatsappWorkspace';
import { autoBadgesFor } from './badges';
import { isTestOrder } from './kitchen';
import { websitePayment } from './websiteSales';
import { orderDue, invoiceCredit, validTerms, type PaymentTerms } from './paymentTerms';
export interface AdminCustomer {
 key: string; name: string; email: string; phone: string; orders: Order[];
 count: number; active: number; pending: number; pendingCents: number; paidCents: number; lastAt: number;
 linkedMeta: CustomerMeta[];
 paymentTerms?: PaymentTerms | null;
 badges: string[]; manualBadges: string[]; autoBadges: string[]; note: string; deletedAt: number | null; wholesale: boolean;
}
function orderContact(order: Order): string | null {
 const email = order.customerEmail?.trim().toLowerCase();
 const phone = normalizeWhatsappPhone(order.customerPhone);
 return email && phone ? JSON.stringify([email, phone]) : null;
}

export function isUnregisteredCustomerKey(key: string): boolean {
 return key.startsWith('guest_') || isManualKey(key);
}

export function adminCustomers(orders: Order[], metas: Record<string, CustomerMeta>): AdminCustomer[] {
 const groups = new Map<string, { orders: Order[]; linkedKeys: string[] }>();
 const accountsByContact = new Map<string, Set<string>>();
 for (const order of orders) {
  if (isTestOrder(order, order.adminNote || '')) continue;
  const key = customerKeyOf(order);
  const group = groups.get(key) ?? { orders: [], linkedKeys: [] };
  group.orders.push(order);
  groups.set(key, group);
  if (!isAccountId(key)) continue;
  const contact = orderContact(order);
  if (!contact) continue;
  const accounts = accountsByContact.get(contact) ?? new Set<string>();
  accounts.add(key);
  accountsByContact.set(contact, accounts);
 }

 const unregisteredByContact = new Map<string, string>();
 // Keep the oldest available guest/manual key when there is no account.
 const unregistered = [...groups]
  .filter(([key]) => isUnregisteredCustomerKey(key))
  .map(([key, group]) => ({
   key,
   group,
   firstAt: group.orders.reduce((oldest, order) => Math.min(oldest, order.createdAt), Infinity),
  }))
  .sort((a, b) => a.firstAt - b.firstAt || a.key.localeCompare(b.key));
 for (const { key, group } of unregistered) {
  const contact = orderContact(group.orders[0]);
  if (!contact || group.orders.some(order => orderContact(order) !== contact)) continue;
  const accounts = accountsByContact.get(contact);
  const account = accounts?.size === 1 ? [...accounts][0] : undefined;
  const targetKey = account && !metas[account]?.deletedAt ? account : unregisteredByContact.get(contact);
  if (!targetKey) {
   unregisteredByContact.set(contact, key);
   continue;
  }
  const target = groups.get(targetKey)!;
  for (const order of group.orders) target.orders.push(order);
  target.linkedKeys.push(key);
  groups.delete(key);
 }
 return [...groups].map(([key, { orders: list, linkedKeys }]) => {
  list.sort((a,b) => b.createdAt-a.createdAt); const latest = list[0], meta = metas[key];
  const valid = list.filter(o => !o.cancelledAt && o.paymentStatus !== 'refunded');
  const pending = valid.filter(o => orderDue(o) > 0);
  const auto = autoBadgesFor({ orderCount: valid.length, paidCount: valid.filter(o => o.paymentStatus === 'paid').length });
  const manual = meta?.badges || [];
  const linkedMeta = linkedKeys.flatMap(linkedKey => metas[linkedKey] ? [metas[linkedKey]] : []);
  const badges = [...new Set([...auto, ...manual, ...linkedMeta.flatMap(m => m.badges ?? [])])];
  return { key, name: meta?.nameOverride || latest.customerName, email: meta?.emailOverride || latest.customerEmail || '', phone: meta?.phoneOverride ?? list.find(o => o.customerPhone)?.customerPhone ?? '', orders: list,
   paymentTerms: meta?.paymentTerms,
   count: list.length, active: valid.filter(o => o.status < 4).length, pending: pending.length, pendingCents: pending.reduce((sum,o) => sum+orderDue(o),0), paidCents: list.reduce((sum,o) => sum+websitePayment(o).net+invoiceCredit(o),0), lastAt: latest.createdAt,
   linkedMeta, badges, manualBadges: manual, autoBadges: auto, note: meta?.note || '', deletedAt: meta?.deletedAt || null, wholesale: valid.some(o => o.wholesale) || badges.includes('mayorista') };
 }).sort((a,b) => b.lastAt-a.lastAt || a.key.localeCompare(b.key));
}
export function customerMatches(c: AdminCustomer, query: string) {
 const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const q = normalize(query.trim()), digits = query.replace(/\D/g,'');
 return !q || [c.name,c.email,c.phone,...c.orders.flatMap(o=>[o.orderNum,o.customerName || '',o.customerEmail || ''])].some(value => normalize(value).includes(q)) || (digits.length >= 3 && c.phone.replace(/\D/g,'').includes(digits));
}

/** Never grant a term based on a name alone or on the shared manual user id. */
export function termsForContact(c: { email: string; phone: string }, orders: Order[], metas: CustomerMeta[]) {
 const key = contactKeyOf({ customerEmail: c.email, customerPhone: c.phone });
 if (!key) return null;
 const groups = adminCustomers(orders, Object.fromEntries(metas.map(m => [m.key, m])))
   .filter(g => g.orders.some(o => contactKeyOf({customerEmail:o.customerEmail, customerPhone:o.customerPhone}) === key));
 const match = groups.length === 1 ? groups[0] : null;
 return match && !match.deletedAt && validTerms(match.paymentTerms) ? match.paymentTerms : null;
}
