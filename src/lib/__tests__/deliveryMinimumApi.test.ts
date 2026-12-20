import { beforeEach, expect, it, vi } from 'vitest';
import { CATALOG_BY_ID } from '../catalog';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({ db: vi.fn(), notify: vi.fn(), reserve: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: mocks.db, verifyBearer: async () => ({ uid: 'test-shopper' }) }));
vi.mock('@/lib/botProtection', () => ({ checkShopper: async () => null }));
vi.mock('@/lib/rateLimit', () => ({ clientIp: () => '127.0.0.1', rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));
vi.mock('@/lib/firebase/catalogServer', () => ({ getCatalogById: async () => CATALOG_BY_ID }));
vi.mock('@/lib/direccionServer', () => ({ comprobarDireccion: async () => ({ precision: "exacta", state: "NY", county: "New York County", line1: "", city: "", zip: "", lat: 40.79, lng: -73.94 }), textoDeDireccion: () => 'Test address' }));
vi.mock('@/lib/notifyError', () => ({ notifyError: mocks.notify }));
vi.mock('@/lib/orderReservation', async importOriginal => ({ ...await importOriginal<typeof import('../orderReservation')>(), saveReservedOrder: mocks.reserve }));
import { POST } from '@/app/api/orders/route';

beforeEach(() => {
  vi.clearAllMocks();
  // Stop valid carts at the next independent gate; no real database or order writes.
  mocks.db.mockReturnValue({ doc: () => ({ get: async () => ({ data: () => ({ preordersOpen: false }) }) }) });
});
async function submit(items: { productId: string; qty: number }[], extra: Record<string, unknown> = {}) {
  return POST(new Request('https://example.com/api/orders', { method: 'POST', body: JSON.stringify({
    items, fulfillment: 'delivery', pickupDate: '2099-09-19', paymentMethod: 'zelle', customerPhone: '2125551234',
    address: { line1: '123 Test St', city: 'New York', zip: '10029' }, ...extra,
  }) }));
}

it.each([undefined, 'zelle-link'])('rejects 11 pieces before reservation for checkout mode %s', async checkoutMode => {
  const response = await submit([{ productId: 'dl', qty: 11 }], { checkoutMode, dozens: 20, totalUnits: 240 });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: 'DELIVERY_MINIMUM', missingUnits: 1 });
  expect(mocks.reserve).not.toHaveBeenCalled();
  expect(mocks.notify).not.toHaveBeenCalled();
});
it.each(['cf', 'cz'])('accepts six %s for pickup and requires six more for delivery', async productId => {
  const items = [{ productId, qty: .5 }];
  const pickup = await submit(items, { fulfillment: 'pickup' });
  expect(await pickup.json()).toMatchObject({ closed: true });
  const delivery = await submit(items);
  expect(await delivery.json()).toMatchObject({ code: 'DELIVERY_MINIMUM', missingUnits: 6 });
  const mixed = await submit([...items, { productId: 'dl', qty: 5 }]);
  expect(await mixed.json()).toMatchObject({ code: 'DELIVERY_MINIMUM', missingUnits: 1 });
  expect(mocks.reserve).not.toHaveBeenCalled();
});
it('counts mixed half-dozens and individual varieties from the server catalog', async () => {
  const response = await submit([{ productId: 'cf', qty: .5 }, { productId: 'dl', qty: 3 }, { productId: 'jq', qty: 3 }]);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ closed: true });
  expect(mocks.reserve).not.toHaveBeenCalled();
});
it('does not use unknown products to satisfy the delivery minimum', async () => {
  const response = await submit([{ productId: 'dl', qty: 3 }, { productId: 'invented', qty: 100 }]);
  expect(await response.json()).toMatchObject({ code: 'DELIVERY_MINIMUM', missingUnits: 9 });
});
it('still allows a smaller pickup cart to reach the ordinary store checks', async () => {
  const response = await submit([{ productId: 'dl', qty: 3 }], { fulfillment: 'pickup' });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ closed: true });
});

it.each(["pickup", "delivery"])("requires a phone on the server for %s", async fulfillment => {
  for (const customerPhone of [undefined, "", "   ", "123", "not a phone"]) {
    const response = await submit([{ productId: "cf", qty: 1 }], { fulfillment, customerPhone });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ field: "phone" });
    expect(mocks.reserve).not.toHaveBeenCalled();
  }
});
