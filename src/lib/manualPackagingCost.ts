import { ledgerToday, validLedgerDate } from './accounting';

/** Costing reference only: never an invoice, payment, or ledger expense. */
export interface ManualPackagingCost {
  quantity: number;
  amountCents: number;
  date: string;
  note: string;
}

export function validateManualPackagingCost(raw: unknown): ManualPackagingCost {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Revisa el costo manual.');
  const v = raw as Record<string, unknown>;
  if (typeof v.quantity !== 'number' || !Number.isSafeInteger(v.quantity) || v.quantity < 1 || v.quantity > 1_000_000) throw new Error('Indica la cantidad total de cajas, stickers o bolsas (1 a 1000000).');
  if (typeof v.amountCents !== 'number' || !Number.isSafeInteger(v.amountCents) || v.amountCents < 1 || v.amountCents > 1_000_000_000) throw new Error('Indica el costo total en USD, mayor que cero y con hasta dos decimales.');
  if (!validLedgerDate(v.date) || v.date > ledgerToday()) throw new Error('Indica una fecha de referencia válida, no futura.');
  if (v.note !== undefined && (typeof v.note !== 'string' || v.note.length > 200)) throw new Error('La nota del costo manual admite hasta 200 caracteres.');
  return { quantity: v.quantity, amountCents: v.amountCents, date: v.date, note: typeof v.note === 'string' ? v.note.trim() : '' };
}

/** Preserve fractional cents: $80 / 250 boxes = 32 cents per box. */
export function manualPackagingUnitCost(raw: unknown) {
  const cost = validateManualPackagingCost(raw);
  return { cost, centsPerUnit: cost.amountCents / cost.quantity };
}
