import { expect, it } from 'vitest';
import { deliveryMinimumMissing, deliveryMinimumMessage } from '../deliveryMinimum';

it('counts mixed dozens, half dozens, and individual varieties together', () => {
  expect(deliveryMinimumMissing('delivery', [{ qty: .5, dozenFactor: 1 }, { qty: 3, dozenFactor: 1 / 12 }, { qty: 3, dozenFactor: 1 / 12 }])).toBe(0);
  expect(deliveryMinimumMissing('delivery', [{ qty: 1, dozenFactor: 1 }])).toBe(0);
  expect(deliveryMinimumMissing('delivery', Array.from({ length: 12 }, () => ({ qty: 1, dozenFactor: 1 / 12 })))).toBe(0);
});
it('rejects fewer than 12 regardless of per-product minimums and allows more than 12', () => {
  expect(deliveryMinimumMissing('delivery', [{ qty: .5, dozenFactor: 1 }, { qty: 5, dozenFactor: 1 / 12 }])).toBe(1);
  expect(deliveryMinimumMissing('delivery', [{ qty: .5, dozenFactor: 1 }])).toBe(6);
  expect(deliveryMinimumMissing('delivery', [{ qty: 3, dozenFactor: 1 / 12 }])).toBe(9);
  expect(deliveryMinimumMissing('delivery', [{ qty: 13, dozenFactor: 1 / 12 }])).toBe(0);
});
it('leaves pickup unchanged and does not count invalid quantities or non-medialuna factors', () => {
  expect(deliveryMinimumMissing('pickup', [{ qty: 3, dozenFactor: 1 / 12 }])).toBe(0);
  expect(deliveryMinimumMissing('delivery', [{ qty: Infinity, dozenFactor: 1 }, { qty: -1, dozenFactor: 1 }, { qty: 20, dozenFactor: 0 }])).toBe(12);
  expect(deliveryMinimumMessage(1)).toContain('falta 1 medialuna');
  expect(deliveryMinimumMessage(6, 'en')).toContain('Add 6 more');
});
