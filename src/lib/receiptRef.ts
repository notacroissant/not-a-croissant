export const RECEIPT_MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;
export type ReceiptMime = keyof typeof RECEIPT_MIME_EXT;
export type ReceiptKind = "receipt" | "invoice";
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const validReceiptId = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export const isReceiptMime = (value: unknown): value is ReceiptMime => typeof value === "string"
  && Object.hasOwn(RECEIPT_MIME_EXT, value);
export function validReceiptUploadPath(kind: ReceiptKind, id: string, mime: ReceiptMime, value: unknown): value is string {
  if (typeof value !== "string" || !validReceiptId(id) || !isReceiptMime(mime)) return false;
  const extension = `.${RECEIPT_MIME_EXT[mime]}`;
  if (kind === "invoice") return value === `expense-receipts/invoice-${id}${extension}`;
  const base = `expense-receipts/receipt-${id}`;
  if (value === `${base}${extension}`) return true;
  return value.startsWith(`${base}-`) && value.endsWith(extension)
    && validReceiptId(value.slice(base.length + 1, -extension.length));
}
export function parsePrivateReceipt(value: unknown): { kind: ReceiptKind; id: string } | null {
  if (typeof value !== "string") return null;
  const match = /^nac-(receipt|invoice):(.+)$/.exec(value);
  return match && validReceiptId(match[2]) ? { kind: match[1] as ReceiptKind, id: match[2] } : null;
}
/** Historical bearer links are displayed only on these exact HTTPS hosts. */
export function safeLegacyReceiptUrl(value: unknown): string | null {
  // Reject whitespace/control characters before URL's normalizing parser.
  // eslint-disable-next-line no-control-regex
  if (typeof value !== "string" || value.length > 3000 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port
      && ["firebasestorage.googleapis.com", "storage.googleapis.com"].includes(url.hostname) ? url.href : null;
  } catch { return null; }
}
