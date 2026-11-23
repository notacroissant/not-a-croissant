import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { emulatorDb } from "./emulatorDb";
import type { Order } from "../types";
import { MANUAL_LINK_RETENTION_MS } from "../manualLinkPolicy";
import { testOrderLinkCookie, testOrderLinkKey } from "./orderLinkTestSupport";
vi.mock("@/lib/email", () => ({ sendOrderVerificationCode: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("manual-lifecycle") }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore, links: typeof import("../manualOrderLink"), lifecycle: typeof import("../manualLinkLifecycle");
let receipt: typeof import("../manualOrderReceipt");
const id = "fixture-order", customerEmail = "test@example.test", tokenOf = (url: string) => new URL(url).hash.split(".")[1];
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("manual-lifecycle"); links = await import("../manualOrderLink"); lifecycle = await import("../manualLinkLifecycle"); receipt = await import("../manualOrderReceipt");
});
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of ["orders", "manualOrderLinks"]) await db.recursiveDelete(db.collection(collection));
  await db.doc(`orders/${id}`).set({ source: "manual", userId: "manual", customerEmail, status: 0, paymentStatus: "pending", paymentMethod: "zelle", totalCents: 3000 });
});
describe.skipIf(!enabled)("manual link lifecycle transactions", () => {
  beforeEach(() => vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", testOrderLinkKey));
  afterEach(() => vi.unstubAllEnvs());
  it("freezes every issued link at completion and never revives it on reopening", async () => {
    const first = await links.issueManualOrderLink(id), second = await links.issueManualOrderLink(id);
    const closedAt = Date.now() - MANUAL_LINK_RETENTION_MS - 100;
    await db.runTransaction(async tx => {
      const ref = db.doc(`orders/${id}`), order = { ...(await tx.get(ref)).data(), id } as Order;
      const apply = await lifecycle.prepareManualLinkClosure(tx, order, closedAt);
      apply(); tx.update(ref, { status: 4, statusEditedAt: closedAt });
    });
    for (const link of [first, second]) await expect(links.manualOrderFromLink(id, tokenOf(link.url), true)).rejects.toThrow();
    await db.doc(`orders/${id}`).update({ status: 0 });
    await expect(links.manualOrderFromLink(id, tokenOf(first.url), true)).rejects.toThrow();
    const recovery = await links.issueManualOrderLink(id);
    await expect(links.manualOrderFromLink(id, tokenOf(recovery.url), true)).resolves.toHaveProperty("order.id", id);
  });
  it("allows a receipt through an older resent link, but not after revocation", async () => {
    const first = await links.issueManualOrderLink(id);
    await links.issueManualOrderLink(id);
    const hash = createHash("sha256").update(tokenOf(first.url)).digest("hex");
    const request = new Request("https://example.test/api/manual-order-proof", {
      headers: { Cookie: testOrderLinkCookie("manual", { id, userId: "manual", customerEmail }, hash) },
    });
    await expect(receipt.attachManualOrderReceipt(id, hash, "https://example.test/proof", "b".repeat(64), request)).resolves.toHaveProperty("order.id", id);
    await links.issueManualOrderLink(id, true);
    await expect(receipt.attachManualOrderReceipt(id, hash, "https://example.test/proof", "b".repeat(64), request)).rejects.toMatchObject({ status: 403 });
  });
  it("does not revive an expired legacy link when a new link is issued", async () => {
    const token = "c".repeat(43), hash = createHash("sha256").update(token).digest("hex");
    await db.doc(`manualOrderLinks/${id}`).set({ hash, createdAt: Date.now() - 1000, expiresAt: Date.now() - 1 });
    await links.issueManualOrderLink(id);
    await expect(links.manualOrderFromLink(id, token, true)).rejects.toThrow();
  });
  it("gives newly issued access to an already closed order a finite deadline", async () => {
    await db.doc(`orders/${id}`).update({ status: 4, statusEditedAt: Date.now() - 100_000 });
    const link = await links.issueManualOrderLink(id);
    expect(link.expiresAt).toBeGreaterThan(Date.now());
    expect(link.expiresAt).toBeLessThanOrEqual(Date.now() + MANUAL_LINK_RETENTION_MS);
  });
});
