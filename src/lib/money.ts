/**
 * Money formatting, on its own so `catalog.ts` can use it: `format.ts` imports
 * FROM the catalog, so the catalog can't import back from it without a cycle.
 * Re-exported by `format.ts`, which stays the place the app imports from.
 */

/** cents → "$25.00" */
export function fmtCents(cents: number): string {
  return "$" + (cents / 100).toFixed(2);
}

/** cents → "$25" when whole, else "$24.50" */
export function fmtCentsShort(cents: number): string {
  const v = cents / 100;
  return "$" + (Number.isInteger(v) ? v.toString() : v.toFixed(2));
}
