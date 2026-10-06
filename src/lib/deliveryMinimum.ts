import type { Fulfillment } from './types';
import type { Locale } from './i18n';

export const MIN_DELIVERY_MEDIALUNAS = 12;

/** Count pieces across varieties, using catalog factors (½ dozen = 6 pieces). */
export function deliveryMinimumMissing(fulfillment: Fulfillment, lines: readonly { qty: number; dozenFactor: number }[]): number {
  if (fulfillment !== 'delivery') return 0;
  const pieces = lines.reduce((total, line) => total + (
    Number.isFinite(line.qty) && line.qty > 0 && Number.isFinite(line.dozenFactor) && line.dozenFactor > 0
      ? line.qty * line.dozenFactor * 12 : 0
  ), 0);
  return Math.max(0, Math.ceil(MIN_DELIVERY_MEDIALUNAS - pieces - 1e-6));
}

export function deliveryMinimumMessage(missing: number, locale: Locale = 'es'): string {
  return locale === 'en'
    ? `Delivery requires at least ${MIN_DELIVERY_MEDIALUNAS} medialunas in total. Add ${missing} more; you can mix varieties. You can also choose pickup.`
    : `Para delivery necesitas al menos ${MIN_DELIVERY_MEDIALUNAS} medialunas en total. Te ${missing === 1 ? 'falta 1 medialuna' : `faltan ${missing} medialunas`}; puedes combinar variedades. También puedes elegir pickup.`;
}
