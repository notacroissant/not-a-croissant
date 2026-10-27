import { expect, it } from "vitest";
import { parsePrivateReceipt, safeLegacyReceiptUrl } from "../receiptRef";
const id = "550e8400-e29b-41d4-a716-446655440000";
it("parses only canonical private ids, with no URI or path injection", () => {
  expect(parsePrivateReceipt(`nac-receipt:${id}`)).toEqual({ kind: "receipt", id });
  expect(parsePrivateReceipt(`nac-invoice:${id}`)).toEqual({ kind: "invoice", id });
  for (const value of [`nac-receipt:${id}/../../secret`, `nac-invoice:${id}?token=x`, `nac-invoice:${id}\n`, "nac-receipt:malformed", "javascript:alert(1)", "nac-invoice://secret", null]) expect(parsePrivateReceipt(value)).toBeNull();
});
it("keeps legacy links restricted to exact HTTPS Storage hosts", () => {
  const valid = "https://firebasestorage.googleapis.com/v0/b/demo/o/receipt?alt=media&token=legacy";
  expect(safeLegacyReceiptUrl(valid)).toBe(valid);
  for (const value of ["javascript:alert(1)", "https://firebasestorage.googleapis.com.evil.test/a", "https://user:pass@storage.googleapis.com/a", "http://storage.googleapis.com/a", "https://storage.googleapis.com:444/a", "data:text/html,test", "/api/admin/secret"]) expect(safeLegacyReceiptUrl(value)).toBeNull();
});
