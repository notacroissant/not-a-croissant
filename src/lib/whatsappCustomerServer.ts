import "server-only";
import { adminDb } from "./firebase/admin";
import { customerKeyOf, isManualKey, MANUAL_KEY_PREFIX } from "./customerKey";
import { normalizeWhatsappPhone } from "./whatsappWorkspace";
import { whatsappCustomerSummary, whatsappPhoneLookupValues, type WhatsappCustomerCandidate, type WhatsappCustomerContext, type WhatsappCustomerOrder } from "./whatsappCustomer";

const orderFields = ["orderNum", "userId", "customerName", "customerEmail", "customerPhone", "items", "createdAt", "totalCents", "balanceDueCents", "status", "paymentStatus", "paymentMethod", "cancelledAt", "confirmedDate", "pickupDate", "fulfillment", "timeSlot", "confirmedTimeSlot", "locale"];
const profileFields = ["name", "email", "guestContactEmail", "phone", "guest", "role", "locale", "createdAt"];
const metaFields = ["nameOverride", "emailOverride", "phoneOverride", "note", "badges", "deletedAt"];
const safeId = (value: string) => /^[\w-]{1,128}$/.test(value);
const metaId = (key: string) => encodeURIComponent(key).slice(0, 300);
const string = (value: unknown) => typeof value === "string" ? value : "";
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const projectOrder = (id: string, data: FirebaseFirestore.DocumentData): WhatsappCustomerOrder => Object.fromEntries([
  ...orderFields.filter(key => data[key] !== undefined).map(key => [key, data[key]]),
  ["id", id], ["items", Array.isArray(data.items) ? data.items : []], ["totalCents", finite(data.totalCents)], ["createdAt", finite(data.createdAt)],
]) as WhatsappCustomerOrder;

/** This is staff context, not identity verification or permission to share order data. */
export async function whatsappCustomerContext(thread: { phone?: unknown; customerKey?: unknown; orderId?: unknown }, knownOrderIds: string[] = []): Promise<WhatsappCustomerContext> {
  const phone = normalizeWhatsappPhone(thread.phone) || "", db = adminDb();
  const result: WhatsappCustomerContext = { phone, candidates: [], selectedKey: null, selection: "none", profile: null, orders: [], summary: whatsappCustomerSummary([]), limited: false };
  const orders = db.collection("orders"), users = db.collection("users"), metas = db.collection("customerMeta");
  // Only the persisted staff link can override phone discovery. Client hints
  // below remain phone-validated and never select an arbitrary customer.
  const linkedId = string(thread.orderId);
  const linkedSnap = safeId(linkedId) ? (await db.getAll(orders.doc(linkedId), { fieldMask: orderFields }))[0] : null;
  const linked = linkedSnap?.exists ? projectOrder(linkedSnap.id, linkedSnap.data()!) : null;
  const linkedCustomerKey = linked ? customerKeyOf(linked) : "";
  const hasLinkedIdentity = linked && (isManualKey(linkedCustomerKey)
    ? !!(linked.customerEmail?.trim() || normalizeWhatsappPhone(linked.customerPhone))
    : safeId(linkedCustomerKey));
  // A legacy order with only a name is useful context, but cannot establish a
  // shared customer identity. Keep it scoped to that order alone.
  const linkedKey = linked ? hasLinkedIdentity ? linkedCustomerKey : `order:${linked.id}` : "";
  const keyOf = (order: WhatsappCustomerOrder) => order.id === linked?.id ? linkedKey : customerKeyOf(order);
  const matching = new Map<string, WhatsappCustomerOrder>();
  const keys = new Set<string>();
  if (linked) {
    matching.set(linked.id, linked); keys.add(linkedKey);
    result.linkedOrder = { id: linked.id, orderNum: linked.orderNum || linked.id };
  } else {
    if (!phone) return result;
    const variants = whatsappPhoneLookupValues(phone), hints = [...new Set(knownOrderIds.filter(safeId))].slice(0, 30);
    const [canonical, legacy, profiles, metaPhone, metaLegacy, hinted] = await Promise.all([
      orders.where("customerPhoneE164", "==", phone).select(...orderFields).limit(101).get(),
      orders.where("customerPhone", "in", variants).select(...orderFields).limit(101).get(),
      users.where("phone", "in", variants).select(...profileFields).limit(21).get(),
      metas.where("phoneE164", "==", phone).select(...metaFields).limit(21).get(),
      metas.where("phoneOverride", "in", variants).select(...metaFields).limit(21).get(),
      hints.length ? db.getAll(...hints.map(id => orders.doc(id)), { fieldMask: orderFields }) : Promise.resolve([]),
    ]);
    result.limited = canonical.size === 101 || legacy.size === 101 || profiles.size === 21 || metaPhone.size === 21 || metaLegacy.size === 21;
    for (const snap of [...canonical.docs, ...legacy.docs, ...hinted]) {
      const data = snap.data();
      // A stale index or a forged client hint cannot attach a different number.
      if (data && normalizeWhatsappPhone(data.customerPhone) === phone) matching.set(snap.id, projectOrder(snap.id, data));
    }
    for (const order of matching.values()) { const key = customerKeyOf(order); if (key !== "—") keys.add(key); }
    for (const profile of profiles.docs) {
      const data = profile.data();
      if ((data.role === "customer" || !data.role) && normalizeWhatsappPhone(data.phone) === phone) keys.add(profile.id);
    }
    for (const meta of [...metaPhone.docs, ...metaLegacy.docs]) {
      if (normalizeWhatsappPhone(meta.data().phoneOverride) !== phone) continue;
      try { const key = decodeURIComponent(meta.id); if (key !== "—" && key !== "manual") keys.add(key); } catch { /* Ignore malformed legacy document IDs. */ }
    }
  }
  const validKeys = [...keys].filter(key => key === linkedKey || isManualKey(key) || safeId(key)).sort();
  if (validKeys.length > 20) result.limited = true;
  // A truncated candidate list must never turn into an automatic single match.
  const candidates = await Promise.all(validKeys.slice(0, 20).map(async key => {
    const orderOnly = !!linked && !hasLinkedIdentity;
    const [user, meta] = await Promise.all([!orderOnly && !isManualKey(key) ? users.doc(key).get() : Promise.resolve(null), !orderOnly ? metas.doc(metaId(key)).get() : Promise.resolve(null)]);
    const u = user?.data() || {}, m = meta?.data() || {};
    const seed = [...matching.values()].filter(o => keyOf(o) === key).sort((a, b) => b.createdAt - a.createdAt)[0];
    const candidate: WhatsappCustomerCandidate = { key, name: string(m.nameOverride) || string(u.name) || seed?.customerName || "Cliente sin nombre", email: string(m.emailOverride) || string(u.guestContactEmail) || string(u.email) || seed?.customerEmail || "", phone: string(m.phoneOverride) || string(u.phone) || seed?.customerPhone || (linked ? "" : phone), kind: orderOnly ? "order" : isManualKey(key) ? "manual" : u.guest || key.startsWith("guest_") ? "guest" : "account" };
    return { candidate, u, m, seed };
  }));
  result.candidates = candidates.map(c => c.candidate);
  const confirmed = candidates.find(c => c.candidate.key === thread.customerKey);
  const selected = linked ? candidates[0] : confirmed || (!result.limited && candidates.length === 1 ? candidates[0] : null);
  if (!selected) return result;
  const { candidate, u, m, seed } = selected;
  result.selectedKey = candidate.key; result.selection = linked ? "linked_order" : confirmed ? "confirmed" : "automatic";
  const historyQueries: FirebaseFirestore.Query[] = [];
  if (candidate.kind === "order") { /* No reliable identity beyond this order. */ }
  else if (!isManualKey(candidate.key)) historyQueries.push(orders.where("userId", "==", candidate.key));
  else if (seed?.customerEmail) {
    const emails = [...new Set([seed.customerEmail, seed.customerEmail.trim().toLowerCase()])];
    historyQueries.push(orders.where("customerEmail", "in", emails));
  } else {
    const contact = candidate.key.slice(MANUAL_KEY_PREFIX.length);
    if (contact.includes("@")) historyQueries.push(orders.where("customerEmail", "==", contact));
    else if (normalizeWhatsappPhone(candidate.phone)) {
      historyQueries.push(orders.where("customerPhoneE164", "==", normalizeWhatsappPhone(candidate.phone)));
      historyQueries.push(orders.where("customerPhone", "in", whatsappPhoneLookupValues(candidate.phone)));
    }
  }
  // Equality queries use built-in single-field indexes. No collection scans or
  // new composite index deployment is needed for existing customer history.
  const history = await Promise.all(historyQueries.map(query => query.select(...orderFields).limit(1001).get()));
  const selectedOrders = new Map([...matching.values()].filter(o => keyOf(o) === candidate.key).map(o => [o.id, o]));
  for (const snap of history) {
    if (snap.size === 1001) result.limited = true;
    for (const doc of snap.docs) { const order = projectOrder(doc.id, doc.data()); if (customerKeyOf(order) === candidate.key) selectedOrders.set(order.id, order); }
  }
  result.orders = [...selectedOrders.values()].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  result.summary = whatsappCustomerSummary(result.orders);
  result.profile = { ...candidate, note: string(m.note).slice(0, 500), badges: Array.isArray(m.badges) ? m.badges.filter((b): b is string => typeof b === "string").slice(0, 20) : [], locale: u.locale === "es" || u.locale === "en" ? u.locale : result.orders[0]?.locale || null, since: finite(u.createdAt) || result.orders.at(-1)?.createdAt || null, deleted: !!m.deletedAt };
  return result;
}
